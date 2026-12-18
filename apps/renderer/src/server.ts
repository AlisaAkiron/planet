import { timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import {
  RENDER_VERSION,
  createMemoryCache,
  processMarkdown,
} from '@planet/markdown'
import { renderFeedHtml } from './feed-html.ts'
import { parseRenderRequest } from './request.ts'
import type { Element } from 'hast'
import type { MarkdownCache } from '@planet/markdown'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'

export interface RendererServerOptions {
  secret?: string
  maxBodyBytes?: number
  cache?: MarkdownCache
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
  const cache = options.cache ?? createMemoryCache()

  return createServer(async (req, res) => {
    const url = URL.parse(req.url ?? '/', 'http://localhost')
    if (!url) return writeJson(res, 400, { message: 'Invalid request URL' })

    if (req.method === 'GET' && url.pathname === '/health') {
      writeJson(res, 200, { status: 'ok', renderVersion: RENDER_VERSION })
      return
    }

    if (req.method === 'POST' && url.pathname === '/render') {
      if (!isAuthorized(req, options.secret)) {
        writeJson(res, 401, { message: 'Unauthorized' })
        return
      }

      let parsed: unknown
      try {
        const rawBody = await readBody(req, maxBodyBytes)
        parsed = JSON.parse(rawBody)
      } catch (error) {
        if (error instanceof PayloadTooLargeError) {
          writeJson(res, 413, { message: error.message })
          return
        }
        writeJson(res, 400, { message: 'Invalid JSON request body' })
        return
      }

      const input = parseRenderRequest(parsed)
      if (typeof input === 'string')
        return writeJson(res, 400, { message: input })
      try {
        const sources = new WeakMap<Element, string>()
        const rendered = await processMarkdown(input.markdown, {
          cache,
          mediaMap: input.mediaMap,
          sources,
        })
        const feedHtml =
          input.target === 'article'
            ? renderFeedHtml(rendered.tree, input.documentUrl, sources)
            : null

        writeJson(res, 200, {
          renderVersion: RENDER_VERSION,
          hast: JSON.stringify(rendered.tree),
          toc: rendered.toc,
          feedHtml,
          degraded: rendered.degraded,
          hasExternalEmbeds: rendered.hasExternalEmbeds,
        })
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Markdown render failed'
        writeJson(res, 500, { message })
      }
      return
    }

    writeJson(res, 404, { message: 'Not found' })
  })
}
