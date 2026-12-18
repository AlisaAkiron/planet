import { checkDocument, PREVIEW_MS } from '../render-options'
import { renderDocument } from '../server/functions'
import type { RenderResponse } from '../protocol'

export type RenderMode = 'browser' | 'server'

export interface Renderer {
  render: (markdown: string, signal: AbortSignal) => Promise<RenderResponse>
}

export interface WorkerRequest {
  id: number
  markdown: string
}

export type WorkerResponse =
  | { id: number; result: RenderResponse }
  | { id: number; error: string }
  | { id: number; superseded: true }

const abortError = () => new DOMException('render aborted', 'AbortError')

/** Renders in this page's Web Worker (render.worker.ts). */
const createBrowserRenderer = (): Renderer => {
  const worker = new Worker(new URL('./render.worker.ts', import.meta.url), {
    type: 'module',
  })
  const pending = new Map<
    number,
    {
      cleanup: () => void
      resolve: (result: RenderResponse) => void
      reject: (error: unknown) => void
    }
  >()
  let nextId = 0
  const fail = () => {
    worker.terminate()
    if (browserRenderer === renderer) browserRenderer = undefined
    for (const job of pending.values()) {
      job.cleanup()
      job.reject(
        new Error(
          'Browser renderer stopped. Retry locally to start a new worker.',
        ),
      )
    }
    pending.clear()
  }
  worker.addEventListener('error', fail)
  worker.addEventListener('messageerror', fail)

  worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
    const response = event.data
    const request = pending.get(response.id)
    // Aborted on this side already: the answer has no one waiting.
    if (!request) return
    request.cleanup()
    pending.delete(response.id)
    if ('result' in response) request.resolve(response.result)
    else if ('error' in response) request.reject(new Error(response.error))
    else request.reject(abortError())
  })

  const renderer: Renderer = {
    render: (markdown, signal) =>
      new Promise((resolve, reject) => {
        signal.throwIfAborted()
        checkDocument(markdown)
        const id = nextId++
        const timeout = setTimeout(fail, PREVIEW_MS + 5000)
        const abort = () => {
          clearTimeout(timeout)
          pending.delete(id)
          reject(abortError())
          worker.postMessage({ cancel: id })
        }
        pending.set(id, {
          resolve,
          reject,
          cleanup: () => {
            clearTimeout(timeout)
            signal.removeEventListener('abort', abort)
          },
        })
        signal.addEventListener('abort', abort, { once: true })
        try {
          worker.postMessage({ id, markdown } satisfies WorkerRequest)
        } catch {
          fail()
        }
      }),
  }
  return renderer
}

/** Renders on the server; only the server build offers it. */
const serverRenderer: Renderer = {
  render: (markdown, signal) => {
    checkDocument(markdown)
    return renderDocument({ data: { content: markdown }, signal })
  },
}

let browserRenderer: Renderer | undefined

/**
 * One renderer per mode for the page's lifetime — created outside React,
 * so StrictMode's double-invoked initializers can't spawn a second worker.
 */
export const getRenderer = (mode: RenderMode): Renderer => {
  // Constant-folded per build, so the static bundle carries no server call.
  if (import.meta.env.PREVIEW_TARGET === 'server' && mode === 'server') {
    return serverRenderer
  }
  browserRenderer ??= createBrowserRenderer()
  return browserRenderer
}
