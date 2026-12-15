import { SKIP, visit } from 'unist-util-visit'
import { renderContextOf } from '../context.ts'
import type { Element, Root } from 'hast'
import type { Plugin } from 'unified'

/**
 * Enriches standalone <img> nodes using server-provided mediaMap metadata.
 * - Photo media items are promoted to <photo-frame> (carrying display variant,
 *   thumbhash, dimensions, and serialized EXIF/variant payload) BEFORE rehypeZoomImage.
 * - Common Image items receive width, height, and thumbhash attributes before
 *   rehypeZoomImage renames them to <zoom-image>.
 */
export const rehypeMediaMeta: Plugin<[], Root> = () => (tree, file) => {
  const { mediaMap } = renderContextOf(file)
  if (!mediaMap) return

  const linked = new Set<Element>()
  visit(tree, 'element', node => {
    if (node.tagName !== 'a') return
    visit(node, 'element', inner => {
      if (inner.tagName === 'img') linked.add(inner)
    })
    return SKIP
  })

  visit(tree, 'element', node => {
    if (node.tagName !== 'img' || linked.has(node)) return
    const src =
      typeof node.properties.src === 'string' ? node.properties.src : ''
    if (!src) return

    const info = mediaMap[src]
    if (!info) return

    if (info.kind === 'photo') {
      const displayVariant = info.variants?.display
      const existingAlt =
        typeof node.properties.alt === 'string' ? node.properties.alt : ''
      const existingTitle =
        typeof node.properties.title === 'string' ? node.properties.title : ''
      const resolvedTitle = existingTitle || info.photo?.title || undefined
      const resolvedWidth = displayVariant?.width ?? info.width ?? undefined
      const resolvedHeight = displayVariant?.height ?? info.height ?? undefined

      node.tagName = 'photo-frame'
      node.properties = {
        ...node.properties,
        src: displayVariant?.url ?? info.url,
        alt: existingAlt || info.alt || '',
        ...(resolvedTitle ? { title: resolvedTitle } : {}),
        ...(resolvedWidth != null ? { width: resolvedWidth } : {}),
        ...(resolvedHeight != null ? { height: resolvedHeight } : {}),
        ...(info.thumbhash ? { thumbhash: info.thumbhash } : {}),
        photo: JSON.stringify(info),
      }
      return
    }

    if (info.kind === 'image') {
      if (node.properties.width == null && info.width != null) {
        node.properties.width = info.width
      }
      if (node.properties.height == null && info.height != null) {
        node.properties.height = info.height
      }
      if (node.properties.thumbhash == null && info.thumbhash) {
        node.properties.thumbhash = info.thumbhash
      }
    }
  })
}
