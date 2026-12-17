import type { MediaRenderInfo } from '../../media.ts'

export const parsePhotoPayload = (raw?: string): MediaRenderInfo | null => {
  if (!raw || typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw) as Partial<MediaRenderInfo> | null
    if (!parsed || typeof parsed !== 'object' || parsed.kind !== 'photo') {
      return null
    }
    return parsed as MediaRenderInfo
  } catch {
    return null
  }
}

export const formatShutter = (shutterUs?: number | null): string | null => {
  if (
    typeof shutterUs !== 'number' ||
    !Number.isFinite(shutterUs) ||
    shutterUs <= 0
  ) {
    return null
  }

  const seconds = shutterUs / 1_000_000
  if (seconds >= 1) {
    const rounded = Number.isInteger(seconds)
      ? String(seconds)
      : Number(seconds.toFixed(1)).toString()
    return `${rounded}s`
  }

  const denom = Math.max(1, Math.round(1_000_000 / shutterUs))
  return `1/${denom}s`
}

export const formatAperture = (apertureF?: number | null): string | null => {
  if (
    typeof apertureF !== 'number' ||
    !Number.isFinite(apertureF) ||
    apertureF <= 0
  ) {
    return null
  }

  const formatted = Number(apertureF.toFixed(1)).toString()
  return `ƒ/${formatted}`
}

export const formatFocalLength = (
  mm?: number | null,
  eq35?: number | null,
  verbose = false,
): string | null => {
  const hasMm = typeof mm === 'number' && Number.isFinite(mm) && mm > 0
  const hasEq = typeof eq35 === 'number' && Number.isFinite(eq35) && eq35 > 0
  if (!hasMm && !hasEq) return null

  const fmt = (value: number) => `${Number(value.toFixed(1)).toString()}mm`

  if (!hasMm && hasEq) return fmt(eq35!)
  if (hasMm && !hasEq) return fmt(mm!)

  const physical = mm!
  const equivalent = eq35!
  const differs = Math.abs(physical - equivalent) >= 1

  if (!verbose) {
    return fmt(differs ? equivalent : physical)
  }

  return differs ? `${fmt(physical)} (${fmt(equivalent)} eq.)` : fmt(physical)
}

export const formatCameraName = (
  make?: string | null,
  model?: string | null,
): string | null => {
  const cleanMake = make?.trim() ?? ''
  const cleanModel = model?.trim() ?? ''

  if (!cleanMake && !cleanModel) return null
  if (!cleanMake) return cleanModel
  if (!cleanModel) return cleanMake

  if (cleanModel.toLowerCase().startsWith(cleanMake.toLowerCase())) {
    return cleanModel
  }

  return `${cleanMake} ${cleanModel}`
}

export const formatTakenDate = (takenAt?: string | null): string | null => {
  if (!takenAt) return null
  const prefixMatch = /^(\d{4}-\d{2}-\d{2})/.exec(takenAt.trim())
  if (prefixMatch) {
    return prefixMatch[1]
  }
  const timestamp = Date.parse(takenAt)
  if (Number.isNaN(timestamp)) return null
  return new Date(timestamp).toISOString().slice(0, 10)
}

export const isHdrPhoto = (info?: MediaRenderInfo | null): boolean => {
  if (!info) return false
  if (info.variants?.display?.isHdr === true) return true
  const hdrType = info.photo?.hdrType?.toLowerCase()
  return Boolean(hdrType && hdrType !== 'sdr')
}

export const formatHdrLabel = (hdrType?: string | null): string | null => {
  switch (hdrType?.toLowerCase()) {
    case 'ultrahdr_iso21496':
      return 'UltraHDR'
    case 'apple_gainmap':
      return 'Apple GainMap HDR'
    case 'pq':
      return 'HDR PQ'
    case 'hlg':
      return 'HDR HLG'
    default:
      return null
  }
}

export const formatFileSize = (bytes?: number | null): string | null => {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null
  }

  if (bytes < 1024) {
    return `${Math.round(bytes)} B`
  }

  const kb = bytes / 1024
  if (kb < 1024) {
    return `${Math.round(kb)} KB`
  }

  const mb = kb / 1024
  if (mb < 1024) {
    return `${Number(mb.toFixed(1)).toString()} MB`
  }

  const gb = mb / 1024
  return `${Number(gb.toFixed(2)).toString()} GB`
}

export const formatFocalLengthTooltip = (
  mm?: number | null,
  eq35?: number | null,
  verbose = false,
): string => {
  const hasMm = typeof mm === 'number' && Number.isFinite(mm) && mm > 0
  const hasEq = typeof eq35 === 'number' && Number.isFinite(eq35) && eq35 > 0

  if (hasMm && hasEq && Math.abs(mm! - eq35!) >= 1) {
    if (verbose) {
      return '焦距（括号内为等效 35mm 焦距）'
    }
    return `等效 35mm 焦距（物理焦距 ${Number(mm!.toFixed(1))}mm）`
  }

  if (!hasMm && hasEq) {
    return '等效 35mm 焦距'
  }

  return '焦距'
}

export const formatExposureProgramTooltip = (
  program?: string | null,
): string => {
  switch (program?.trim().toLowerCase()) {
    case 'manual':
      return '曝光模式：手动曝光 (M)'
    case 'aperture-priority ae':
    case 'aperture priority':
      return '曝光模式：光圈优先 (A/Av)'
    case 'shutter speed priority ae':
    case 'shutter priority':
      return '曝光模式：快门优先 (S/Tv)'
    case 'program ae':
    case 'normal program':
      return '曝光模式：程序自动 (P)'
    case 'creative (slow speed)':
    case 'creative program':
      return '曝光模式：创意模式'
    case 'action (high speed)':
    case 'action program':
      return '曝光模式：运动模式'
    case 'portrait':
      return '曝光模式：人像模式'
    case 'landscape':
      return '曝光模式：风景模式'
    default:
      return '曝光模式'
  }
}

export const formatMeteringModeTooltip = (mode?: string | null): string => {
  switch (mode?.trim().toLowerCase()) {
    case 'multi-segment':
    case 'pattern':
      return '测光模式：多区评价测光'
    case 'center-weighted average':
    case 'centerweightedaverage':
      return '测光模式：中央重点平均测光'
    case 'spot':
      return '测光模式：点测光'
    case 'multi-spot':
    case 'multispot':
      return '测光模式：多点测光'
    case 'partial':
      return '测光模式：局部测光'
    case 'average':
      return '测光模式：平均测光'
    default:
      return '测光模式'
  }
}

export const formatResolutionTooltip = (
  width?: number | null,
  height?: number | null,
): string => {
  if (
    typeof width === 'number' &&
    Number.isFinite(width) &&
    width > 0 &&
    typeof height === 'number' &&
    Number.isFinite(height) &&
    height > 0
  ) {
    const mp = (width * height) / 1_000_000
    return `原始分辨率（${mp >= 1 ? `${Number(mp.toFixed(1))} MP` : `${width * height} px`}）`
  }

  return '原始分辨率'
}
