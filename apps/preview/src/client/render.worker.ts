/// <reference lib="webworker" />
import { createMemoryCache, processMarkdown } from '@planet/markdown'
import {
  FAILURE_TTL_SECONDS,
  checkDocument,
  PREVIEW_MS,
} from '../render-options'
import type { WorkerRequest, WorkerResponse } from './renderer'

/**
 * Browser-mode rendering: the whole pipeline runs here, off the main
 * thread, so typing stays smooth through renders and shiki's first WASM
 * compile. The worker fetches link-card metadata directly from providers.
 * The page can also load remote images and embeds from the rendered tree.
 */

// Browsers send their own User-Agent, and setting one makes a request
// non-simple — the CORS preflight that forces is rejected by metadata
// APIs that would otherwise answer a simple cross-origin GET.
//
// Redirects are left to the browser: it hides a manual redirect's status
// and Location (an opaque response), so the renderer's same-host hop
// can't run here. That hop guards servers against being pivoted to other
// hosts; a browser fetching under CORS has nothing to guard.
const browserFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers)
  headers.delete('user-agent')
  return fetch(input, { ...init, headers, redirect: 'follow' })
}

const options = {
  cache: createMemoryCache(),
  failureTtl: FAILURE_TTL_SECONDS,
  fetch: browserFetch,
  cardFailures: true,
  untrustedHtml: true,
}

const post = (message: WorkerResponse) => self.postMessage(message)

// Latest wins: while a render runs, only the newest request waits; any
// request it replaces is answered as superseded, never rendered.
let queued: WorkerRequest | null = null
let running = false
let active: { id: number; controller: AbortController } | undefined

const drain = async () => {
  running = true
  while (queued) {
    const { id, markdown } = queued
    queued = null
    try {
      checkDocument(markdown)
      const controller = new AbortController()
      active = { id, controller }
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(PREVIEW_MS),
      ])
      const result = await processMarkdown(markdown, {
        ...options,
        signal,
        deadline: performance.now() + PREVIEW_MS,
      })
      if (!controller.signal.aborted) post({ id, result })
      else post({ id, superseded: true })
    } catch (error) {
      post({
        id,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  active = undefined
  running = false
}

self.addEventListener(
  'message',
  (event: MessageEvent<WorkerRequest | { cancel: number }>) => {
    if ('cancel' in event.data) {
      if (active?.id === event.data.cancel) active.controller.abort()
      if (queued?.id === event.data.cancel) queued = null
      return
    }
    active?.controller.abort()
    if (queued) post({ id: queued.id, superseded: true })
    queued = event.data
    if (!running) void drain()
  },
)
