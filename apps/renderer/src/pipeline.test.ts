import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  FetchPool,
  componentNames,
  processMarkdown,
  createMemoryCache,
} from '@planet/markdown'
import { renderCacheKey } from '../../web/src/lib/markdown/render-key.ts'
import { checkDocument } from '../../preview/src/render-options.ts'
import { renderFeedHtml } from './feed-html.ts'
import type { Element, Root } from 'hast'
import type { MediaRenderMap } from '@planet/markdown'

const documentUrl = 'https://example.org/articles/post'
const nodes = (root: Root | Element): Element[] =>
  root.children.flatMap(n => (n.type === 'element' ? [n, ...nodes(n)] : []))
const offline = async () => new Response(null, { status: 404 })

test('offline fixture retains headings and rich content', async () => {
  const markdown = await readFile(
    new URL('../../web/public/test-fixtures/markdown-full.md', import.meta.url),
    'utf8',
  )
  const result = await processMarkdown(markdown, { fetch: offline })
  assert.equal(result.toc.length, 49)
  assert.equal(result.stylesIgnored, false)
  assert.equal(result.degraded, false)
  const elements = nodes(result.tree)
  for (const { id } of result.toc)
    assert.equal(elements.filter(n => n.properties.id === id).length, 1)
})

test('only plugins create internal nodes, CSS examples survive both policies', async () => {
  const raw = componentNames
    .map(tag => '<' + tag + ' html="bad">keep</' + tag + '>')
    .join('\n\n')
  for (const untrustedHtml of [true, false]) {
    const md = [
      raw,
      '<STYLE>ignored-rule</STYLE>',
      '<link rel="Alternate StyleSheet" href="/css">',
      '<span style="color:red">text</span>',
      '`<style>`',
      '```css title="test.css"\n<style>example</style>\n```',
      '$a$',
    ].join('\n\n')
    const sources = new WeakMap<Element, string>()
    const result = await processMarkdown(md, { untrustedHtml, sources })
    const json = JSON.stringify(result.tree)
    assert.equal(result.stylesIgnored, true)
    assert.doesNotMatch(json, /ignored-rule|"style":|stylesheet|"html":"bad"/i)
    assert.equal(json.match(/keep/g)?.length, componentNames.length)
    assert.match(json, /shiki/)
    assert.match(json, /katex/)
    const html = renderFeedHtml(result.tree, documentUrl, sources)
    assert.match(html, /test.css/)
    assert.match(html, /&lt;style>example/)
    assert.equal(JSON.stringify(result.tree), json)
  }
})
test('preview scopes anchors, limits attributes and checks URLs without raw HTML', async () => {
  const md =
    '<div id="target" class="fixed" data-control="1"><a href="#target">go</a><iframe src="https://example.org" title="Video"></iframe></div>'
  const rich = await processMarkdown(md)
  assert.match(JSON.stringify(rich.tree), /iframe/)
  const preview = await processMarkdown(md, { untrustedHtml: true })
  const json = JSON.stringify(preview.tree)
  assert.match(json, /#preview-target/)
  assert.doesNotMatch(json, /fixed|dataControl|iframe/)
  assert.match(json, /Video/)
  const links = await processMarkdown(
    '[bad](javascript:test) ![x](data:text/html,abc)',
    { untrustedHtml: true },
  )
  assert.doesNotMatch(JSON.stringify(links.tree), /javascript:|data:text/)
})
test('static body preserves semantic content, source, reading order and absolute links', async () => {
  const sources = new WeakMap<Element, string>()
  const md = [
    '# 🥳',
    '# !!!',
    '# $x+y$',
    '# Footnote label',
    '<div id="section"></div>',
    '中文 <ruby>漢<rt>かん</rt></ruby>[^1]',
    '- [x] done\n- [ ] pending',
    '|a|b|\n|-|-|\n|1|2|',
    '<details><summary>More</summary><kbd>A</kbd></details>',
    '<unknown><mark>kept</mark></unknown><form>removed</form>',
    '<iframe src="/video" title="Movie"></iframe>',
    '[ref](#section) ![pic](../image.png)',
    '![listen](song.mp3?x=1)',
    '$$\nx^2\n$$',
    '[^1]: footnote',
  ].join('\n\n')
  const result = await processMarkdown(md, { sources })
  assert.equal(result.toc[2].text, 'x+y')
  const ids = nodes(result.tree)
    .map(n => n.properties.id)
    .filter(Boolean)
  assert.equal(ids.length, new Set(ids).size)
  for (const { id } of result.toc)
    assert.ok(id && id !== 'section' && id !== 'footnote-label')
  const html = renderFeedHtml(result.tree, documentUrl, sources)
  for (const feature of [
    '漢',
    '<rt>',
    '<kbd>A',
    '<mark>kept',
    '[x]',
    '[ ]',
    '<th>',
    '<td>',
    '<strong>More',
    'Movie',
    'https://example.org/video',
    'https://example.org/image.png',
    'https://example.org/articles/song.mp3?x=1',
    documentUrl + '#section',
    documentUrl + '#user-content-fn-1',
    'aria-describedby="footnote-label"',
    'x^2',
  ])
    assert.ok(html.includes(feature), feature)
  assert.doesNotMatch(
    html,
    /removed|<input|<iframe|<details|<form|class=|style=|<script|<katex|heading-anchor/,
  )
})
test('photo promotion preserves complex figures, links, queries and media URL path semantics', async () => {
  const src = 'https://cdn.example/p.jpg'
  const mediaMap: MediaRenderMap = {
    [src]: {
      mediaId: 'p',
      url: src,
      kind: 'photo',
      contentType: 'image/jpeg',
      width: 400,
      height: 300,
      photo: { hdrType: 'sdr', gpsStripped: true, caption: 'Sunset' },
    },
  }
  const md = [
    '<figure id="group"><img src="' +
      src +
      '"><a href="/hi"><img src="/second"></a><figcaption><em>Both</em></figcaption></figure>',
    '![p](' + src + '?v=2)',
    '![p](' + src + '?width=10)',
    '![p](' + src + '?sig=abc)',
    '![q](/path?name=x.mp4)',
  ].join('\n\n')
  const result = await processMarkdown(md, { mediaMap })
  const html = renderFeedHtml(result.tree, documentUrl, new WeakMap())
  assert.ok(html.indexOf(src) < html.indexOf('/second'))
  assert.match(html, /<figcaption><em>Both/)
  assert.match(html, /id="group"/)
  assert.match(html, /Sunset/)
  assert.equal(
    nodes(result.tree).filter(n => n.tagName === 'photo-frame').length,
    2,
  )
  assert.ok(
    html.includes('?v=2') &&
      html.includes('?sig=abc') &&
      html.includes('?width=10'),
  )
  assert.doesNotMatch(html, /Watch video/)
})
test('metadata dedup, network concurrency and request budgets apply across provider calls', async () => {
  let calls = 0,
    active = 0,
    peak = 0
  const fetch = async () => {
    calls++
    peak = Math.max(peak, ++active)
    await new Promise(r => setTimeout(r, 5))
    active--
    return offline()
  }
  const markdown = Array.from(
    { length: 20 },
    (_, i) => 'https://github.com/org/repo' + i,
  ).join('\n\n')
  const result = await processMarkdown(markdown, {
    fetch,
    untrustedHtml: true,
    cardFailures: true,
  })
  assert.equal(peak, 6)
  assert.equal(calls, 48)
  assert.equal(result.degraded, false)
  assert.match(JSON.stringify(result.tree), /limit/)
  const shared = new FetchPool(3)
  peak = calls = 0
  const url = 'https://github.com/a/b'
  await Promise.all(
    [url, url + '2'].map(link =>
      processMarkdown(link + '\n\n' + link, { fetch, hostPool: shared }),
    ),
  )
  assert.equal(peak, 3)
  assert.equal(calls, 6)
})
test('oversize streams are cancelled and malformed JSON is only negatively cached', async () => {
  const url = 'https://github.com/org/project/issues/1'
  let cancelled = false
  const large = await processMarkdown(url, {
    fetch: async () =>
      new Response(
        new ReadableStream({
          pull(c) {
            c.enqueue(new Uint8Array(65536))
          },
          cancel() {
            cancelled = true
          },
        }),
      ),
    cardFailures: true,
  })
  assert.equal(cancelled, true)
  assert.equal(large.degraded, false)
  assert.match(JSON.stringify(large.tree), /limit/)
  let calls = 0
  const opts = {
    cache: createMemoryCache(),
    failureTtl: 0.05,
    fetch: async () =>
      new Response(++calls === 1 ? 'broken' : '{"title":"fixed"}'),
  }
  assert.equal((await processMarkdown(url, opts)).degraded, true)
  assert.equal((await processMarkdown(url, opts)).degraded, true)
  assert.equal(calls, 1)
  await new Promise(r => setTimeout(r, 70))
  assert.equal((await processMarkdown(url, opts)).degraded, false)
  assert.equal(calls, 2)
})
test('one cancelled document does not abort a shared request', async () => {
  let calls = 0
  const controller = new AbortController()
  const options = {
    cache: createMemoryCache(),
    fetch: async (_url: unknown, init?: RequestInit) => {
      calls++
      controller.abort()
      await new Promise(r => setTimeout(r, 5))
      assert.equal(init?.signal?.aborted, false)
      return new Response('{"title":"shared"}')
    },
  }
  const url = 'https://github.com/org/project/issues/1'
  const [, result] = await Promise.all([
    processMarkdown(url, { ...options, signal: controller.signal }),
    processMarkdown(url, options),
  ])
  assert.equal(calls, 1)
  assert.match(JSON.stringify(result.tree), /shared/)
})
test('web render key is stable and includes nested media fields', async () => {
  const media = {
    mediaId: 'p',
    url: 'https://example.com/a',
    kind: 'photo' as const,
    contentType: 'image/jpeg',
  }
  const photo = { gpsStripped: true, hdrType: 'sdr', title: 'A' }
  const key = await renderCacheKey('text', { a: { ...media, photo } })
  assert.equal(key, await renderCacheKey('text', { a: { photo, ...media } }))
  assert.notEqual(
    key,
    await renderCacheKey('text', {
      a: { ...media, photo: { ...photo, title: 'B' } },
    }),
  )
  assert.notEqual(key, await renderCacheKey('text'))
})
test('preview document limit counts UTF-8 bytes', () => {
  checkDocument('a'.repeat(1024 * 1024))
  assert.throws(() => checkDocument('中'.repeat(350000)), /1 MiB/)
})

test('preview limits keep long code readable and leave excess cards as links', async () => {
  const content = 'a'.repeat(4097) + '<tag>'
  const md = [
    '```js\n' + content + '\n```',
    ...Array.from(
      { length: 65 },
      (_, i) => 'https://github.com/a/b/tree/main/dir' + i,
    ),
  ].join('\n\n')
  let calls = 0
  const result = await processMarkdown(md, {
    untrustedHtml: true,
    fetch: async () => {
      calls++
      return offline()
    },
  })
  assert.equal(calls, 0)
  assert.equal(result.limited, true)
  assert.equal(
    nodes(result.tree).filter(n => n.tagName === 'link-card').length,
    64,
  )
  assert.ok(
    nodes(result.tree).some(
      n => n.properties.href === 'https://github.com/a/b/tree/main/dir64',
    ),
  )
  assert.match(JSON.stringify(result.tree), /&lt;tag/)
  await assert.rejects(
    processMarkdown(md, { untrustedHtml: true, deadline: 0 }),
    /time limit/,
  )
})
test('preview cancels queued work when a newer document arrives', async () => {
  const controller = new AbortController()
  let started = 0
  const md = Array.from(
    { length: 14 },
    (_, i) => 'https://github.com/org/repo/issues/' + (i + 1),
  ).join('\n\n')
  const result = await processMarkdown(md, {
    untrustedHtml: true,
    signal: controller.signal,
    fetch: async () => {
      if (++started === 6) controller.abort()
      await new Promise(resolve => setTimeout(resolve, 5))
      return offline()
    },
  })
  assert.equal(started, 6)
  assert.equal(result.limited, true)
})
test('partial metadata failure keeps a usable card and marks a transient result', async () => {
  const result = await processMarkdown('https://github.com/org/project', {
    cardFailures: true,
    fetch: async url => {
      if (String(url).endsWith('/languages'))
        return new Response(null, { status: 429 })
      return Response.json({
        description: 'Useful description',
        full_name: 'org/project',
        owner: { avatar_url: 'https://example.org/avatar.png' },
        stargazers_count: 1,
        forks_count: 1,
        open_issues_count: 2,
        total_count: 1,
      })
    },
  })
  assert.equal(result.degraded, true)
  assert.match(JSON.stringify(result.tree), /rate-limited/)
  assert.ok(
    renderFeedHtml(result.tree, documentUrl, new WeakMap()).includes(
      'Useful description',
    ),
  )
})
