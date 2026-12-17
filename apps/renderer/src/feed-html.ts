import { escapeAttribute, escapeText } from 'entities'
import type { CardPayload } from '@planet/markdown'
import type { Element, Properties, Root, RootContent } from 'hast'

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

const PROPERTY_MAP: Record<string, string> = {
  className: 'class',
  htmlFor: 'for',
  tabIndex: 'tabindex',
  readOnly: 'readonly',
  colSpan: 'colspan',
  rowSpan: 'rowspan',
}

const toAttrName = (prop: string): string => {
  if (PROPERTY_MAP[prop]) return PROPERTY_MAP[prop]
  if (prop.startsWith('aria') && prop.length > 4) {
    return `aria-${prop
      .slice(4)
      .replace(/[A-Z]/g, m => `-${m.toLowerCase()}`)
      .replace(/^-/, '')}`
  }
  if (prop.startsWith('data') && prop.length > 4) {
    return `data-${prop
      .slice(4)
      .replace(/[A-Z]/g, m => `-${m.toLowerCase()}`)
      .replace(/^-/, '')}`
  }
  return prop.toLowerCase()
}

const serializeAttributes = (
  properties: Properties | undefined,
  omitKeys?: ReadonlySet<string>,
): string => {
  if (!properties) return ''
  const parts: string[] = []
  for (const [key, value] of Object.entries(properties)) {
    if (value === undefined || value === null || value === false) continue
    if (key.startsWith('on') || omitKeys?.has(key)) continue
    const attrName = toAttrName(key)
    if (value === true) {
      parts.push(` ${attrName}`)
      continue
    }
    const serialized = Array.isArray(value) ? value.join(' ') : String(value)
    parts.push(` ${attrName}="${escapeAttribute(serialized)}"`)
  }
  return parts.join('')
}

const ZOOM_IMAGE_OMIT_ATTRS = new Set(['thumbhash'])
const PHOTO_FRAME_OMIT_ATTRS = new Set(['photo', 'thumbhash', 'inline'])

const isHeadingAnchor = (node: Element): boolean => {
  if (node.tagName !== 'a') return false
  const cls = node.properties?.className
  return Array.isArray(cls) && cls.includes('heading-anchor')
}

const renderLinkCard = (rawCard: unknown): string => {
  if (typeof rawCard !== 'string') return ''
  try {
    const payload = JSON.parse(rawCard) as CardPayload
    const href = escapeAttribute(payload.url)
    const title = escapeText(payload.meta?.title || payload.url)
    const description = payload.meta?.description
      ? `<br>${escapeText(payload.meta.description)}`
      : ''
    return `<blockquote><p><a href="${href}"><strong>${title}</strong></a>${description}</p></blockquote>`
  } catch {
    return ''
  }
}

const renderMediaEmbed = (properties: Properties | undefined): string => {
  const kind = String(properties?.kind ?? '')
  const src = String(properties?.src ?? '')
  if (!src) return ''
  const escapedSrc = escapeAttribute(src)
  const label = escapeText(
    typeof properties?.title === 'string' && properties.title
      ? properties.title
      : src,
  )
  const tag = kind === 'video' ? 'video' : 'audio'
  return `<${tag} controls src="${escapedSrc}"><a href="${escapedSrc}">${label}</a></${tag}>`
}

export interface FeedHtmlResult {
  feedHtml: string
  hasExternalEmbeds: boolean
}

/**
 * Converts a @planet/markdown HAST tree into standalone, RSS/Atom-safe HTML.
 */
export const renderFeedHtml = (tree: Root): FeedHtmlResult => {
  let hasExternalEmbeds = false

  const visitNode = (node: RootContent): string => {
    switch (node.type) {
      case 'text':
        return escapeText(node.value)
      case 'raw':
      case 'comment':
      case 'doctype':
        return ''
      case 'element': {
        if (isHeadingAnchor(node)) {
          return ''
        }

        if (node.tagName === 'code-block') {
          return typeof node.properties?.html === 'string'
            ? node.properties.html
            : ''
        }

        if (node.tagName === 'katex-math') {
          return typeof node.properties?.html === 'string'
            ? node.properties.html
            : ''
        }

        if (node.tagName === 'mermaid-block') {
          const code = String(node.properties?.code ?? '')
          return `<pre><code class="language-mermaid">${escapeText(code)}</code></pre>`
        }

        if (node.tagName === 'zoom-image') {
          return `<img${serializeAttributes(node.properties, ZOOM_IMAGE_OMIT_ATTRS)}>`
        }

        if (node.tagName === 'photo-frame') {
          const img = `<img${serializeAttributes(node.properties, PHOTO_FRAME_OMIT_ATTRS)}>`
          if (node.properties?.inline) {
            return img
          }
          const title =
            typeof node.properties?.title === 'string'
              ? node.properties.title
              : ''
          return title
            ? `<figure>${img}<figcaption>${escapeText(title)}</figcaption></figure>`
            : `<p>${img}</p>`
        }

        if (node.tagName === 'media-embed') {
          return renderMediaEmbed(node.properties)
        }

        if (node.tagName === 'link-card') {
          hasExternalEmbeds = true
          return renderLinkCard(node.properties?.card)
        }

        const attrs = serializeAttributes(node.properties)
        if (VOID_ELEMENTS.has(node.tagName)) {
          return `<${node.tagName}${attrs}>`
        }

        const inner = node.children.map(visitNode).join('')
        return `<${node.tagName}${attrs}>${inner}</${node.tagName}>`
      }
    }
  }

  const feedHtml = tree.children.map(visitNode).join('')
  return { feedHtml, hasExternalEmbeds }
}
