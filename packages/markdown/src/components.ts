// The only custom elements that plugins can create. Both presentations
// must implement each key. No client or server runtime dependencies.
type ImageProps = {
  src?: string
  alt?: string
  title?: string
  width?: number | string
  height?: number | string
  thumbhash?: string
}
export interface ComponentProps {
  'code-block': { lang: string; lines: number; title?: string; html: string }
  'katex-math': { mode: 'inline' | 'display'; html: string }
  'link-card': { card: string }
  'media-embed': { kind: 'video' | 'audio'; src: string; title?: string }
  'mermaid-block': { code: string }
  'photo-frame': ImageProps & { photo: string; inline?: boolean }
  'zoom-image': ImageProps
}
export type ComponentName = keyof ComponentProps
const components = {
  'code-block': true,
  'katex-math': true,
  'link-card': true,
  'media-embed': true,
  'mermaid-block': true,
  'photo-frame': true,
  'zoom-image': true,
} satisfies Record<ComponentName, true>
export const componentNames = Object.keys(components) as ComponentName[]
export const isComponent = (tag: string): tag is ComponentName =>
  Object.prototype.hasOwnProperty.call(components, tag)
