import {
  RENDER_VERSION,
  sha256Hex,
  type MediaRenderMap,
} from '@planet/markdown'

// Use ordinal key order, including photo metadata and nested variants.
// The web host always uses reviewed HTML and disables card diagnostics.
export const renderCacheKey = async (
  content: string,
  mediaMap?: MediaRenderMap,
) => {
  const input = JSON.stringify([content, mediaMap], (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return value
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map(key => [key, value[key]]),
    )
  })
  return `md:v${RENDER_VERSION}:${await sha256Hex(input)}`
}
