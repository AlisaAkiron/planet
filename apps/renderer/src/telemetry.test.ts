import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import {
  SpanKind,
  SpanStatusCode,
  context,
  createNoopMeter,
  metrics,
  propagation,
  trace,
} from '@opentelemetry/api'
import { NodeSDK } from '@opentelemetry/sdk-node'
import { createMemoryCache } from '@planet/markdown'
import { createRendererServer } from './server.ts'
import { startTelemetry } from './telemetry.ts'
import type {
  Attributes,
  Counter,
  Histogram,
  MeterProvider,
  UpDownCounter,
} from '@opentelemetry/api'
import type { NodeSDKConfiguration } from '@opentelemetry/sdk-node'
import type { Server } from 'node:http'

type SpanProcessor = NonNullable<NodeSDKConfiguration['spanProcessors']>[number]
type RecordedSpan = Parameters<SpanProcessor['onEnd']>[0]

interface RecordedMeasurement {
  name: string
  value: number
  attributes: Attributes
}

const createRecordingMeterProvider = () => {
  const measurements: RecordedMeasurement[] = []
  const noopMeter = createNoopMeter()

  const record = (name: string, value: number, attributes: Attributes = {}) => {
    measurements.push({ name, value, attributes })
  }

  const provider: MeterProvider = {
    getMeter: () => ({
      ...noopMeter,
      createHistogram: (name: string): Histogram => ({
        record: (value, attributes) => record(name, value, attributes),
      }),
      createCounter: (name: string): Counter => ({
        add: (value, attributes) => record(name, value, attributes),
      }),
      createUpDownCounter: (name: string): UpDownCounter => ({
        add: (value, attributes) => record(name, value, attributes),
      }),
    }),
  }

  return { provider, measurements }
}

const createInMemoryTracingSdk = () => {
  const spans: RecordedSpan[] = []
  const processor: SpanProcessor = {
    onStart() {},
    onEnd(span) {
      spans.push(span)
    },
    forceFlush: async () => {},
    shutdown: async () => {},
  }

  const sdk = new NodeSDK({
    spanProcessors: [processor],
    metricReaders: [],
    logRecordProcessors: [],
    autoDetectResources: false,
  })
  sdk.start()

  return { sdk, spans }
}

const startServer = async (
  options: Parameters<typeof createRendererServer>[0] = {},
) => {
  const server = createRendererServer({
    cache: createMemoryCache(),
    ...options,
  })
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert(address && typeof address === 'object')
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
  }
}

describe('@planet/renderer telemetry', () => {
  const servers: Server[] = []
  const sdks: NodeSDK[] = []

  afterEach(async () => {
    await Promise.all(
      servers
        .splice(0)
        .map(s => new Promise<void>(resolve => s.close(() => resolve()))),
    )
    await Promise.all(sdks.splice(0).map(sdk => sdk.shutdown()))
    trace.disable()
    metrics.disable()
    propagation.disable()
    context.disable()
  })

  it('disables SDK bootstrap when no OTEL exporter is configured or OTEL_SDK_DISABLED=true', () => {
    const unconfigured = startTelemetry({})
    assert.equal(unconfigured.enabled, false)

    const disabled = startTelemetry({
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4317',
      OTEL_SDK_DISABLED: 'true',
    })
    assert.equal(disabled.enabled, false)
  })

  it('extracts W3C traceparent and records article render span hierarchy', async () => {
    const { sdk, spans } = createInMemoryTracingSdk()
    sdks.push(sdk)

    const { server, baseUrl } = await startServer()
    servers.push(server)

    const parentTraceId = '4bf92f3577b34da6a3ce929d0e0e4736'
    const parentSpanId = '00f067aa0ba902b7'

    const res = await fetch(`${baseUrl}/render`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        traceparent: `00-${parentTraceId}-${parentSpanId}-01`,
      },
      body: JSON.stringify({
        target: 'article',
        documentUrl: 'https://example.org/post/demo',
        markdown: '# Title\n\n```ts\nconst a = 1\n```',
      }),
    })
    assert.equal(res.status, 200)

    const serverSpan = spans.find(s => s.name === 'POST /render')
    assert(serverSpan, 'expected POST /render server span')
    assert.equal(serverSpan.kind, SpanKind.SERVER)
    assert.equal(serverSpan.spanContext().traceId, parentTraceId)
    assert.equal(serverSpan.parentSpanContext?.spanId, parentSpanId)
    assert.equal(serverSpan.attributes['http.request.method'], 'POST')
    assert.equal(serverSpan.attributes['http.route'], '/render')
    assert.equal(serverSpan.attributes['http.response.status_code'], 200)

    const processSpan = spans.find(s => s.name === 'markdown.process')
    assert(processSpan, 'expected markdown.process child span')
    assert.equal(processSpan.kind, SpanKind.INTERNAL)
    assert.equal(processSpan.spanContext().traceId, parentTraceId)
    assert.equal(
      processSpan.parentSpanContext?.spanId,
      serverSpan.spanContext().spanId,
    )
    assert.equal(processSpan.attributes['render.target'], 'article')
    assert.equal(processSpan.attributes['render.degraded'], false)
    assert.equal(processSpan.attributes['render.toc_count'], 1)
    assert.equal(typeof processSpan.attributes['render.parse_ms'], 'number')
    assert.equal(typeof processSpan.attributes['render.highlight_ms'], 'number')

    const feedSpan = spans.find(s => s.name === 'markdown.feed_html')
    assert(feedSpan, 'expected markdown.feed_html child span')
    assert.equal(feedSpan.kind, SpanKind.INTERNAL)
    assert.equal(feedSpan.spanContext().traceId, parentTraceId)
    assert.equal(
      feedSpan.parentSpanContext?.spanId,
      serverSpan.spanContext().spanId,
    )
    assert.equal(typeof feedSpan.attributes['render.feed_html_bytes'], 'number')
  })

  it('omits markdown.feed_html span for page renders', async () => {
    const { sdk, spans } = createInMemoryTracingSdk()
    sdks.push(sdk)

    const { server, baseUrl } = await startServer()
    servers.push(server)

    const res = await fetch(`${baseUrl}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'page',
        markdown: '# About',
      }),
    })
    assert.equal(res.status, 200)

    assert(spans.some(s => s.name === 'POST /render'))
    assert(spans.some(s => s.name === 'markdown.process'))
    assert.equal(
      spans.some(s => s.name === 'markdown.feed_html'),
      false,
    )
  })

  it('traces outbound link-card fetches without propagating traceparent and tracks failures', async () => {
    const { sdk, spans } = createInMemoryTracingSdk()
    sdks.push(sdk)
    const { provider, measurements } = createRecordingMeterProvider()
    metrics.setGlobalMeterProvider(provider)

    const seenHeaders: Array<Record<string, string>> = []
    let shouldFail = false
    const mockFetch: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers)
      const record: Record<string, string> = {}
      headers.forEach((value, key) => {
        record[key.toLowerCase()] = value
      })
      seenHeaders.push(record)

      if (shouldFail) {
        return new Response('upstream error', { status: 503 })
      }
      return Response.json({
        login: 'AlisaAkiron',
        name: 'Alisa',
        bio: 'Developer',
        avatar_url: 'https://avatars.githubusercontent.com/u/1',
        followers: 10,
        following: 5,
        public_repos: 20,
        company: null,
        blog: null,
        location: null,
        created_at: '2020-01-01T00:00:00Z',
      })
    }

    const { server, baseUrl } = await startServer({ fetch: mockFetch })
    servers.push(server)

    const okRes = await fetch(`${baseUrl}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'page',
        markdown: 'https://github.com/AlisaAkiron',
      }),
    })
    assert.equal(okRes.status, 200)

    const processSpan = spans.find(s => s.name === 'markdown.process')
    const clientSpan = spans.find(
      s => s.kind === SpanKind.CLIENT && s.name === 'HTTP GET',
    )
    assert(processSpan, 'expected markdown.process span')
    assert(clientSpan, 'expected outbound HTTP GET client span')
    assert.equal(
      clientSpan.parentSpanContext?.spanId,
      processSpan.spanContext().spanId,
    )
    assert.equal(clientSpan.attributes['server.address'], 'api.github.com')
    assert.equal(clientSpan.attributes['http.response.status_code'], 200)
    assert.equal(seenHeaders[0]?.traceparent, undefined)

    spans.length = 0
    shouldFail = true

    const failRes = await fetch(`${baseUrl}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'page',
        markdown: 'https://github.com/other-user',
      }),
    })
    assert.equal(failRes.status, 200)
    const failBody = (await failRes.json()) as { degraded: boolean }
    assert.equal(failBody.degraded, true)

    const failedClientSpan = spans.find(
      s => s.kind === SpanKind.CLIENT && s.name === 'HTTP GET',
    )
    assert(failedClientSpan)
    assert.equal(failedClientSpan.attributes['http.response.status_code'], 503)
    assert.equal(failedClientSpan.status.code, SpanStatusCode.ERROR)

    const failedProcessSpan = spans.find(s => s.name === 'markdown.process')
    assert.equal(failedProcessSpan?.attributes['render.degraded'], true)

    const failureMetric = measurements.find(
      m => m.name === 'renderer.markdown.fetch.failures',
    )
    assert(failureMetric, 'expected renderer.markdown.fetch.failures metric')
    assert.equal(failureMetric.attributes['render.failure_reason'], 'http')
    assert.equal(failureMetric.value, 1)
  })

  it('records HTTP, render, payload, and cache metrics across repeated renders', async () => {
    const { provider, measurements } = createRecordingMeterProvider()
    metrics.setGlobalMeterProvider(provider)

    const { server, baseUrl } = await startServer()
    servers.push(server)

    const payload = {
      target: 'article',
      documentUrl: 'https://example.org/post/metrics',
      markdown: '# Metrics\n\n```ts\nconst answer = 42\n```',
    }

    const first = await fetch(`${baseUrl}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    assert.equal(first.status, 200)

    const second = await fetch(`${baseUrl}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    assert.equal(second.status, 200)

    const byName = (name: string) => measurements.filter(m => m.name === name)

    const httpDurations = byName('http.server.request.duration')
    assert.equal(httpDurations.length, 2)
    assert.equal(httpDurations[0]?.attributes['http.route'], '/render')
    assert.equal(httpDurations[0]?.attributes['http.response.status_code'], 200)

    const activeNet = byName('http.server.active_requests').reduce(
      (sum, m) => sum + m.value,
      0,
    )
    assert.equal(activeNet, 0)

    assert.equal(byName('renderer.render.duration').length, 2)
    assert.equal(byName('renderer.render.count').length, 2)
    assert.equal(byName('renderer.markdown.parse.duration').length, 2)
    assert.equal(byName('renderer.markdown.highlight.duration').length, 2)

    const payloadKinds = new Set(
      byName('renderer.payload.bytes').map(
        m => m.attributes['render.payload_kind'],
      ),
    )
    assert.deepEqual(payloadKinds, new Set(['markdown', 'hast', 'feed_html']))

    const highlightLookups = byName('renderer.cache.lookups').filter(
      m => m.attributes['cache.namespace'] === 'highlight',
    )
    assert(
      highlightLookups.some(m => m.attributes['cache.result'] === 'miss'),
      'expected cache miss on first highlight',
    )
    assert(
      highlightLookups.some(m => m.attributes['cache.result'] === 'hit'),
      'expected cache hit on second highlight',
    )
  })
})
