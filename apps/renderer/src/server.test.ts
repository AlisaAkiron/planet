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
      body: JSON.stringify({ markdown }),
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
    assert.match(data.feedHtml, /<pre class="shiki/)
    assert.match(
      data.feedHtml,
      /<pre><code class="language-mermaid">graph TD; A--&gt;B;<\/code><\/pre>/,
    )
    assert.match(data.feedHtml, /class="katex"/)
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
      body: JSON.stringify({ markdown: 'hi' }),
    })
    assert.equal(unauth.status, 401)

    const auth = await fetch(`${baseUrl}/render`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Render-Secret': 'top-secret',
      },
      body: JSON.stringify({ markdown: 'hi' }),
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

  it('marks hasExternalEmbeds and converts link-card to blockquote in feedHtml', () => {
    const { feedHtml, hasExternalEmbeds } = renderFeedHtml({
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
    })

    assert.equal(hasExternalEmbeds, true)
    assert.equal(
      feedHtml,
      '<blockquote><p><a href="https://github.com/AlisaAkiron/Atmos"><strong>AlisaAkiron/Atmos</strong></a><br>Headless personal website backend</p></blockquote>',
    )
  })
})
