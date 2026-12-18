import type { MediaRenderMap } from '@planet/markdown'

export type RenderRequest = { markdown: string; mediaMap?: MediaRenderMap } & (
  | { target: 'article'; documentUrl: string }
  | { target: 'page' }
)
const isDocumentUrl = (value: unknown): value is string => {
  if (
    typeof value !== 'string' ||
    !/^https?:\/\/[^/]/i.test(value) ||
    /[\\\s]/.test(value)
  )
    return false
  try {
    const url = new URL(value)
    return !!url.hostname && !url.username && !url.password
  } catch {
    return false
  }
}
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
const validMedia = (map: unknown): map is MediaRenderMap =>
  record(map) &&
  Object.values(map).every(entry => {
    if (
      !record(entry) ||
      typeof entry.kind !== 'string' ||
      !['file', 'image', 'photo'].includes(entry.kind) ||
      typeof entry.mediaId !== 'string' ||
      typeof entry.contentType !== 'string' ||
      !isDocumentUrl(entry.url)
    )
      return false
    const validFields = (v: Record<string, unknown>) =>
      Object.entries(v).every(([key, value]) => {
        if (value == null) return true
        if (['width', 'height'].includes(key))
          return typeof value === 'number' && value > 0
        if (
          [
            'sizeBytes',
            'rating',
            'focalLengthMm',
            'focalLength35mm',
            'apertureF',
            'shutterUs',
            'iso',
          ].includes(key)
        )
          return typeof value === 'number'
        if (['gpsStripped', 'isHdr'].includes(key))
          return typeof value === 'boolean'
        return typeof value === 'string'
      })
    const { photo, variants, ...rest } = entry
    return (
      validFields(rest) &&
      (photo == null || (record(photo) && validFields(photo))) &&
      (variants == null ||
        (record(variants) &&
          Object.values(variants).every(
            v =>
              record(v) &&
              isDocumentUrl(v.url) &&
              typeof v.width === 'number' &&
              typeof v.height === 'number' &&
              validFields(v),
          )))
    )
  })

export const parseRenderRequest = (value: unknown): RenderRequest | string => {
  if (!record(value) || typeof value.markdown !== 'string')
    return 'Request body must include string field "markdown"'
  const { markdown, target, documentUrl, mediaMap } = value
  if (mediaMap !== undefined && !validMedia(mediaMap))
    return 'Optional field "mediaMap" must contain valid media records'
  if (target === 'page') return { target, markdown, mediaMap }
  if (target !== 'article') return 'Expected target article or page'
  if (!isDocumentUrl(documentUrl))
    return 'Articles require an absolute HTTP(S) documentUrl without credentials'
  return { target, documentUrl, markdown, mediaMap }
}
