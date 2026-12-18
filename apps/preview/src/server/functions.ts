import { getRequest } from '@tanstack/react-start/server'
import { FetchPool, createMemoryCache, processMarkdown } from '@planet/markdown'
import { createServerFn } from '@tanstack/react-start'
import {
  FAILURE_TTL_SECONDS,
  checkDocument,
  PREVIEW_MS,
} from '../render-options.ts'
import { loadConfig } from './config.ts'
import type { SerializedRender } from '../protocol.ts'

/** The page's settings; the root loader fetches them. */
export const getPreviewConfig = createServerFn({ method: 'GET' }).handler(() =>
  loadConfig(),
)

const cache = createMemoryCache()
const capacity = (value: string | undefined, fallback: number) => {
  const n = Number(value)
  return Number.isSafeInteger(n) && n > 0 ? n : fallback
}
const hostPool = new FetchPool(
  capacity(process.env.PREVIEW_FETCH_CONCURRENCY, 24),
)
const maxRenders = capacity(process.env.PREVIEW_RENDER_CONCURRENCY, 4)
let active = 0

/**
 * Server-side rendering of a document, as on the site: the pipeline runs
 * here and the page receives the hast tree. Like the site's renderMarkdown,
 * the tree crosses the RPC boundary as one JSON string instead of
 * thousands of nodes for the serializer to walk.
 */
export const renderDocument = createServerFn({ method: 'POST' })
  .validator((input: { content: string }) => {
    if (typeof input?.content !== 'string') {
      throw new Error('renderDocument requires { content: string }')
    }
    checkDocument(input.content)
    return { content: input.content }
  })
  .handler(async ({ data }): Promise<SerializedRender> => {
    if (active >= maxRenders)
      throw new Error('Preview is busy. Please retry shortly.')
    active++
    const start = performance.now()
    try {
      const signal = AbortSignal.any([
        getRequest().signal,
        AbortSignal.timeout(PREVIEW_MS),
      ])
      let metrics
      const { tree, ...rest } = await processMarkdown(data.content, {
        cache,
        hostPool,
        deadline: start + PREVIEW_MS,
        signal,
        onMetrics: value => {
          metrics = value
        },
        failureTtl: FAILURE_TTL_SECONDS,
        cardFailures: true,
        untrustedHtml: true,
      })
      const serialized = JSON.stringify(tree)
      console.info('preview render', {
        metrics,
        durationMs: performance.now() - start,
        waiting: hostPool.waiting,
        bytes: new TextEncoder().encode(serialized).length,
      })
      return { ...rest, tree: serialized }
    } finally {
      active--
    }
  })
