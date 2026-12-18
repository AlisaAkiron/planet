# Renderer version 5

Planet and Preview use the same Markdown parser. The host picks the trust policy. Reviewed articles keep semantic HTML, custom classes, anchors and HTTP(S) frame sources. Preview scopes identifiers, restricts attributes and turns frames into links. Both paths drop author style blocks, inline styles and stylesheet links before generating code, math and other components. Fenced CSS and HTML remain readable.

## Private Atmos sidecar

Keep this service on a private network. For local testing, run `pnpm --filter @planet/renderer start`. The default listener is `127.0.0.1:3001`. Set `RENDER_SECRET` on the service and the matching Atmos secret to require the `X-Render-Secret` header. The default serialized body limit is 2 MiB.

Send JSON to `POST /render`. Both targets accept an optional `mediaMap` keyed by public media URL.

```json
{
  "target": "article",
  "documentUrl": "https://example.org/articles/first",
  "markdown": "[See details](#details)"
}
```

```json
{ "target": "page", "markdown": "# About" }
```

Both responses include `renderVersion`, serialized `hast`, `toc`, `degraded` and `hasExternalEmbeds`. Articles require an absolute HTTP(S) public URL without credentials. It provides the base for links and images in `feedHtml`. Pages skip portable conversion and return `feedHtml: null`. The sidecar never fetches the base URL to resolve references.

Pair this release with Atmos v5 rendering and apply its `RenderInputsV5` migration. Configure `Feed:SiteUrl` and `Feed:ArticlePathTemplate` with the public origin and a path containing `{slug}`. Check `GET /health` for render version 5. The scheduler rebuilds old translations from Markdown. Readers ignore incompatible snapshots until that finishes.

Run `pnpm --filter @planet/renderer test` for offline coverage. With the sidecar running, use `PLANET_TEST_URL=http://127.0.0.1:3001 dotnet test --solution Atmos.slnx` in Atmos to run the live client and feed contract tests.

### Telemetry (OpenTelemetry)

OpenTelemetry export is disabled (no-op) until an OTLP or exporter environment variable is configured (such as `OTEL_EXPORTER_OTLP_ENDPOINT` or `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` / `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`).

Supported standard environment variables:

- `OTEL_EXPORTER_OTLP_ENDPOINT` (and signal-specific `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`, `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`)
- `OTEL_EXPORTER_OTLP_PROTOCOL` (e.g. `grpc` or `http/protobuf`) and `OTEL_EXPORTER_OTLP_HEADERS`
- `OTEL_SERVICE_NAME` (defaults to `planet-renderer`) and `OTEL_RESOURCE_ATTRIBUTES`
- `OTEL_SDK_DISABLED=true` to force-disable telemetry

Inbound requests automatically extract W3C `traceparent` / `tracestate` headers from Atmos's `HttpClient`. Emitted spans cover `GET /health`, `POST /render`, `markdown.process`, `markdown.feed_html`, and outbound link-card metadata fetches (`HTTP <METHOD>`), alongside `http.server.*` (`http.server.request.duration`, `http.server.active_requests`) and `renderer.*` (`renderer.render.duration`, `renderer.render.count`, `renderer.markdown.parse.duration`, `renderer.markdown.highlight.duration`, `renderer.markdown.fetch.failures`, `renderer.payload.bytes`, `renderer.cache.lookups`) metrics.

## Preview limits and recovery

Browser mode renders locally. Images and metadata providers may receive network requests. Server mode uploads the draft to the preview server. Storage is separate for each mode. Use **Edit source only** to pause rendering. If a restored draft prevents startup, open `?recover=1` in the same mode or `?render=browser&recover=1` for the browser draft. Rendering resumes only on request.

Both modes accept 1 MiB of UTF-8 Markdown. The preview listener separately limits serialized requests to 4 MiB. Each render allows six simultaneous metadata calls, 48 metadata requests and 4 MiB total, with 512 KiB per response. Over-budget cards and expensive code fall back to links or plain source. Network work has a 12-second deadline, with cooperative checks between CPU stages. The browser also discards a stuck worker after 17 seconds.

The server defaults to four active renders and 24 concurrent metadata requests. Set `PREVIEW_RENDER_CONCURRENCY` and `PREVIEW_FETCH_CONCURRENCY` to tune those limits. Aggregate render logs contain timing, queue length, response size and fallback counts.

## Adding a component

1. Document the author syntax and add a typed entry in `packages/markdown/src/components.ts`. Raw HTML cannot instantiate internal elements.
2. Validate inputs in a plugin after the HTML guard. Preserve ordinary Markdown on a failed match. Keep any source needed only for portable output in the render context's weak map.
3. Register the interactive view in `MarkdownView.tsx` and a static conversion in `apps/renderer/src/feed-html.ts`. Preserve labels, reading order and destinations.
4. Test both presentations, raw-tag input and missing data. Bump the render version in both repositories when persisted output changes.
