/**
 * Failed link-card fetches are remembered this long, in both render modes.
 * The page re-renders on every edit; without this, a rate-limited API
 * (GitHub allows 60 unauthenticated requests an hour) would be retried on
 * each keystroke.
 */
export const FAILURE_TTL_SECONDS = 300

// Serialized RPC envelopes have their own limit. Both renderers apply the
// same UTF-8 source limit, including restored and embedded drafts.
export const MAX_BODY_BYTES = 4 * 1024 * 1024
export const MAX_DOCUMENT_BYTES = 1024 * 1024
export const PREVIEW_MS = 12_000
export const checkDocument = (markdown: string) => {
  if (
    markdown.length > MAX_DOCUMENT_BYTES ||
    new TextEncoder().encode(markdown).length > MAX_DOCUMENT_BYTES
  )
    throw new Error('Preview supports up to 1 MiB of Markdown')
}
