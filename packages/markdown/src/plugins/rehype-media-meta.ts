import { toString } from 'hast-util-to-string'
import { SKIP, visit } from 'unist-util-visit'
import { renderContextOf } from '../context.ts'
import { soleSignificantChild } from './bare-link.ts'
import type { MediaRenderInfo } from '../media.ts'
import type { Element, Properties, Root } from 'hast'
import type { Plugin } from 'unified'

// Only cache-busting parameters and fragments are dimension-neutral.
// Unknown queries (including signatures and resize options) require exact metadata.
const lookup = (map: Record<string, MediaRenderInfo>, src: string) => {
  if (!src) return
  const exact = Object.prototype.hasOwnProperty.call(map, src)
  const base = src.split(/[?#]/)[0]
  if (!exact && !Object.prototype.hasOwnProperty.call(map, base)) return
  const info = map[exact ? src : base]
  if (
    !info ||
    typeof info.url !== 'string' ||
    (info.photo?.title != null && typeof info.photo.title !== 'string')
  )
    return
  if (src === base) return info
  const query = src.split('#')[0].split('?')[1]
  if (
    !exact &&
    query &&
    [...new URLSearchParams(query).keys()].some(
      k => !['v', 'version', 'cache'].includes(k),
    )
  )
    return
  // The map entry for a variant also describes the larger original.
  // Keep this exact URL and the dimensions of the referenced variant.
  const variant = Object.values(info.variants ?? {}).find(
    v => v?.url === src || v?.url === base,
  )
  return {
    ...info,
    url: src,
    variants: null,
    width: variant?.width ?? info.width,
    height: variant?.height ?? info.height,
  }
}
const buildPhotoProperties = (
  img: Element,
  info: MediaRenderInfo,
  options: { inline?: boolean; fallbackTitle?: string },
): Properties => {
  const displayVariant = info.variants?.display
  const existingAlt =
    typeof img.properties.alt === 'string' ? img.properties.alt : ''
  const existingTitle =
    typeof img.properties.title === 'string' ? img.properties.title : ''
  const resolvedTitle =
    existingTitle || options.fallbackTitle || info.photo?.title || undefined
  const resolvedWidth =
    img.properties.width ?? displayVariant?.width ?? info.width ?? undefined
  const resolvedHeight =
    img.properties.height ?? displayVariant?.height ?? info.height ?? undefined

  return {
    ...img.properties,
    src: displayVariant?.url ?? info.url,
    alt: existingAlt || info.alt || '',
    ...(resolvedTitle ? { title: resolvedTitle } : {}),
    ...(resolvedWidth != null ? { width: resolvedWidth } : {}),
    ...(resolvedHeight != null ? { height: resolvedHeight } : {}),
    ...(info.thumbhash ? { thumbhash: info.thumbhash } : {}),
    ...(options.inline ? { inline: true } : {}),
    photo: JSON.stringify(info),
  }
}

const createPhotoFrame = (
  img: Element,
  info: MediaRenderInfo,
  options: { inline?: boolean; fallbackTitle?: string },
): Element => ({
  type: 'element',
  tagName: 'photo-frame',
  properties: buildPhotoProperties(img, info, options),
  children: [],
})

/**
 * Enriches standalone <img> nodes using server-provided mediaMap metadata.
 * - Standalone <p><img></p> and titled <figure><img><figcaption></figure>
 *   blocks for Photo media items are promoted to block-level <photo-frame>
 *   elements so PhotoFrame's <figure> never nests inside <p> or another <figure>.
 * - Inline photos (mixed with text) become <photo-frame inline>.
 * - Common Image items receive width, height, and thumbhash attributes before
 *   rehypeZoomImage renames them to <zoom-image>.
 */
export const rehypeMediaMeta: Plugin<[], Root> = () => (tree, file) => {
  const { mediaMap } = renderContextOf(file)
  if (!mediaMap) return

  // Pass 1: promote block-level photo paragraphs and figures to root <photo-frame>
  visit(tree, 'element', (node, index, parent) => {
    if (!parent || index === undefined) return

    if (node.tagName === 'a') return SKIP
    if (Object.keys(node.properties).length) return
    if (node.tagName === 'p') {
      const child = soleSignificantChild(node)
      if (child?.type !== 'element' || child.tagName !== 'img') return
      const src =
        typeof child.properties.src === 'string' ? child.properties.src : ''
      const info = lookup(mediaMap, src)
      if (info?.kind !== 'photo') return

      parent.children[index] = createPhotoFrame(child, info, {})
      return SKIP
    }

    if (node.tagName === 'figure') {
      const img = node.children.find(
        (child): child is Element =>
          child.type === 'element' && child.tagName === 'img',
      )
      if (!img) return
      const src =
        typeof img.properties.src === 'string' ? img.properties.src : ''
      const info = lookup(mediaMap, src)
      if (info?.kind !== 'photo') return

      const figcaption = node.children.find(
        (child): child is Element =>
          child.type === 'element' && child.tagName === 'figcaption',
      )
      const parts = node.children.filter(
        c => c.type !== 'text' || c.value.trim(),
      )
      if (
        parts[0] !== img ||
        parts.length !== (figcaption ? 2 : 1) ||
        (figcaption &&
          (Object.keys(figcaption.properties).length ||
            figcaption.children.some(c => c.type !== 'text') ||
            (img.properties.title &&
              img.properties.title !== toString(figcaption))))
      )
        return
      const fallbackTitle = figcaption ? toString(figcaption).trim() : ''

      parent.children[index] = createPhotoFrame(img, info, { fallbackTitle })
      return SKIP
    }
  })

  // Pass 2: enrich remaining unlinked <img> nodes and handle inline photos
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

    const info = lookup(mediaMap, src)
    if (!info) return

    if (info.kind === 'photo') {
      node.tagName = 'photo-frame'
      node.properties = buildPhotoProperties(node, info, { inline: true })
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
