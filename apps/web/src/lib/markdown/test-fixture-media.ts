import type { MediaRenderMap } from '@planet/markdown'

/**
 * Sample mediaMap for /test/markdown so the fixture page demonstrates both
 * ThumbHash-enabled <ZoomImage> and EXIF/HDR <PhotoFrame> side by side.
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
  'https://r2.alisaqaq.moe/branding/bg-01.webp?demo=photo': {
    mediaId: '019b0000-0000-7000-0000-000000000102',
    kind: 'photo',
    url: 'https://r2.alisaqaq.moe/branding/bg-01.webp',
    contentType: 'image/webp',
    width: 4000,
    height: 2250,
    thumbhash: '1QcSHQRnh493V4dIh4eXh1h4kJUI',
    variants: {
      display: {
        url: 'https://r2.alisaqaq.moe/branding/bg-01.webp?demo=photo',
        contentType: 'image/webp',
        format: 'ultrahdr_jpeg',
        width: 1920,
        height: 1080,
        sizeBytes: 312_000,
        isHdr: true,
      },
    },
    photo: {
      takenAt: '2026-08-22T14:32:18+08:00',
      timestampSource: 'camera_exif',
      hdrType: 'ultrahdr_iso21496',
      colorSpace: 'Display P3',
      gpsStripped: true,
      cameraMake: 'SONY',
      cameraModel: 'ILCE-7M4',
      lensModel: 'FE 35mm F1.4 GM',
      focalLengthMm: 35,
      focalLength35mm: 35,
      apertureF: 1.4,
      shutterUs: 2000,
      iso: 200,
      exposureProgram: 'Aperture priority',
      meteringMode: 'Multi-segment',
      title: 'Shibuya Twilight',
      caption: 'Shot wide open in Display P3 / UltraHDR.',
      locationName: 'Tokyo',
    },
  },
}
