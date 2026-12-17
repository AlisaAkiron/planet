import type { MediaRenderInfo, MediaRenderMap } from '@planet/markdown'

const DSC00488_INFO: MediaRenderInfo = {
  mediaId: '019b0000-0000-7000-0000-000000000102',
  kind: 'photo',
  url: 'https://r2.alisaqaq.moe/public/test-fixtures/photos/dsc00488-orig.jpg',
  contentType: 'image/jpeg',
  sizeBytes: 9_874_885,
  width: 7952,
  height: 5304,
  thumbhash: '2SgODYJbWHh/hohihziHh25r8IMG',
  variants: {
    thumb: {
      url: 'https://r2.alisaqaq.moe/public/test-fixtures/photos/dsc00488-thumb.webp',
      contentType: 'image/webp',
      format: 'webp',
      width: 600,
      height: 400,
      sizeBytes: 25_396,
      isHdr: false,
    },
    display: {
      url: 'https://r2.alisaqaq.moe/public/test-fixtures/photos/dsc00488-display.webp',
      contentType: 'image/webp',
      format: 'webp',
      width: 2400,
      height: 1601,
      sizeBytes: 186_100,
      isHdr: false,
    },
  },
  photo: {
    takenAt: '2026-12-06T01:41:39+09:00',
    timestampSource: 'camera_exif',
    hdrType: 'sdr',
    colorSpace: 'sRGB',
    gpsStripped: false,
    cameraMake: 'SONY',
    cameraModel: 'ILCE-7RM3',
    lensModel: 'FE 35mm F1.4 ZA',
    focalLengthMm: 35,
    focalLength35mm: 35,
    apertureF: 1.4,
    shutterUs: 125_000,
    iso: 3200,
    exposureProgram: 'Manual',
    meteringMode: 'Multi-segment',
    flash: 'No, compulsory',
    artist: 'Ying_hu',
    copyright: 'Ying_hu',
    title: 'DSC00488 · Landscape',
  },
}

const PORTRAIT_INFO: MediaRenderInfo = {
  mediaId: '019b0000-0000-7000-0000-000000000103',
  kind: 'photo',
  url: 'https://r2.alisaqaq.moe/public/test-fixtures/photos/portrait-orig.jpg',
  contentType: 'image/jpeg',
  sizeBytes: 9_834_111,
  width: 5584,
  height: 7440,
  thumbhash: 'BggGDQIFm2m1yGaKaId3WDV/jfan',
  variants: {
    thumb: {
      url: 'https://r2.alisaqaq.moe/public/test-fixtures/photos/portrait-thumb.webp',
      contentType: 'image/webp',
      format: 'webp',
      width: 450,
      height: 600,
      sizeBytes: 29_892,
      isHdr: false,
    },
    display: {
      url: 'https://r2.alisaqaq.moe/public/test-fixtures/photos/portrait-display.webp',
      contentType: 'image/webp',
      format: 'webp',
      width: 1801,
      height: 2400,
      sizeBytes: 270_854,
      isHdr: false,
    },
  },
  photo: {
    timestampSource: 'upload_fallback',
    hdrType: 'sdr',
    colorSpace: 'sRGB',
    gpsStripped: false,
    lensModel: 'LUMIX S 24-105/F4',
    focalLengthMm: 105,
    focalLength35mm: 113,
    apertureF: 4,
    shutterUs: 25_000,
    iso: 6400,
    exposureProgram: 'Manual',
    meteringMode: 'Multi-segment',
    flash: 'No, compulsory',
    artist: 'Lov1en',
    title: '3:4 Portrait · 105mm f/4',
  },
}

/**
 * Sample mediaMap for /test/markdown so the fixture page demonstrates both
 * ThumbHash-enabled <ZoomImage> and full 3-tier (thumb / display / original)
 * EXIF <PhotoFrame> powered by Cloudflare R2.
 */
export const TEST_FIXTURE_MEDIA_MAP: MediaRenderMap = {
  'https://r2.alisaqaq.moe/branding/bg-01.webp': {
    mediaId: '019b0000-0000-7000-0000-000000000101',
    kind: 'image',
    url: 'https://r2.alisaqaq.moe/branding/bg-01.webp',
    contentType: 'image/webp',
    width: 1920,
    height: 1080,
    thumbhash: '1QcSHQRnh493V4dIh4eXh1h4kJUI',
  },
  'https://r2.alisaqaq.moe/public/test-fixtures/photos/dsc00488-thumb.webp':
    DSC00488_INFO,
  'https://r2.alisaqaq.moe/public/test-fixtures/photos/dsc00488-display.webp':
    DSC00488_INFO,
  'https://r2.alisaqaq.moe/public/test-fixtures/photos/portrait-thumb.webp':
    PORTRAIT_INFO,
  'https://r2.alisaqaq.moe/public/test-fixtures/photos/portrait-display.webp':
    PORTRAIT_INFO,
}
