import { slug } from 'github-slugger'
import { visit } from 'unist-util-visit'
import { renderContextOf } from '../context.ts'
import type { ElementContent, Root } from 'hast'
import type { VFile } from 'vfile'

export interface TocEntry {
  id: string
  depth: number
  text: string
}

declare module 'vfile' {
  interface DataMap {
    toc: TocEntry[]
  }
}

const HEADING = /^h([1-6])$/

/**
 * Gives every heading a GitHub-style slug id (Unicode-safe: CJK characters
 * survive, duplicates get -1/-2 suffixes), appends a hover anchor link, and
 * collects the ToC into vfile data.
 */
export const rehypeHeadings = () => (tree: Root, file: VFile) => {
  const { sources, untrustedHtml } = renderContextOf(file)
  const label = (n: ElementContent): string =>
    n.type === 'text'
      ? n.value
      : n.type === 'element'
        ? (sources.get(n) ?? n.children.map(label).join(''))
        : ''
  const used = new Set<string>()
  const counters = new Map<string, number>()
  const reserve = (base: string) => {
    let id = base
    let n = counters.get(base) ?? 0
    while (used.has(id)) id = base + '-' + ++n
    counters.set(base, n)
    used.add(id)
    return id
  }
  visit(tree, 'element', node => {
    if (node.properties.id)
      node.properties.id = reserve(String(node.properties.id))
  })
  const toc: TocEntry[] = []
  visit(tree, 'element', node => {
    const match = HEADING.exec(node.tagName)
    if (!match) return
    // Skip headings that already carry an id (e.g. the GFM footnotes label,
    // which other nodes reference via aria-labelledby).
    if (node.properties.id) return
    const text = label(node)
    const id = reserve(
      (untrustedHtml ? 'preview-' : '') + (slug(text) || 'section'),
    )
    node.properties.id = id
    toc.push({ id, depth: Number(match[1]), text })
    node.children.push({
      type: 'element',
      tagName: 'a',
      properties: {
        href: `#${id}`,
        className: ['heading-anchor'],
        ariaHidden: 'true',
        tabIndex: -1,
      },
      children: [{ type: 'text', value: '#' }],
    })
  })
  file.data.toc = toc
}
