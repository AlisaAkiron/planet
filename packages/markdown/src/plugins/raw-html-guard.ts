import { isComponent } from '../components.ts'
import type { Element, Root, RootContent, Properties } from 'hast'

const tags = (list: string) => new Set(list.split(' '))
const allowed = tags(
  'a abbr b bdi bdo blockquote br caption cite code col colgroup dd del details dfn div dl dt em figure figcaption h1 h2 h3 h4 h5 h6 hr i img input ins kbd li mark ol p pre q rp rt ruby s samp section small span strong sub summary sup table tbody td tfoot th thead time tr u ul var wbr',
)
const drop = tags(
  'script object embed applet frame frameset meta base link svg math template noscript textarea select button audio video canvas head',
)
const attributes: Record<string, string[]> = {
  a: ['href', 'dataFootnoteRef', 'dataFootnoteBackref'],
  code: ['dataMeta'],
  details: ['open'],
  img: ['src', 'alt', 'width', 'height'],
  input: ['type', 'checked', 'disabled'],
  ol: ['start', 'reversed'],
  li: ['value'],
  td: ['colSpan', 'rowSpan', 'align'],
  th: ['colSpan', 'rowSpan', 'scope', 'align'],
  time: ['dateTime'],
}
const classes: Record<string, string[]> = {
  a: ['data-footnote-backref'],
  section: ['footnotes'],
  h2: ['footnotes-label'],
  li: ['task-list-item'],
  ol: ['contains-task-list'],
  ul: ['contains-task-list'],
  code: ['math-inline', 'math-display'],
}
const safe = (value: unknown, kind: 'link' | 'image' | 'frame') => {
  if (typeof value !== 'string' || !value.trim()) return false
  try {
    const u = new URL(value, 'https://preview.invalid/')
    return (
      (['http:', 'https:'].includes(u.protocol) &&
        !u.username &&
        !u.password) ||
      (kind === 'link' && u.protocol === 'mailto:') ||
      (kind === 'image' &&
        /^data:image\/(?:png|gif|jpeg|webp);base64,/i.test(value))
    )
  } catch {
    return false
  }
}

const previewProperties = (node: Element): Properties => {
  const { tagName, properties: p } = node
  const result: Properties = {}
  for (const key of [
    'id',
    'lang',
    'dir',
    'title',
    'ariaLabel',
    'ariaDescribedBy',
    'ariaLabelledBy',
    ...(attributes[tagName] ?? []),
  ]) {
    if (p[key] != null) result[key] = p[key]
  }
  if (Array.isArray(p.className)) {
    const keep = p.className.filter(
      c =>
        typeof c === 'string' &&
        (classes[tagName]?.includes(c) ||
          (tagName === 'code' && c.startsWith('language-'))),
    )
    if (keep.length) result.className = keep
  }
  if (tagName === 'input') result.disabled = true
  if (!safe(result.href, 'link')) delete result.href
  if (!safe(result.src, 'image')) delete result.src
  return result
}

// Run after parsing, before trusted plugins emit styles or opaque payloads.
export const guardRawHtml = (tree: Root, untrusted: boolean) => {
  let stylesIgnored = false
  const refs: Properties[] = []
  const walk = (parent: Root | Element) => {
    parent.children = (parent.children as RootContent[]).flatMap(
      (child): RootContent[] => {
        if (child.type !== 'element')
          return child.type === 'text' ? [child] : []
        const { tagName: tag, properties: p } = child
        if (
          tag === 'style' ||
          (tag === 'link' &&
            String(p.rel)
              .split(/[\s,]+/)
              .some(t => t.toLowerCase() === 'stylesheet'))
        ) {
          stylesIgnored = true
          return []
        }
        if (Object.prototype.hasOwnProperty.call(p, 'style')) {
          stylesIgnored = true
          delete p.style
        }
        if (untrusted && drop.has(tag)) return []
        if (tag === 'iframe') {
          if (!safe(p.src, 'frame')) return []
          delete p.srcDoc
          if (untrusted)
            return [
              {
                type: 'element',
                tagName: 'a',
                properties: { href: p.src },
                children: [
                  {
                    type: 'text',
                    value: String(p.title || 'Embedded content'),
                  },
                ],
              },
            ]
        }
        walk(child)
        if (child.content) walk(child.content)
        if (isComponent(tag) || (untrusted && !allowed.has(tag)))
          return child.children
        if (untrusted) {
          if (tag === 'input' && p.type !== 'checkbox') return []
          const props = previewProperties(child)
          if (props.id) {
            props.id = 'preview-' + String(props.id)
          }
          if (props.href || props.ariaDescribedBy || props.ariaLabelledBy)
            refs.push(props)
          child.properties = props
        }
        return [child]
      },
    ) as Element['children']
  }
  walk(tree)
  for (const p of refs) {
    if (
      typeof p.href === 'string' &&
      p.href.startsWith('#') &&
      p.href.length > 1
    )
      p.href = '#preview-' + p.href.slice(1)
    for (const key of ['ariaDescribedBy', 'ariaLabelledBy']) {
      const value = p[key]
      if (value)
        p[key] = (
          Array.isArray(value) ? value : String(value).split(/\s+/)
        ).map(id => 'preview-' + id)
    }
  }
  return stylesIgnored
}
