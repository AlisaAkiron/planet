import { escapeText } from 'entities'
import { FetchPool } from './fetch-pool.ts'
import { createFetcher } from './fetch.ts'
import { highlightMany } from './highlight.ts'
import type { MarkdownCache } from './cache.ts'
import type { FetchFailure, Fetcher } from './fetch.ts'
import type { HighlightRequest } from './highlight.ts'
import type { MediaRenderMap } from './media.ts'
import type { Element } from 'hast'
import type { VFile } from 'vfile'

export interface RenderOptions {
  signal?: AbortSignal
  /** Cooperative deadline for CPU-bound stages before optional metadata. */
  deadline?: number
  hostPool?: FetchPool
  onMetrics?: (metrics: RenderMetrics) => void
  sources?: WeakMap<Element, string>
  /** Where fetched metadata and highlighted code persist between renders. */
  cache?: MarkdownCache
  /** Seconds a failed metadata fetch is remembered; see FetchOptions. */
  failureTtl?: number
  /** The network call for metadata fetches; see FetchOptions. */
  fetch?: typeof fetch
  /**
   * Record on each link card why its metadata fetches failed
   * (CardPayload.failures), for hosts that show it — the editor preview.
   * Off by default: published pages just fall back to the plain card.
   */
  cardFailures?: boolean
  /**
   * Treat raw HTML in the document as hostile: drop script-capable
   * elements and attributes, link to frames. For hosts that render
   * documents they didn't write — the preview. The site renders only
   * its owner's posts, where embeds may need the full HTML.
   */
  untrustedHtml?: boolean
  /** Map of referenced media URLs to server-known metadata (kind, dimensions, thumbhash, EXIF/variants). */
  mediaMap?: MediaRenderMap
}

/**
 * Per-render services handed to the plugins through the vfile. Passed
 * explicitly rather than through AsyncLocalStorage, so the renderer runs
 * unchanged on Workers, Node, or in a browser (worker).
 */
export interface RenderMetrics {
  parseMs: number
  highlightMs: number
  skipped: number
  failures: Partial<Record<FetchFailure['reason'], number>>
}
export interface RenderContext {
  checkpoint: () => void
  metrics: RenderMetrics
  failure: (failure: FetchFailure) => void
  sources: WeakMap<Element, string>
  fetch: Fetcher
  highlight: (requests: HighlightRequest[]) => Promise<string[]>
  /** Whether any metadata fetch in this render failed. */
  readonly failed: boolean
  /** Whether link cards should carry their failures; see RenderOptions. */
  readonly cardFailures: boolean
  /** See RenderOptions. */
  readonly untrustedHtml: boolean
  /** Server-supplied media metadata lookup keyed by public URL. */
  readonly mediaMap?: MediaRenderMap
  /**
   * The same context, with fetch failures also reported to `listener` —
   * how a link card collects the failures of its own fetches while cards
   * resolve concurrently.
   */
  observe: (listener: (failure: FetchFailure) => void) => RenderContext
}

declare module 'vfile' {
  interface DataMap {
    renderContext: RenderContext
  }
}

export const createRenderContext = ({
  cache,
  signal,
  deadline,
  hostPool,
  failureTtl,
  fetch,
  cardFailures = false,
  untrustedHtml = false,
  mediaMap,
  sources = new WeakMap<Element, string>(),
}: RenderOptions = {}): RenderContext => {
  let failed = false
  const metrics: RenderMetrics = {
    parseMs: 0,
    highlightMs: 0,
    skipped: 0,
    failures: {},
  }
  const pool = new FetchPool(6)
  const budget = untrustedHtml
    ? { remaining: 4 * 1024 * 1024, requests: 48 }
    : undefined
  const checkpoint = () => {
    signal?.throwIfAborted()
    if (deadline !== undefined && performance.now() > deadline)
      throw new Error('Preview render time limit reached')
  }
  let highlightChars = 100_000
  const highlight = async (requests: HighlightRequest[]) => {
    checkpoint()
    const start = performance.now()
    const work: HighlightRequest[] = []
    const indices = requests.map(r => {
      if (
        untrustedHtml &&
        (r.code.length > 32000 ||
          r.code.length > highlightChars ||
          work.length >= 128 ||
          r.code.split('\n').some(line => line.length > 4096))
      ) {
        metrics.skipped++
        return -1
      }
      highlightChars -= r.code.length
      return work.push(r) - 1
    })
    const results = await highlightMany(work, cache)
    checkpoint()
    metrics.highlightMs += performance.now() - start
    return indices.map((index, i) =>
      index === -1
        ? '<pre><code>' + escapeText(requests[i].code) + '</code></pre>'
        : results[index],
    )
  }
  const recordFailure = (failure: FetchFailure) => {
    const { reason, status } = failure
    metrics.failures[reason] = (metrics.failures[reason] ?? 0) + 1
    if (reason === 'limit') metrics.skipped++
    else if (status !== 404 && status !== 410) failed = true
  }

  const withListener = (
    listener?: (failure: FetchFailure) => void,
  ): RenderContext => ({
    // Fetchers are cheap: the cache and the in-flight dedup they share are
    // keyed by the cache, not by fetcher.
    metrics,
    checkpoint,
    failure: recordFailure,
    fetch: createFetcher(
      { cache, failureTtl, fetch, signal, hostPool, budget, pool },
      issue => {
        recordFailure(issue)
        listener?.(issue)
      },
    ),
    highlight,
    get failed() {
      return failed
    },
    cardFailures,
    untrustedHtml,
    mediaMap,
    sources,
    observe: next =>
      withListener(failure => {
        listener?.(failure)
        next(failure)
      }),
  })

  return withListener()
}

export const renderContextOf = (file: VFile): RenderContext => {
  const context = file.data.renderContext
  if (!context) throw new Error('render context missing from the vfile')
  return context
}
