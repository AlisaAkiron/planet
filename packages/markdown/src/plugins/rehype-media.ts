import { SKIP, visit } from 'unist-util-visit'
import { AUDIO_EXTENSIONS, VIDEO_EXTENSIONS } from '../config.ts'
import { bareLinkHref, soleSignificantChild } from './bare-link.ts'
import type { Root } from 'hast'

const extensionRe = (extensions: string[]) =>
  new RegExp(`\\.(${extensions.join('|')})$`, 'i')

const VIDEO_RE = extensionRe(VIDEO_EXTENSIONS)
const AUDIO_RE = extensionRe(AUDIO_EXTENSIONS)

const mediaKind = (url: string) => {
  try {
    const { pathname } = new URL(url, 'https://media.invalid/')
    return VIDEO_RE.test(pathname)
      ? 'video'
      : AUDIO_RE.test(pathname)
        ? 'audio'
        : null
  } catch {
    return null
  }
}

/**
 * Turns paragraphs that contain only a bare media-file link (or only an
 * image whose src is a media file) into <media-embed kind src title?>.
 */
export const rehypeMedia = () => (tree: Root) => {
  visit(tree, 'element', (node, index, parent) => {
    if (
      !parent ||
      index === undefined ||
      node.tagName !== 'p' ||
      Object.keys(node.properties).length
    )
      return
    const child = soleSignificantChild(node)
    if (child?.type !== 'element') return

    let src: string | undefined
    let title: string | undefined
    if (child.tagName === 'a') {
      src = bareLinkHref(child) ?? undefined
    } else if (child.tagName === 'img') {
      src = String(child.properties.src ?? '')
      if (child.properties.alt) title = String(child.properties.alt)
    } else {
      return
    }

    const kind = src ? mediaKind(src) : null
    if (!kind || !src) return
    parent.children[index] = {
      type: 'element',
      tagName: 'media-embed',
      properties: { kind, src, title },
      children: [],
    }
    return SKIP
  })
}
