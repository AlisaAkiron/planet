/**
 * Pure-TS ThumbHash decoder (adapted from Evan Wallace's reference implementation,
 * MIT) converting base64 ThumbHashes into tiny uncompressed PNG data URLs with
 * zero runtime dependencies or <canvas> requirement (works identically in SSR and
 * the browser).
 */

const MAX_CACHE_ENTRIES = 256
const dataUrlCache = new Map<string, string | null>()

const thumbHashToRGBA = (
  hash: Uint8Array,
): { w: number; h: number; rgba: Uint8Array } | null => {
  if (hash.length < 5) return null

  const { PI, cos, max, round } = Math
  const header24 = hash[0] | (hash[1] << 8) | (hash[2] << 16)
  const header16 = hash[3] | (hash[4] << 8)
  const lDc = (header24 & 63) / 63
  const pDc = ((header24 >> 6) & 63) / 31.5 - 1
  const qDc = ((header24 >> 12) & 63) / 31.5 - 1
  const lScale = ((header24 >> 18) & 31) / 31
  const hasAlpha = header24 >> 23 !== 0
  const pScale = ((header16 >> 3) & 63) / 63
  const qScale = ((header16 >> 9) & 63) / 63
  const isLandscape = header16 >> 15 !== 0
  const lx = max(3, isLandscape ? (hasAlpha ? 5 : 7) : header16 & 7)
  const ly = max(3, isLandscape ? header16 & 7 : hasAlpha ? 5 : 7)

  if (hasAlpha && hash.length < 6) return null

  const aDc = hasAlpha ? (hash[5] & 15) / 15 : 1
  const aScale = hasAlpha ? (hash[5] >> 4) / 15 : 0

  const acStart = hasAlpha ? 6 : 5
  let acIndex = 0

  const decodeChannel = (nx: number, ny: number, scale: number): number[] => {
    const ac: number[] = []
    for (let cy = 0; cy < ny; cy++) {
      for (let cx = cy ? 0 : 1; cx * ny < nx * (ny - cy); cx++) {
        const byteOffset = acStart + (acIndex >> 1)
        const nibble =
          byteOffset < hash.length
            ? (hash[byteOffset] >> ((acIndex & 1) << 2)) & 15
            : 7.5
        ac.push((nibble / 7.5 - 1) * scale)
        acIndex++
      }
    }
    return ac
  }

  const lAc = decodeChannel(lx, ly, lScale)
  const pAc = decodeChannel(3, 3, pScale * 1.25)
  const qAc = decodeChannel(3, 3, qScale * 1.25)
  const aAc = hasAlpha ? decodeChannel(5, 5, aScale) : []

  const ratio = lx / ly
  const w = max(1, round(ratio > 1 ? 32 : 32 * ratio))
  const h = max(1, round(ratio > 1 ? 32 / ratio : 32))
  const rgba = new Uint8Array(w * h * 4)
  const fx: number[] = []
  const fy: number[] = []

  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      let l = lDc
      let p = pDc
      let q = qDc
      let a = aDc

      for (let cx = 0, n = max(lx, hasAlpha ? 5 : 3); cx < n; cx++) {
        fx[cx] = cos((PI / w) * (x + 0.5) * cx)
      }
      for (let cy = 0, n = max(ly, hasAlpha ? 5 : 3); cy < n; cy++) {
        fy[cy] = cos((PI / h) * (y + 0.5) * cy)
      }

      for (let cy = 0, j = 0; cy < ly; cy++) {
        const fy2 = fy[cy] * 2
        for (let cx = cy ? 0 : 1; cx * ly < lx * (ly - cy); cx++, j++) {
          l += lAc[j] * fx[cx] * fy2
        }
      }

      for (let cy = 0, j = 0; cy < 3; cy++) {
        const fy2 = fy[cy] * 2
        for (let cx = cy ? 0 : 1; cx < 3 - cy; cx++, j++) {
          const f = fx[cx] * fy2
          p += pAc[j] * f
          q += qAc[j] * f
        }
      }

      if (hasAlpha) {
        for (let cy = 0, j = 0; cy < 5; cy++) {
          const fy2 = fy[cy] * 2
          for (let cx = cy ? 0 : 1; cx < 5 - cy; cx++, j++) {
            a += aAc[j] * fx[cx] * fy2
          }
        }
      }

      const b = l - (2 / 3) * p
      const r = (3 * l - b + q) / 2
      const g = r - q
      rgba[i] = max(0, 255 * Math.min(1, r))
      rgba[i + 1] = max(0, 255 * Math.min(1, g))
      rgba[i + 2] = max(0, 255 * Math.min(1, b))
      rgba[i + 3] = max(0, 255 * Math.min(1, a))
    }
  }

  return { w, h, rgba }
}

const rgbaToDataURL = (w: number, h: number, rgba: Uint8Array): string => {
  const row = w * 4 + 1
  const idat = 6 + h * (5 + row)
  const bytes = [
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    0,
    0,
    0,
    13,
    73,
    72,
    68,
    82,
    0,
    0,
    (w >> 8) & 255,
    w & 255,
    0,
    0,
    (h >> 8) & 255,
    h & 255,
    8,
    6,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    (idat >>> 24) & 255,
    (idat >>> 16) & 255,
    (idat >>> 8) & 255,
    idat & 255,
    73,
    68,
    65,
    84,
    120,
    1,
  ]

  const table = [
    0, 498536548, 997073096, 651767980, 1994146192, 1802195444, 1303535960,
    1342533948, -306674912, -267414716, -690576408, -882789492, -1687895376,
    -2032938284, -1609899400, -1111625188,
  ]

  let a = 1
  let b = 0
  let i = 0
  for (let y = 0; y < h; y++) {
    bytes.push(
      y === h - 1 ? 1 : 0,
      row & 255,
      (row >> 8) & 255,
      ~row & 255,
      (~row >> 8) & 255,
      0,
    )
    b = (b + a) % 65521
    for (let x = 0; x < row - 1; x++) {
      const u = rgba[i++] & 255
      bytes.push(u)
      a = (a + u) % 65521
      b = (b + a) % 65521
    }
  }

  bytes.push(
    b >> 8,
    b & 255,
    a >> 8,
    a & 255,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    73,
    69,
    78,
    68,
    174,
    66,
    96,
    130,
  )

  for (const [start, initialEnd] of [
    [12, 29],
    [37, 41 + idat],
  ]) {
    let end = initialEnd
    let c = ~0
    for (let j = start; j < end; j++) {
      c ^= bytes[j]
      c = (c >>> 4) ^ table[c & 15]
      c = (c >>> 4) ^ table[c & 15]
    }
    c = ~c
    bytes[end++] = (c >>> 24) & 255
    bytes[end++] = (c >>> 16) & 255
    bytes[end++] = (c >>> 8) & 255
    bytes[end++] = c & 255
  }

  let binary = ''
  for (let j = 0; j < bytes.length; j++) {
    binary += String.fromCharCode(bytes[j])
  }
  return `data:image/png;base64,${btoa(binary)}`
}

const decodeBase64 = (raw: string): Uint8Array | null => {
  try {
    const cleaned = raw.trim()
    if (!cleaned) return null
    const binary = atob(cleaned)
    const out = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i)
    }
    return out
  } catch {
    return null
  }
}

/**
 * Decodes a base64 ThumbHash into an inline PNG data URL, returning null for
 * absent or invalid hashes. Results are memoized up to MAX_CACHE_ENTRIES.
 */
export const thumbhashToDataUrl = (base64?: string | null): string | null => {
  if (!base64) return null
  const key = base64.trim()
  if (!key) return null

  if (dataUrlCache.has(key)) {
    return dataUrlCache.get(key) ?? null
  }

  let result: string | null = null
  const bytes = decodeBase64(key)
  if (bytes) {
    const decoded = thumbHashToRGBA(bytes)
    if (decoded) {
      result = rgbaToDataURL(decoded.w, decoded.h, decoded.rgba)
    }
  }

  if (dataUrlCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = dataUrlCache.keys().next().value
    if (oldest !== undefined) {
      dataUrlCache.delete(oldest)
    }
  }
  dataUrlCache.set(key, result)
  return result
}
