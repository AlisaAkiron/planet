import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { thumbhashToDataUrl } from '../../../packages/markdown/src/react/thumbhash.ts'

describe('thumbhashToDataUrl', () => {
  it('decodes a valid Bromide base64 ThumbHash into a PNG data URL', () => {
    const url = thumbhashToDataUrl('1QcSHQRnh493V4dIh4eXh1h4kJUI')
    assert.ok(url)
    assert.ok(url.startsWith('data:image/png;base64,'))

    const payload = url.slice('data:image/png;base64,'.length)
    const bytes = Buffer.from(payload, 'base64')
    assert.deepEqual(
      Array.from(bytes.subarray(0, 8)),
      [137, 80, 78, 71, 13, 10, 26, 10],
    )
  })

  it('returns null for empty, whitespace, or invalid ThumbHash strings', () => {
    assert.equal(thumbhashToDataUrl(undefined), null)
    assert.equal(thumbhashToDataUrl(null), null)
    assert.equal(thumbhashToDataUrl('   '), null)
    assert.equal(thumbhashToDataUrl('not!valid@base64'), null)
    assert.equal(thumbhashToDataUrl('AAAA'), null)
  })
})
