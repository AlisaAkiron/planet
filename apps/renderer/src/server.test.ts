import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { RENDER_VERSION, createMemoryCache } from '@planet/markdown'
import { renderFeedHtml } from './feed-html.ts'
import { createRendererServer } from './server.ts'
import type { Server } from 'node:http'

const startServer = async (
  options: Parameters<typeof createRendererServer>[0] = {},
) => {
  const server = createRendererServer({
    cache: createMemoryCache(),
    ...options,
  })
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  assert(address && typeof address === 'object')
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
  }
}

describe('@planet/renderer server', () => {
  const servers: Server[] = []

  afterEach(async () => {
    await Promise.all(
      servers
        .splice(0)
        .map(s => new Promise<void>(resolve => s.close(() => resolve()))),
    )
  })

  it('serves health endpoint with render version', async () => {
    const { server, baseUrl } = await startServer()
    servers.push(server)

    const res = await fetch(`${baseUrl}/health`)
    assert.equal(res.status, 200)
    const body = (await res.json()) as {
      status: string
      renderVersion: number
    }
    assert.equal(body.status, 'ok')
    assert.equal(body.renderVersion, RENDER_VERSION)
  })

  it('renders markdown into hast, toc, and rss-safe feedHtml', async () => {
    const { server, baseUrl } = await startServer()
    servers.push(server)

    const markdown = [
      '# Hello World',
      '',
      'Inline $a^2 + b^2 = c^2$ math and `code`.',
      '',
      '```ts',
      'const x: number = 42',
      '```',
      '',
      '```mermaid',
      'graph TD; A-->B;',
      '```',
      '',
      '![alt](https://cdn.example.com/pic.webp)',
    ].join('\n')

    const res = await fetch(`${baseUrl}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'article',
        documentUrl: 'https://example.org/post/demo',
        markdown,
      }),
    })

    assert.equal(res.status, 200)
    const data = (await res.json()) as {
      renderVersion: number
      hast: string
      toc: Array<{ id: string; depth: number; text: string }>
      feedHtml: string
      degraded: boolean
      hasExternalEmbeds: boolean
    }

    assert.equal(data.renderVersion, RENDER_VERSION)
    assert.equal(data.degraded, false)
    assert.equal(data.hasExternalEmbeds, false)
    assert.equal(data.toc.length, 1)
    assert.equal(data.toc[0]?.text, 'Hello World')

    // HAST keeps custom elements for Planet's React components
    assert.match(data.hast, /code-block/)
    assert.match(data.hast, /mermaid-block/)
    assert.match(data.hast, /katex-math/)
    assert.match(data.hast, /zoom-image/)

    // feedHtml downgrades custom elements cleanly and drops heading-anchor links
    assert.ok(!data.feedHtml.includes('heading-anchor'))
    assert.match(data.feedHtml, /<pre><code>const x: number = 42/)
    assert.match(data.hast, /shiki/)
    assert.doesNotMatch(data.feedHtml, /shiki|katex/)
    assert.match(data.feedHtml, /<pre><code>graph TD; A-->B;<\/code><\/pre>/)
    assert.ok(data.feedHtml.includes('$a^2 + b^2 = c^2$'))
    assert.match(
      data.feedHtml,
      /<img src="https:\/\/cdn\.example\.com\/pic\.webp" alt="alt">/,
    )
  })

  it('enforces X-Render-Secret when configured', async () => {
    const { server, baseUrl } = await startServer({ secret: 'top-secret' })
    servers.push(server)

    const unauth = await fetch(`${baseUrl}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'article',
        documentUrl: 'https://example.org/post/demo',
        markdown: 'hi',
      }),
    })
    assert.equal(unauth.status, 401)

    const auth = await fetch(`${baseUrl}/render`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Render-Secret': 'top-secret',
      },
      body: JSON.stringify({
        target: 'article',
        documentUrl: 'https://example.org/post/demo',
        markdown: 'hi',
      }),
    })
    assert.equal(auth.status, 200)
  })

  it('rejects invalid JSON with 400', async () => {
    const { server, baseUrl } = await startServer()
    servers.push(server)

    const res = await fetch(`${baseUrl}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid',
    })
    assert.equal(res.status, 400)
  })

  it('converts link-card to blockquote in feedHtml', () => {
    const feedHtml = renderFeedHtml(
      {
        type: 'root',
        children: [
          {
            type: 'element',
            tagName: 'link-card',
            properties: {
              card: JSON.stringify({
                provider: 'github',
                url: 'https://github.com/AlisaAkiron/Atmos',
                kind: 'repo',
                info: {},
                meta: {
                  title: 'AlisaAkiron/Atmos',
                  description: 'Headless personal website backend',
                },
              }),
            },
            children: [],
          },
        ],
      },
      'https://example.org/post/demo',
      new WeakMap(),
    )
    assert.equal(
      feedHtml,
      '<blockquote><p><a href="https://github.com/AlisaAkiron/Atmos"><strong>AlisaAkiron/Atmos</strong></a><br>Headless personal website backend</p></blockquote>',
    )
  })

  it('enriches image nodes as zoom-image and photo nodes as photo-frame via mediaMap', async () => {
    const { server, baseUrl } = await startServer()
    servers.push(server)

    const imgUrl = 'https://media.example.com/images/2026/12/shot.webp'
    const photoUrl = 'https://media.example.com/photos/2026/12/p1/display.jpg'

    const markdown = [
      `![diagram](${imgUrl})`,
      '',
      `![sunset](${photoUrl} "Tokyo Sunset")`,
      '',
      `![untitled](${photoUrl})`,
    ].join('\n')

    const mediaMap = {
      [imgUrl]: {
        mediaId: '019b0000-0000-7000-0000-000000000001',
        kind: 'image',
        url: imgUrl,
        contentType: 'image/webp',
        width: 1200,
        height: 800,
        thumbhash: 'img-thumbhash',
      },
      [photoUrl]: {
        mediaId: '019b0000-0000-7000-0000-000000000002',
        kind: 'photo',
        url: 'https://media.example.com/photos/2026/12/p1/orig.jpg',
        contentType: 'image/jpeg',
        width: 4000,
        height: 3000,
        thumbhash: 'photo-thumbhash',
        variants: {
          thumb: {
            url: 'https://media.example.com/photos/2026/12/p1/thumb.webp',
            contentType: 'image/webp',
            format: 'webp',
            width: 600,
            height: 450,
            sizeBytes: 12345,
            isHdr: false,
          },
          display: {
            url: photoUrl,
            contentType: 'image/jpeg',
            format: 'ultrahdr_jpeg',
            width: 2400,
            height: 1800,
            sizeBytes: 234567,
            isHdr: true,
          },
        },
        photo: {
          hdrType: 'ultrahdr_iso21496',
          gpsStripped: true,
          cameraMake: 'SONY',
          cameraModel: 'ILCE-7M4',
          title: 'Tokyo Sunset',
        },
      },
    }

    const res = await fetch(`${baseUrl}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'article',
        documentUrl: 'https://example.org/post/demo',
        markdown,
        mediaMap,
      }),
    })

    assert.equal(res.status, 200)
    const data = (await res.json()) as {
      renderVersion: number
      hast: string
      feedHtml: string
    }

    assert.equal(data.renderVersion, 5)
    assert.match(data.hast, /"tagName":"zoom-image"/)
    assert.match(data.hast, /"thumbhash":"img-thumbhash"/)
    assert.match(data.hast, /"tagName":"photo-frame"/)
    assert.match(data.hast, /"thumbhash":"photo-thumbhash"/)
    assert.match(data.hast, /ILCE-7M4/)

    const tree = JSON.parse(data.hast) as {
      children: Array<{ type: string; tagName?: string }>
    }
    const blockTags = tree.children
      .filter(n => n.type === 'element')
      .map(n => n.tagName)
    assert.deepEqual(blockTags, ['p', 'photo-frame', 'photo-frame'])

    assert.ok(!data.feedHtml.includes('thumbhash'))
    assert.ok(!data.feedHtml.includes('ILCE-7M4'))
    assert.match(
      data.feedHtml,
      /<img src="https:\/\/media\.example\.com\/images\/2026\/12\/shot\.webp" alt="diagram" width="1200" height="800">/,
    )
    assert.match(
      data.feedHtml,
      /<figure><img src="https:\/\/media\.example\.com\/photos\/2026\/12\/p1\/display\.jpg" alt="sunset" title="Tokyo Sunset" width="2400" height="1800"><figcaption>Tokyo Sunset<\/figcaption><\/figure>/,
    )
    assert.match(
      data.feedHtml,
      /<figure><img src="https:\/\/media\.example\.com\/photos\/2026\/12\/p1\/display\.jpg" alt="untitled" title="Tokyo Sunset" width="2400" height="1800"><figcaption>Tokyo Sunset<\/figcaption><\/figure>/,
    )
  })

  it('requires v5 targets, valid document URLs and well-formed media', async () => {
    const { server, baseUrl } = await startServer()
    servers.push(server)
    const post = (input: Record<string, unknown>) =>
      fetch(baseUrl + '/render', {
        method: 'POST',
        body: JSON.stringify({ markdown: 'hello', ...input }),
      })
    for (const payload of [
      {},
      { target: 'unknown' },
      { target: 'page', mediaMap: { a: null } },
      {
        target: 'page',
        mediaMap: {
          a: { kind: 'photo', url: 'https://foo.test', photo: { caption: 42 } },
        },
      },
      ...[
        undefined,
        '/relative',
        'https:example.org',
        'https://user:pw@site.org',
        'ftp://example.org',
      ].map(documentUrl => ({ target: 'article', documentUrl })),
    ]) {
      assert.equal((await post(payload)).status, 400)
    }
    const page = await post({
      target: 'page',
      markdown: 'https://github.com/org/name/tree/main/docs',
    })
    const result = (await page.json()) as Record<string, unknown>
    assert.equal(result.feedHtml, null)
    assert.equal(result.hasExternalEmbeds, true)
    assert.equal(result.degraded, false)
    assert.equal(result.renderVersion, 5)
  })
  it('rejects a serialized request over the configured byte limit', async () => {
    const { server, baseUrl } = await startServer({ maxBodyBytes: 42 })
    servers.push(server)
    const res = await fetch(baseUrl + '/render', {
      method: 'POST',
      body: JSON.stringify({ target: 'page', markdown: '字'.repeat(8) }),
    })
    assert.equal(res.status, 413)
  })
  it('rejects non-object mediaMap with 400', async () => {
    const { server, baseUrl } = await startServer()
    servers.push(server)

    const res = await fetch(`${baseUrl}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target: 'article',
        documentUrl: 'https://example.org/post/demo',
        markdown: 'hi',
        mediaMap: ['bad'],
      }),
    })
    assert.equal(res.status, 400)
  })
})
