import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  formatAperture,
  formatCameraName,
  formatExposureProgramTooltip,
  formatFileSize,
  formatFocalLength,
  formatFocalLengthTooltip,
  formatHdrLabel,
  formatMeteringModeTooltip,
  formatResolutionTooltip,
  formatShutter,
  formatTakenDate,
  isHdrPhoto,
  parsePhotoPayload,
} from '../../../packages/markdown/src/react/components/photo-exif.ts'

describe('photo-exif helpers', () => {
  it('formats shutter speeds from microseconds cleanly', () => {
    assert.equal(formatShutter(2000), '1/500s')
    assert.equal(formatShutter(500_000), '1/2s')
    assert.equal(formatShutter(1_000_000), '1s')
    assert.equal(formatShutter(2_500_000), '2.5s')
    assert.equal(formatShutter(0), null)
    assert.equal(formatShutter(null), null)
  })

  it('formats apertures without trailing .0', () => {
    assert.equal(formatAperture(1.4), 'ƒ/1.4')
    assert.equal(formatAperture(2.0), 'ƒ/2')
    assert.equal(formatAperture(5.63), 'ƒ/5.6')
    assert.equal(formatAperture(0), null)
  })

  it('formats physical and 35mm-equivalent focal lengths', () => {
    assert.equal(formatFocalLength(35, 35), '35mm')
    assert.equal(formatFocalLength(35, 35, true), '35mm')
    assert.equal(formatFocalLength(6.8, 24), '24mm')
    assert.equal(formatFocalLength(6.8, 24, true), '6.8mm (24mm eq.)')
    assert.equal(formatFocalLength(null, 50), '50mm')
    assert.equal(formatFocalLength(null, null), null)
  })

  it('deduplicates camera make when already included in model', () => {
    assert.equal(formatCameraName('SONY', 'ILCE-7M4'), 'SONY ILCE-7M4')
    assert.equal(
      formatCameraName('Nikon Corporation', 'Nikon Z8'),
      'Nikon Corporation Nikon Z8',
    )
    assert.equal(
      formatCameraName('Apple', 'Apple iPhone 16 Pro'),
      'Apple iPhone 16 Pro',
    )
    assert.equal(formatCameraName(null, 'X-T5'), 'X-T5')
    assert.equal(formatCameraName(null, null), null)
  })

  it('formats taken dates safely for SSR consistency', () => {
    assert.equal(formatTakenDate('2026-08-22T14:32:18+08:00'), '2026-08-22')
    assert.equal(formatTakenDate('invalid'), null)
  })

  it('formats file sizes cleanly', () => {
    assert.equal(formatFileSize(9_874_885), '9.4 MB')
    assert.equal(formatFileSize(186_100), '182 KB')
    assert.equal(formatFileSize(512), '512 B')
    assert.equal(formatFileSize(0), null)
    assert.equal(formatFileSize(null), null)
  })

  it('parses serialized photo payload and detects HDR', () => {
    const raw = JSON.stringify({
      mediaId: 'm1',
      kind: 'photo',
      url: 'https://cdn.example.com/orig.jpg',
      contentType: 'image/jpeg',
      variants: {
        display: {
          url: 'https://cdn.example.com/display.jpg',
          contentType: 'image/jpeg',
          format: 'ultrahdr_jpeg',
          width: 2400,
          height: 1600,
          sizeBytes: 1000,
          isHdr: true,
        },
      },
      photo: {
        hdrType: 'ultrahdr_iso21496',
        gpsStripped: true,
      },
    })

    const parsed = parsePhotoPayload(raw)
    assert.ok(parsed)
    assert.equal(isHdrPhoto(parsed), true)
    assert.equal(formatHdrLabel(parsed.photo?.hdrType), 'UltraHDR')

    assert.equal(parsePhotoPayload('{"kind":"image"}'), null)
    assert.equal(parsePhotoPayload('not-json'), null)
  })

  it('formats Chinese EXIF hover tooltip strings', () => {
    assert.equal(formatFocalLengthTooltip(35, 35, false), '焦距')
    assert.equal(
      formatFocalLengthTooltip(105, 113, false),
      '等效 35mm 焦距（物理焦距 105mm）',
    )
    assert.equal(
      formatFocalLengthTooltip(105, 113, true),
      '焦距（括号内为等效 35mm 焦距）',
    )
    assert.equal(formatFocalLengthTooltip(null, 50, false), '等效 35mm 焦距')

    assert.equal(
      formatExposureProgramTooltip('Manual'),
      '曝光模式：手动曝光 (M)',
    )
    assert.equal(
      formatExposureProgramTooltip('Aperture-priority AE'),
      '曝光模式：光圈优先 (A/Av)',
    )
    assert.equal(formatExposureProgramTooltip('Custom'), '曝光模式')

    assert.equal(
      formatMeteringModeTooltip('Multi-segment'),
      '测光模式：多区评价测光',
    )
    assert.equal(formatMeteringModeTooltip('Spot'), '测光模式：点测光')
    assert.equal(formatMeteringModeTooltip(null), '测光模式')

    assert.equal(formatResolutionTooltip(7952, 5304), '原始分辨率（42.2 MP）')
    assert.equal(formatResolutionTooltip(800, 600), '原始分辨率（480000 px）')
    assert.equal(formatResolutionTooltip(null, 5304), '原始分辨率')
  })
})
