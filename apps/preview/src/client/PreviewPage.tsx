import { MarkdownView } from '@planet/markdown/react'
import { useLoaderData } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { isRenderMessage } from '../protocol'
import { pickMode } from './mode'
import { PreviewLinkCard, RenderModeContext } from './PreviewLinkCard'
import { About } from './About'
import { Toolbar } from './Toolbar'
import { useRender } from './useRender'
import { useTheme } from './useTheme'
import type { PreviewTheme, ReadyMessage } from '../protocol'
import type { RenderMode } from './renderer'
import type { MarkdownComponents } from '@planet/markdown/react'

/**
 * Embedded in an editor (an iframe): documents arrive by postMessage from
 * an allowed origin. Opened directly: a scratch editor beside the preview,
 * for trying the renderer without a plugin. Either way the document
 * renders in this page's Web Worker, or on the server when it offers that.
 */
export const PreviewPage = () => {
  const config = useLoaderData({ from: '__root__' })
  // Client-only route (ssr: false), so window is always there.
  const [embedded] = useState(() => window.parent !== window)
  const [mode] = useState(() => pickMode(config))
  const [markdown, setMarkdown] = useState<string | null>(null)
  const [theme, setTheme] = useState<PreviewTheme>()
  useTheme(theme)
  const [retry, setRetry] = useState(0)
  const [paused, setPaused] = useState(
    () =>
      !embedded && new URLSearchParams(location.search).get('recover') === '1',
  )
  const recover = (value: boolean) => {
    const url = new URL(location.href)
    if (value) url.searchParams.set('recover', '1')
    else url.searchParams.delete('recover')
    history.replaceState(history.state, '', url)
    setPaused(value)
  }
  const { result, error } = useRender(paused ? null : markdown, mode, retry)

  useEffect(() => {
    if (!embedded) return
    const onMessage = (event: MessageEvent) => {
      // Only the embedding editor itself: right origin and the parent
      // frame, not another frame the page happens to share it with.
      if (
        event.source !== window.parent ||
        !config.allowedOrigins.includes(event.origin) ||
        !isRenderMessage(event.data)
      ) {
        return
      }
      setMarkdown(event.data.markdown)
      setTheme(event.data.theme)
    }
    window.addEventListener('message', onMessage)
    const ready: ReadyMessage = { type: 'planet-preview:ready' }
    window.parent.postMessage(ready, '*')
    return () => window.removeEventListener('message', onMessage)
  }, [embedded, config])

  const preview = (
    <RenderModeContext value={mode}>
      <main className="min-w-0 flex-1 px-6 py-8">
        <Toolbar mode={mode} />
        {!embedded && (
          <button className="btn btn-sm mb-3" onClick={() => recover(!paused)}>
            {paused ? 'Resume ' + mode + ' rendering' : 'Edit source only'}
          </button>
        )}
        {paused && (
          <p>Rendering paused. You can edit your saved draft locally.</p>
        )}
        {!paused && error && (
          <div
            role="alert"
            className="alert alert-error alert-soft mb-6 text-sm"
          >
            Render failed: {error}{' '}
            <button className="btn btn-sm" onClick={() => setRetry(n => n + 1)}>
              {mode === 'browser' ? 'Retry locally' : 'Retry'}
            </button>
          </div>
        )}
        {!paused && result?.stylesIgnored && (
          <p role="status" className="alert alert-warning mb-3 text-sm">
            Author styles were ignored. Use a fenced code block to show CSS.
          </p>
        )}
        {!paused && result?.limited && (
          <p role="status" className="alert alert-info mb-3 text-sm">
            Some links or code blocks use a simpler preview because a rendering
            limit was reached.
          </p>
        )}
        {!paused && result && (
          <MarkdownView
            tree={result.tree}
            components={components}
            className="mx-auto max-w-3xl"
          />
        )}
      </main>
    </RenderModeContext>
  )

  if (embedded) return preview
  return (
    <div className="flex min-h-screen">
      <ScratchEditor key={mode} mode={mode} onChange={setMarkdown} />
      {preview}
    </div>
  )
}

// Module-level so MarkdownView's conversion stays memoized across renders.
const components: MarkdownComponents = { 'link-card': PreviewLinkCard }

const LEGACY_STORAGE_KEY = 'planet-preview-scratch'

const ScratchEditor = ({
  mode,
  onChange,
}: {
  mode: RenderMode
  onChange: (value: string) => void
}) => {
  const storageKey = `${LEGACY_STORAGE_KEY}-${mode}`
  const [value, setValue] = useState(() => {
    try {
      // Restored drafts render automatically. The old shared key may hold a
      // private browser draft, so only the browser renderer may read it.
      const saved = localStorage.getItem(storageKey)
      if (saved !== null || mode === 'server') return saved ?? ''
      return localStorage.getItem(LEGACY_STORAGE_KEY) ?? ''
    } catch {
      return ''
    }
  })

  // Debounced like an editor plugin would, so typing doesn't fire a
  // render per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      onChange(value)
      try {
        localStorage.setItem(storageKey, value)
        if (mode === 'browser') localStorage.removeItem(LEGACY_STORAGE_KEY)
      } catch {
        // Keep rendering when storage is blocked or full.
      }
    }, 150)
    return () => clearTimeout(timer)
  }, [value, onChange, mode, storageKey])

  return (
    <aside className="sticky top-0 flex h-screen w-1/2 flex-col border-r border-base-300 bg-base-200">
      <About mode={mode} />
      <textarea
        aria-label="Markdown source"
        placeholder="Type or paste markdown…"
        value={value}
        onChange={event => setValue(event.target.value)}
        className="min-h-0 flex-1 resize-none bg-transparent p-6 font-mono text-sm outline-none"
      />
    </aside>
  )
}
