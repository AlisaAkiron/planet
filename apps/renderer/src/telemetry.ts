import {
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  metrics,
  propagation,
  trace,
} from '@opentelemetry/api'
import { NodeSDK } from '@opentelemetry/sdk-node'
import type {
  Context,
  Counter,
  Histogram,
  TextMapGetter,
  Tracer,
  UpDownCounter,
} from '@opentelemetry/api'
import type { MarkdownCache } from '@planet/markdown'
import type { IncomingHttpHeaders } from 'node:http'

export interface TelemetryHandle {
  enabled: boolean
  shutdown: () => Promise<void>
}

export interface RendererMetrics {
  httpRequestDuration: Histogram
  httpActiveRequests: UpDownCounter
  renderDuration: Histogram
  renderCount: Counter
  parseDuration: Histogram
  highlightDuration: Histogram
  fetchFailures: Counter
  payloadBytes: Histogram
  cacheLookups: Counter
}

export interface RendererTelemetry {
  tracer: Tracer
  metrics: RendererMetrics
}

const SERVICE_NAME_DEFAULT = 'planet-renderer'
const INSTRUMENTATION_NAME = 'planet.renderer'
const INSTRUMENTATION_VERSION = '0.1.0'

const hasEnvValue = (value: string | undefined): boolean =>
  Boolean(value?.trim())

const hasConfiguredServiceName = (env: NodeJS.ProcessEnv): boolean =>
  hasEnvValue(env.OTEL_SERVICE_NAME) ||
  Boolean(
    env.OTEL_RESOURCE_ATTRIBUTES?.split(',').some(part =>
      part.trim().startsWith('service.name='),
    ),
  )

export const startTelemetry = (
  env: NodeJS.ProcessEnv = process.env,
): TelemetryHandle => {
  if (env.OTEL_SDK_DISABLED?.trim().toLowerCase() === 'true') {
    return { enabled: false, shutdown: async () => {} }
  }

  const hasGenericOtlp = hasEnvValue(env.OTEL_EXPORTER_OTLP_ENDPOINT)
  const hasConfigFile = hasEnvValue(env.OTEL_CONFIG_FILE)
  const hasTraces =
    hasGenericOtlp ||
    hasConfigFile ||
    hasEnvValue(env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) ||
    hasEnvValue(env.OTEL_TRACES_EXPORTER)
  const hasMetrics =
    hasGenericOtlp ||
    hasConfigFile ||
    hasEnvValue(env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT) ||
    hasEnvValue(env.OTEL_METRICS_EXPORTER)
  const hasLogs =
    hasConfigFile ||
    hasEnvValue(env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT) ||
    hasEnvValue(env.OTEL_LOGS_EXPORTER)

  if (!hasTraces && !hasMetrics && !hasLogs) {
    return { enabled: false, shutdown: async () => {} }
  }

  const sdk = new NodeSDK({
    ...(hasConfiguredServiceName(env)
      ? {}
      : { serviceName: SERVICE_NAME_DEFAULT }),
    ...(hasTraces ? {} : { spanProcessors: [] }),
    ...(hasMetrics ? {} : { metricReaders: [] }),
    ...(hasLogs ? {} : { logRecordProcessors: [] }),
  })

  sdk.start()

  return {
    enabled: true,
    shutdown: () => sdk.shutdown(),
  }
}

const httpHeadersGetter: TextMapGetter<IncomingHttpHeaders> = {
  keys(carrier) {
    return Object.keys(carrier)
  },
  get(carrier, key) {
    const val = carrier[key.toLowerCase()] ?? carrier[key]
    return Array.isArray(val) ? val[0] : val
  },
}

export const extractHttpContext = (headers: IncomingHttpHeaders): Context =>
  propagation.extract(ROOT_CONTEXT, headers, httpHeadersGetter)

export const createRendererTelemetry = (): RendererTelemetry => {
  const tracer = trace.getTracer(INSTRUMENTATION_NAME, INSTRUMENTATION_VERSION)
  const meter = metrics.getMeter(INSTRUMENTATION_NAME, INSTRUMENTATION_VERSION)

  return {
    tracer,
    metrics: {
      httpRequestDuration: meter.createHistogram(
        'http.server.request.duration',
        {
          description: 'Duration of inbound HTTP requests',
          unit: 's',
        },
      ),
      httpActiveRequests: meter.createUpDownCounter(
        'http.server.active_requests',
        {
          description: 'Number of active inbound HTTP requests',
          unit: '{request}',
        },
      ),
      renderDuration: meter.createHistogram('renderer.render.duration', {
        description: 'Total duration of markdown rendering',
        unit: 'ms',
      }),
      renderCount: meter.createCounter('renderer.render.count', {
        description: 'Number of markdown render executions',
        unit: '{render}',
      }),
      parseDuration: meter.createHistogram('renderer.markdown.parse.duration', {
        description: 'Markdown parse stage duration',
        unit: 'ms',
      }),
      highlightDuration: meter.createHistogram(
        'renderer.markdown.highlight.duration',
        {
          description: 'Markdown syntax highlighting duration',
          unit: 'ms',
        },
      ),
      fetchFailures: meter.createCounter('renderer.markdown.fetch.failures', {
        description: 'Outbound link-card metadata fetch failures',
        unit: '{failure}',
      }),
      payloadBytes: meter.createHistogram('renderer.payload.bytes', {
        description: 'Byte size of markdown inputs and rendered outputs',
        unit: 'By',
      }),
      cacheLookups: meter.createCounter('renderer.cache.lookups', {
        description: 'Renderer cache lookup outcomes',
        unit: '{lookup}',
      }),
    },
  }
}

const cacheNamespace = (key: string): 'fetch' | 'highlight' | 'other' => {
  if (key.startsWith('fetch:')) return 'fetch'
  if (key.startsWith('hl:')) return 'highlight'
  return 'other'
}

export const instrumentCache = (
  cache: MarkdownCache,
  cacheLookups: Counter,
): MarkdownCache => {
  const instrumented: MarkdownCache = {
    get: async key => {
      const value = await cache.get(key)
      cacheLookups.add(1, {
        'cache.result': value !== null ? 'hit' : 'miss',
        'cache.namespace': cacheNamespace(key),
      })
      return value
    },
    put: (key, value, ttlSeconds) => cache.put(key, value, ttlSeconds),
  }

  if (cache.getMany) {
    const getMany = cache.getMany
    instrumented.getMany = async keys => {
      const found = await getMany(keys)
      for (const key of keys) {
        cacheLookups.add(1, {
          'cache.result': found.has(key) ? 'hit' : 'miss',
          'cache.namespace': cacheNamespace(key),
        })
      }
      return found
    }
  }

  return instrumented
}

const parsePort = (url: URL): number | undefined => {
  if (url.port) {
    const port = Number(url.port)
    return Number.isFinite(port) ? port : undefined
  }
  if (url.protocol === 'https:') return 443
  if (url.protocol === 'http:') return 80
  return undefined
}

export const createInstrumentedFetch = (
  tracer: Tracer,
  baseFetch: typeof fetch = globalThis.fetch,
): typeof fetch => {
  return (input, init) => {
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase()
    const rawUrl =
      input instanceof Request
        ? input.url
        : input instanceof URL
          ? input.toString()
          : String(input)

    const attributes: Record<string, string | number> = {
      'http.request.method': method,
      'url.full': rawUrl,
    }

    try {
      const parsed = new URL(rawUrl)
      if (parsed.hostname) {
        attributes['server.address'] = parsed.hostname
      }
      const port = parsePort(parsed)
      if (port !== undefined) {
        attributes['server.port'] = port
      }
    } catch {
      // Keep raw url.full if the target string cannot be parsed as a URL
    }

    return tracer.startActiveSpan(
      `HTTP ${method}`,
      {
        kind: SpanKind.CLIENT,
        attributes,
      },
      async span => {
        try {
          const response = await baseFetch(input, init)
          span.setAttribute('http.response.status_code', response.status)
          if (response.status >= 400) {
            span.setStatus({ code: SpanStatusCode.ERROR })
          }
          return response
        } catch (error) {
          span.recordException(error instanceof Error ? error : String(error))
          span.setStatus({
            code: SpanStatusCode.ERROR,
            message: error instanceof Error ? error.message : String(error),
          })
          throw error
        } finally {
          span.end()
        }
      },
    )
  }
}
