import { isComponent } from '@planet/markdown'
import { toHtml } from 'hast-util-to-html'
import type {
  CardPayload,
  ComponentName,
  MediaRenderInfo,
} from '@planet/markdown'
import type {
  Element,
  ElementContent,
  Properties,
  Root,
  RootContent,
  Text,
} from 'hast'

const text = (value: string): Text => ({ type: 'text', value })
const el = (
  tagName: string,
  children: ElementContent[] = [],
  properties: Properties = {},
): Element => ({ type: 'element', tagName, properties, children })
const block = (source: string) => el('pre', [el('code', [text(source)])])
const words = (s: string) => new Set(s.split(' '))
const semantic = words(
  'a abbr b bdi bdo blockquote br caption cite code col colgroup dd del dfn div dl dt em figure figcaption h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p pre q rp rt ruby s samp section small span strong sub sup table tbody td tfoot th thead time tr u ul var wbr',
)
const discard = words(
  'script style link base meta head template form textarea button select object embed svg math canvas noscript',
)
const perTag: Record<string, string[]> = {
  ol: ['start', 'reversed', 'type'],
  li: ['value'],
  td: ['colSpan', 'rowSpan', 'headers'],
  th: ['colSpan', 'rowSpan', 'scope', 'headers'],
  time: ['dateTime'],
  col: ['span'],
  colgroup: ['span'],
}
const pick = (p: Properties, keys: string[]) =>
  Object.fromEntries(keys.filter(k => p[k] != null).map(k => [k, p[k]]))

// Only read plugin source during the originating render. Neither the weak
// map nor duplicate source strings travel in the interactive JSON.
export const renderFeedHtml = (
  tree: Root,
  documentUrl: string,
  sources: WeakMap<Element, string>,
): string => {
  const absolute = (value: unknown, mail = false) => {
    if (typeof value !== 'string' || !value.trim()) return
    try {
      const u = new URL(value, documentUrl)
      if (
        !u.username &&
        !u.password &&
        (['http:', 'https:'].includes(u.protocol) ||
          (mail && u.protocol === 'mailto:'))
      )
        return u.href
    } catch {
      return
    }
  }
  const link = (url: unknown, label: string) => {
    const href = absolute(url)
    return href ? el('a', [text(label)], { href }) : text(label)
  }
  const image = (p: Properties) => {
    const src = absolute(p.src)
    return src
      ? el('img', [], {
          src,
          alt: String(p.alt ?? ''),
          ...pick(p, ['title', 'width', 'height', 'id']),
        })
      : text(String(p.alt ?? ''))
  }
  const components: Record<ComponentName, (n: Element) => ElementContent[]> = {
    'code-block': n => [
      ...(n.properties.title
        ? [el('p', [el('strong', [text(String(n.properties.title))])])]
        : []),
      block(sources.get(n) ?? ''),
    ],
    'katex-math': n => {
      const source = sources.get(n) ?? ''
      return [
        n.properties.mode === 'display'
          ? block('$$\n' + source.trimEnd() + '\n$$')
          : el('code', [text('$' + source + '$')]),
      ]
    },
    'mermaid-block': n => [
      el('p', [link(documentUrl, 'Mermaid diagram in article')]),
      block(String(n.properties.code)),
    ],
    'zoom-image': n => [image(n.properties)],
    'photo-frame': ({ properties: p }) => {
      const img = image(p)
      if (p.inline) return [img]
      const info = JSON.parse(String(p.photo)) as MediaRenderInfo
      const caption = [
        ...new Set([p.title, info.photo?.caption].filter(Boolean)),
      ].join(' — ')
      return [
        el('figure', [
          img,
          ...(caption ? [el('figcaption', [text(caption)])] : []),
        ]),
      ]
    },
    'media-embed': ({ properties: p }) => [
      el('p', [
        link(
          p.src,
          String(
            p.title || (p.kind === 'audio' ? 'Listen to audio' : 'Watch video'),
          ),
        ),
      ]),
    ],
    'link-card': ({ properties: p }) => {
      const { url, meta } = JSON.parse(String(p.card)) as CardPayload
      const href = absolute(url)
      const title = el('strong', [text(String(meta?.title || url))])
      return [
        el('blockquote', [
          el('p', [
            href ? el('a', [title], { href }) : title,
            ...(meta?.description
              ? [el('br'), text(String(meta.description))]
              : []),
          ]),
        ]),
      ]
    },
  }
  const convert = (n: RootContent): ElementContent[] => {
    if (n.type === 'text') return [text(n.value)]
    if (n.type !== 'element') return []
    const { tagName: tag, properties: p } = n
    if (isComponent(tag)) return components[tag](n)
    if (discard.has(tag)) return []
    if (
      tag === 'a' &&
      Array.isArray(p.className) &&
      p.className.includes('heading-anchor')
    )
      return []
    if (tag === 'input')
      return p.type === 'checkbox' ? [text(p.checked ? '[x]' : '[ ]')] : []
    if (tag === 'img') return [image(p)]
    if (['audio', 'video', 'iframe'].includes(tag)) {
      const source = n.children.find(
        (c): c is Element => c.type === 'element' && c.tagName === 'source',
      )
      return [
        link(
          p.src ?? source?.properties.src,
          String(
            p.title || (tag === 'iframe' ? 'Embedded content' : 'Open ' + tag),
          ),
        ),
      ]
    }
    const children = n.children.flatMap(convert)
    if (!semantic.has(tag) && tag !== 'details' && tag !== 'summary')
      return children
    const props = pick(p, [
      'id',
      'title',
      'lang',
      'dir',
      'ariaLabel',
      'ariaDescribedBy',
      'ariaLabelledBy',
      ...(perTag[tag] ?? []),
    ])
    if (tag === 'details') return [el('div', children, props)]
    if (tag === 'summary') return [el('p', [el('strong', children)], props)]
    if (tag === 'a') props.href = absolute(p.href, true)
    return [el(tag, children, props)]
  }
  return toHtml(
    { type: 'root', children: tree.children.flatMap(convert) },
    { characterReferences: { useNamedReferences: true } },
  )
}
