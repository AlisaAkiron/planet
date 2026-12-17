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
