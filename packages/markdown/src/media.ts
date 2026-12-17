export interface MediaVariantInfo {
  url: string
  contentType: string
  format: string
  width: number
  height: number
  sizeBytes: number
  isHdr: boolean
}

export interface PhotoMetadataRenderInfo {
  takenAt?: string | null
  timestampSource?: string | null
  hdrType: string
  colorSpace?: string | null
  gpsStripped: boolean
  cameraMake?: string | null
  cameraModel?: string | null
  lensModel?: string | null
  focalLengthMm?: number | null
  focalLength35mm?: number | null
  apertureF?: number | null
  shutterUs?: number | null
  iso?: number | null
  exposureProgram?: string | null
  meteringMode?: string | null
  flash?: string | null
  artist?: string | null
  copyright?: string | null
  software?: string | null
  title?: string | null
  caption?: string | null
  locationName?: string | null
  rating?: number | null
}

export interface MediaRenderInfo {
  mediaId: string
  kind: 'file' | 'image' | 'photo'
  url: string
  contentType: string
  sizeBytes?: number | null
  alt?: string | null
  width?: number | null
  height?: number | null
  thumbhash?: string | null
  variants?: Record<string, MediaVariantInfo> | null
  photo?: PhotoMetadataRenderInfo | null
}

export type MediaRenderMap = Record<string, MediaRenderInfo>
