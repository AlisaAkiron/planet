import { timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { SpanKind, SpanStatusCode } from '@opentelemetry/api'
import {
  RENDER_VERSION,
  createMemoryCache,
  processMarkdown,
} from '@planet/markdown'
import { renderFeedHtml } from './feed-html.ts'
import { parseRenderRequest } from './request.ts'
import {
  createInstrumentedFetch,
  createRendererTelemetry,
  extractHttpContext,
  instrumentCache,
} from './telemetry.ts'
import type { MarkdownCache, RenderOptions } from '@planet/markdown'
import type { Element } from 'hast'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'

type StageMetrics = Parameters<NonNullable<RenderOptions['onMetrics']>>[0]

export interface RendererServerOptions {
  secret?: string
  maxBodyBytes?: number
  cache?: MarkdownCache
  fetch?: typeof fetch
}

const DEFAULT_MAX_BODY_BYTES = 2 * 1024 * 1024

class PayloadTooLargeError extends Error {}

const writeJson = (
  res: ServerResponse,
  statusCode: number,
  payload: unknown,
) => {
  const body = JSON.stringify(payload)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

const isAuthorized = (
  req: IncomingMessage,
  expectedSecret: string | undefined,
): boolean => {
  if (!expectedSecret) return true
  const rawHeader = req.headers['x-render-secret']
  const provided = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader
  if (typeof provided !== 'string') return false

  const expectedBuf = Buffer.from(expectedSecret, 'utf8')
  const providedBuf = Buffer.from(provided, 'utf8')
  if (expectedBuf.length !== providedBuf.length) return false
  return timingSafeEqual(expectedBuf, providedBuf)
}

const readBody = (req: IncomingMessage, maxBytes: number): Promise<string> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let aborted = false

    req.on('data', (chunk: Buffer) => {
      if (aborted) return
      total += chunk.length
      if (total > maxBytes) {
        aborted = true
        reject(new PayloadTooLargeError('Request body exceeded maximum size'))
        return
      }
      chunks.push(chunk)
    })

    req.on('end', () => {
      if (!aborted) {
        resolve(Buffer.concat(chunks).toString('utf8'))
      }
    })

    req.on('error', reject)
  })

export const createRendererServer = (
  options: RendererServerOptions = {},
): Server => {
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES
  const telemetry = createRendererTelemetry()
  const instrumentedCache = instrumentCache(
    options.cache ?? createMemoryCache(),
    telemetry.metrics.cacheLookups,
  )
  const instrumentedFetch = createInstrumentedFetch(
    telemetry.tracer,
    options.fetch,
  )

  return createServer(async (req, res) => {
    const method = req.method ?? 'UNKNOWN'
    const url = URL.parse(req.url ?? '/', 'http://localhost')
    const route =
      method === 'GET' && url?.pathname === '/health'
        ? '/health'
        : method === 'POST' && url?.pathname === '/render'
          ? '/render'
          : undefined
    const spanName = route ? `${method} ${route}` : `HTTP ${method}`
    const parentCtx = extractHttpContext(req.headers)
    const reqStart = performance.now()
    let statusCode = 500
    const activeAttrs = {
      'http.request.method': method,
      ...(route ? { 'http.route': route } : {}),
    }

    const sendJson = (status: number, payload: unknown) => {
      statusCode = status
      writeJson(res, status, payload)
    }

    telemetry.metrics.httpActiveRequests.add(1, activeAttrs)

    await telemetry.tracer.startActiveSpan(
      spanName,
      {
        kind: SpanKind.SERVER,
        attributes: {
          'http.request.method': method,
          ...(route ? { 'http.route': route } : {}),
          ...(url ? { 'url.path': url.pathname } : {}),
        },
      },
      parentCtx,
      async span => {
        try {
          if (!url) {
            sendJson(400, { message: 'Invalid request URL' })
            return
          }

          if (route === '/health') {
            sendJson(200, { status: 'ok', renderVersion: RENDER_VERSION })
            return
          }

          if (route === '/render') {
            if (!isAuthorized(req, options.secret)) {
              sendJson(401, { message: 'Unauthorized' })
              return
            }

            let parsed: unknown
            try {
              const rawBody = await readBody(req, maxBodyBytes)
              parsed = JSON.parse(rawBody)
            } catch (error) {
              if (error instanceof PayloadTooLargeError) {
                sendJson(413, { message: error.message })
                return
              }
              sendJson(400, { message: 'Invalid JSON request body' })
              return
            }

            const input = parseRenderRequest(parsed)
            if (typeof input === 'string') {
              sendJson(400, { message: input })
              return
            }

            const renderStart = performance.now()
            const markdownBytes = Buffer.byteLength(input.markdown, 'utf8')
            telemetry.metrics.payloadBytes.record(markdownBytes, {
              'render.payload_kind': 'markdown',
              'render.target': input.target,
            })

            try {
              const sources = new WeakMap<Element, string>()
              let stageMetrics: StageMetrics | undefined

              const rendered = await telemetry.tracer.startActiveSpan(
                'markdown.process',
                {
                  kind: SpanKind.INTERNAL,
                  attributes: {
                    'render.target': input.target,
                    'render.version': RENDER_VERSION,
                    'render.markdown_bytes': markdownBytes,
                    'render.media_count': input.mediaMap
                      ? Object.keys(input.mediaMap).length
                      : 0,
                  },
                },
                async processSpan => {
                  try {
                    const result = await processMarkdown(input.markdown, {
                      cache: instrumentedCache,
                      mediaMap: input.mediaMap,
                      sources,
                      fetch: instrumentedFetch,
                      onMetrics: m => {
                        stageMetrics = m
                      },
                    })
                    processSpan.setAttributes({
                      'render.degraded': result.degraded,
                      'render.has_external_embeds': result.hasExternalEmbeds,
                      'render.limited': result.limited,
                      'render.toc_count': result.toc.length,
                      ...(stageMetrics
                        ? {
                            'render.parse_ms': stageMetrics.parseMs,
                            'render.highlight_ms': stageMetrics.highlightMs,
                            'render.skipped': stageMetrics.skipped,
                          }
                        : {}),
                    })
                    return result
                  } catch (error) {
                    processSpan.recordException(
                      error instanceof Error ? error : String(error),
                    )
                    processSpan.setStatus({
                      code: SpanStatusCode.ERROR,
                      message:
                        error instanceof Error ? error.message : String(error),
                    })
                    throw error
                  } finally {
                    processSpan.end()
                  }
                },
              )

              const feedHtml =
                input.target === 'article'
                  ? telemetry.tracer.startActiveSpan(
                      'markdown.feed_html',
                      { kind: SpanKind.INTERNAL },
                      feedSpan => {
                        try {
                          const html = renderFeedHtml(
                            rendered.tree,
                            input.documentUrl,
                            sources,
                          )
                          feedSpan.setAttribute(
                            'render.feed_html_bytes',
                            Buffer.byteLength(html, 'utf8'),
                          )
                          return html
                        } catch (error) {
                          feedSpan.recordException(
                            error instanceof Error ? error : String(error),
                          )
                          feedSpan.setStatus({
                            code: SpanStatusCode.ERROR,
                            message:
                              error instanceof Error
                                ? error.message
                                : String(error),
                          })
                          throw error
                        } finally {
                          feedSpan.end()
                        }
                      },
                    )
                  : null

              const hastJson = JSON.stringify(rendered.tree)
              const outcome = rendered.degraded ? 'degraded' : 'ok'

              telemetry.metrics.renderDuration.record(
                performance.now() - renderStart,
                {
                  'render.target': input.target,
                  'render.outcome': outcome,
                },
              )
              telemetry.metrics.renderCount.add(1, {
                'render.target': input.target,
                'render.outcome': outcome,
                'render.has_external_embeds': rendered.hasExternalEmbeds,
              })
              telemetry.metrics.payloadBytes.record(
                Buffer.byteLength(hastJson, 'utf8'),
                {
                  'render.payload_kind': 'hast',
                  'render.target': input.target,
                },
              )
              if (feedHtml !== null) {
                telemetry.metrics.payloadBytes.record(
                  Buffer.byteLength(feedHtml, 'utf8'),
                  {
                    'render.payload_kind': 'feed_html',
                    'render.target': input.target,
                  },
                )
              }
              if (stageMetrics) {
                telemetry.metrics.parseDuration.record(stageMetrics.parseMs, {
                  'render.target': input.target,
                })
                telemetry.metrics.highlightDuration.record(
                  stageMetrics.highlightMs,
                  {
                    'render.target': input.target,
                  },
                )
                for (const [reason, count] of Object.entries(
                  stageMetrics.failures,
                )) {
                  if (count && count > 0) {
                    telemetry.metrics.fetchFailures.add(count, {
                      'render.failure_reason': reason,
                    })
                  }
                }
              }

              sendJson(200, {
                renderVersion: RENDER_VERSION,
                hast: hastJson,
                toc: rendered.toc,
                feedHtml,
                degraded: rendered.degraded,
                hasExternalEmbeds: rendered.hasExternalEmbeds,
              })
            } catch (error) {
              telemetry.metrics.renderDuration.record(
                performance.now() - renderStart,
                {
                  'render.target': input.target,
                  'render.outcome': 'error',
                },
              )
              telemetry.metrics.renderCount.add(1, {
                'render.target': input.target,
                'render.outcome': 'error',
                'render.has_external_embeds': false,
              })
              const message =
                error instanceof Error
                  ? error.message
                  : 'Markdown render failed'
              span.recordException(
                error instanceof Error ? error : String(error),
              )
              span.setStatus({
                code: SpanStatusCode.ERROR,
                message,
              })
              sendJson(500, { message })
            }
            return
          }

          sendJson(404, { message: 'Not found' })
        } finally {
          span.setAttribute('http.response.status_code', statusCode)
          if (statusCode >= 500) {
            span.setStatus({ code: SpanStatusCode.ERROR })
          }
          span.end()
          telemetry.metrics.httpActiveRequests.add(-1, activeAttrs)
          telemetry.metrics.httpRequestDuration.record(
            (performance.now() - reqStart) / 1000,
            {
              'http.request.method': method,
              ...(route ? { 'http.route': route } : {}),
              'http.response.status_code': statusCode,
            },
          )
        }
      },
    )
  })
}
