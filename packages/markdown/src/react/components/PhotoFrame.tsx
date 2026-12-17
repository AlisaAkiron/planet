import { Camera, ExternalLink, X } from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../cn'
import { thumbhashToDataUrl } from '../thumbhash'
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
} from './photo-exif'
import type { ReactNode } from 'react'

export interface PhotoFrameProps {
  src?: string
  alt?: string
  title?: string
  width?: number | string
  height?: number | string
  thumbhash?: string
  photo?: string
  inline?: boolean | string
  variant?: 'display' | 'thumb'
}

type OriginalStatus = 'idle' | 'loading' | 'loaded' | 'error'

interface ExifMetaItem {
  label: string
  tip: string
}

const ExifHint = ({
  tip,
  placement = 'top',
  className,
  children,
}: {
  tip: string
  placement?: 'top' | 'bottom'
  className?: string
  children: ReactNode
}) => (
  <span
    data-tip={tip}
    className={cn(
      'tooltip cursor-help before:font-sans before:text-xs before:font-normal before:whitespace-nowrap',
      placement === 'bottom' ? 'tooltip-bottom' : 'tooltip-top',
      className,
    )}
  >
    {children}
  </span>
)

const parseDimension = (value?: number | string): number | undefined => {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : undefined
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
  }
  return undefined
}

/**
 * Gallery frame for photographs (promoted from standalone markdown images via
 * rehype-media-meta). Supports thumbnail variants (`variant="thumb"` or
 * responsive `srcSet`), ThumbHash blur-up, an HDR badge when applicable,
 * camera/lens & exposure metadata below the frame, balanced portrait framing,
 * and a full-resolution gallery lightbox on click.
 */
export const PhotoFrame = ({
  src,
  alt = '',
  title,
  width,
  height,
  thumbhash,
  photo,
  inline,
  variant = 'display',
}: PhotoFrameProps) => {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const originalLoadGenRef = useRef(0)
  const [open, setOpen] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [originalStatus, setOriginalStatus] = useState<OriginalStatus>('idle')

  const info = useMemo(() => parsePhotoPayload(photo), [photo])
  const placeholderUrl = useMemo(
    () => thumbhashToDataUrl(thumbhash ?? info?.thumbhash),
    [thumbhash, info?.thumbhash],
  )

  const thumbVariant = info?.variants?.thumb
  const displayVariant = info?.variants?.display
  const displaySrc = displayVariant?.url || src || info?.url || ''
  const displayWidth =
    parseDimension(width) ?? displayVariant?.width ?? info?.width ?? undefined
  const displayHeight =
    parseDimension(height) ??
    displayVariant?.height ??
    info?.height ??
    undefined

  const useThumbOnly = variant === 'thumb' && Boolean(thumbVariant?.url)
  const inlineSrc = useThumbOnly ? thumbVariant!.url : displaySrc
  const inlineWidth = useThumbOnly ? thumbVariant!.width : displayWidth
  const inlineHeight = useThumbOnly ? thumbVariant!.height : displayHeight

  const isHdr = isHdrPhoto(info)
  const hdrLabel = formatHdrLabel(info?.photo?.hdrType)

  const responsiveSrcSet =
    !useThumbOnly &&
    !isHdr &&
    thumbVariant?.url &&
    displayVariant?.url &&
    thumbVariant.url !== displayVariant.url
      ? `${thumbVariant.url} ${thumbVariant.width}w, ${displayVariant.url} ${displayVariant.width}w`
      : undefined

  const hdrThumbPreviewUrl =
    !useThumbOnly &&
    isHdr &&
    thumbVariant?.url &&
    thumbVariant.url !== inlineSrc
      ? thumbVariant.url
      : undefined

  const originalUrl =
    info?.url && info.url !== displaySrc ? info.url : info?.url
  const originalSizeLabel = formatFileSize(info?.sizeBytes)

  const photoMeta = info?.photo
  const primaryTitle =
    title?.trim() ||
    photoMeta?.title?.trim() ||
    photoMeta?.caption?.trim() ||
    ''
  const secondaryCaption =
    title?.trim() &&
    photoMeta?.caption?.trim() &&
    photoMeta.caption.trim() !== title.trim()
      ? photoMeta.caption.trim()
      : ''

  const locationName = photoMeta?.locationName?.trim() || ''
  const takenDate = formatTakenDate(photoMeta?.takenAt)

  const camera = formatCameraName(photoMeta?.cameraMake, photoMeta?.cameraModel)
  const lens = photoMeta?.lensModel?.trim() || ''
  const focalCompact = formatFocalLength(
    photoMeta?.focalLengthMm,
    photoMeta?.focalLength35mm,
    false,
  )
  const focalVerbose = formatFocalLength(
    photoMeta?.focalLengthMm,
    photoMeta?.focalLength35mm,
    true,
  )
  const aperture = formatAperture(photoMeta?.apertureF)
  const shutter = formatShutter(photoMeta?.shutterUs)
  const iso =
    typeof photoMeta?.iso === 'number' && photoMeta.iso > 0
      ? `ISO ${photoMeta.iso}`
      : null

  const artistLabel = photoMeta?.artist?.trim()
    ? photoMeta.copyright?.trim() &&
      photoMeta.copyright.trim() !== photoMeta.artist.trim()
      ? `${photoMeta.artist.trim()} · © ${photoMeta.copyright.trim()}`
      : `© ${photoMeta.artist.trim()}`
    : photoMeta?.copyright?.trim()
      ? `© ${photoMeta.copyright.trim()}`
      : ''

  const artistTip = photoMeta?.artist?.trim()
    ? photoMeta.copyright?.trim() &&
      photoMeta.copyright.trim() !== photoMeta.artist.trim()
      ? '作者与版权'
      : '作者'
    : photoMeta?.copyright?.trim()
      ? '版权'
      : ''

  const sublineItems: ExifMetaItem[] = [
    locationName ? { label: locationName, tip: '拍摄地点' } : null,
    takenDate ? { label: takenDate, tip: '拍摄日期' } : null,
  ].filter((item): item is ExifMetaItem => Boolean(item))

  const gearItems: ExifMetaItem[] = [
    camera ? { label: camera, tip: '相机' } : null,
    lens ? { label: lens, tip: '镜头' } : null,
  ].filter((item): item is ExifMetaItem => Boolean(item))

  const exposureItems: ExifMetaItem[] = [
    focalCompact
      ? {
          label: focalCompact,
          tip: formatFocalLengthTooltip(
            photoMeta?.focalLengthMm,
            photoMeta?.focalLength35mm,
            false,
          ),
        }
      : null,
    aperture ? { label: aperture, tip: '光圈' } : null,
    shutter ? { label: shutter, tip: '快门速度' } : null,
    iso ? { label: iso, tip: '感光度（ISO）' } : null,
  ].filter((item): item is ExifMetaItem => Boolean(item))

  const hasFooter = Boolean(
    primaryTitle ||
    secondaryCaption ||
    sublineItems.length > 0 ||
    gearItems.length > 0 ||
    exposureItems.length > 0,
  )

  useEffect(() => {
    if (imgRef.current?.complete) {
      setLoaded(true)
    }
  }, [])

  useEffect(
    () => () => {
      originalLoadGenRef.current += 1
    },
    [],
  )

  const closeLightbox = useCallback(() => {
    originalLoadGenRef.current += 1
    setOpen(false)
    setOriginalStatus('idle')
    triggerRef.current?.focus()
  }, [])

  const toggleOriginal = () => {
    if (!originalUrl) return
    if (originalStatus === 'loaded' || originalStatus === 'loading') {
      originalLoadGenRef.current += 1
      setOriginalStatus('idle')
      return
    }
    if (originalUrl === displaySrc) {
      setOriginalStatus('loaded')
      return
    }
    const gen = ++originalLoadGenRef.current
    setOriginalStatus('loading')
    const loader = new Image()
    loader.onload = () => {
      if (originalLoadGenRef.current === gen) {
        setOriginalStatus('loaded')
      }
    }
    loader.onerror = () => {
      if (originalLoadGenRef.current === gen) {
        setOriginalStatus('error')
      }
    }
    loader.src = originalUrl
  }

  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    dialogRef.current?.focus()

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeLightbox()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, closeLightbox])

  if (!inlineSrc) return null

  const isInline = Boolean(inline)
  const isPortrait = Boolean(
    inlineWidth && inlineHeight && inlineHeight > inlineWidth,
  )
  const aspectStyle =
    inlineWidth && inlineHeight
      ? { aspectRatio: `${inlineWidth} / ${inlineHeight}` }
      : undefined

  const showingOriginal = originalStatus === 'loaded'
  const activeLightboxSrc =
    showingOriginal && originalUrl ? originalUrl : displaySrc
  const activeLightboxWidth =
    showingOriginal && originalUrl
      ? (parseDimension(info?.width ?? undefined) ?? displayWidth)
      : displayWidth
  const activeLightboxHeight =
    showingOriginal && originalUrl
      ? (parseDimension(info?.height ?? undefined) ?? displayHeight)
      : displayHeight

  const primaryGear = gearItems[0] ?? null
  const lightboxAttributionItems: ExifMetaItem[] = [
    camera && lens ? { label: lens, tip: '镜头' } : null,
    artistLabel ? { label: artistLabel, tip: artistTip } : null,
    locationName ? { label: locationName, tip: '拍摄地点' } : null,
    takenDate ? { label: takenDate, tip: '拍摄日期' } : null,
  ].filter((item): item is ExifMetaItem => Boolean(item))
  const lightboxSpecItems: ExifMetaItem[] = [
    focalVerbose
      ? {
          label: focalVerbose,
          tip: formatFocalLengthTooltip(
            photoMeta?.focalLengthMm,
            photoMeta?.focalLength35mm,
            true,
          ),
        }
      : null,
    aperture ? { label: aperture, tip: '光圈' } : null,
    shutter ? { label: shutter, tip: '快门速度' } : null,
    iso ? { label: iso, tip: '感光度（ISO）' } : null,
    photoMeta?.exposureProgram
      ? {
          label: photoMeta.exposureProgram,
          tip: formatExposureProgramTooltip(photoMeta.exposureProgram),
        }
      : null,
    photoMeta?.meteringMode
      ? {
          label: photoMeta.meteringMode,
          tip: formatMeteringModeTooltip(photoMeta.meteringMode),
        }
      : null,
    info?.width && info?.height
      ? {
          label: `${info.width}×${info.height}`,
          tip: formatResolutionTooltip(info.width, info.height),
        }
      : null,
  ].filter((item): item is ExifMetaItem => Boolean(item))

  const lightbox =
    typeof document !== 'undefined' &&
    createPortal(
      <AnimatePresence>
        {open && (
          <m.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={primaryTitle || alt || 'Photograph preview'}
            tabIndex={-1}
            className="fixed inset-0 z-50 flex flex-col justify-between bg-black/92 p-4 text-neutral-100 backdrop-blur-md outline-none sm:p-6"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <button
              type="button"
              aria-label="Dismiss lightbox"
              onClick={closeLightbox}
              className="absolute inset-0 cursor-zoom-out border-0 bg-transparent p-0"
            />

            {/* Header bar */}
            <div className="relative z-20 mx-auto flex w-full max-w-6xl items-center justify-between gap-3 sm:gap-4">
              <div className="flex min-w-0 items-center gap-2.5">
                {(primaryTitle || alt) && (
                  <p className="hidden truncate text-sm font-medium text-neutral-100 sm:block">
                    {primaryTitle || alt}
                  </p>
                )}
                {isHdr && (
                  <ExifHint
                    tip={
                      hdrLabel ? `高动态范围：${hdrLabel}` : '高动态范围（HDR）'
                    }
                    placement="bottom"
                    className="shrink-0"
                  >
                    <span className="inline-block rounded-full border border-amber-300/35 bg-amber-400/15 px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-amber-200 uppercase">
                      {hdrLabel ?? 'HDR'}
                    </span>
                  </ExifHint>
                )}
                {photoMeta?.colorSpace && (
                  <ExifHint
                    tip="色彩空间"
                    placement="bottom"
                    className="hidden shrink-0 sm:inline-block"
                  >
                    <span className="inline-block rounded-full border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[10px] text-neutral-300">
                      {photoMeta.colorSpace}
                    </span>
                  </ExifHint>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {originalUrl && (
                  <>
                    <button
                      type="button"
                      onClick={toggleOriginal}
                      aria-pressed={showingOriginal}
                      title={
                        originalStatus === 'error'
                          ? 'Failed to load original — click to retry or use open in new tab'
                          : info?.width && info?.height
                            ? `${info.width}×${info.height}`
                            : undefined
                      }
                      className={cn(
                        'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors',
                        originalStatus === 'error'
                          ? 'border-rose-400/45 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30'
                          : showingOriginal
                            ? 'border-amber-300/45 bg-amber-400/20 text-amber-100 hover:bg-amber-400/30'
                            : 'border-white/15 bg-white/10 text-neutral-100 hover:bg-white/20',
                      )}
                    >
                      {originalStatus === 'loading' ? (
                        <>
                          <span className="sm:hidden">Loading…</span>
                          <span className="hidden sm:inline">
                            Loading original…
                          </span>
                        </>
                      ) : showingOriginal ? (
                        <>
                          <span className="sm:hidden">Original</span>
                          <span className="hidden sm:inline">
                            Showing original
                          </span>
                        </>
                      ) : originalStatus === 'error' ? (
                        'Failed · retry'
                      ) : (
                        <>
                          <span className="hidden sm:inline">
                            Show original
                          </span>
                          <span className="sm:hidden">Original</span>
                          {originalSizeLabel ? ` (${originalSizeLabel})` : ''}
                        </>
                      )}
                    </button>
                    <a
                      href={originalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Open original in new tab"
                      title="Open original in new tab"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-neutral-100 transition-colors hover:bg-white/20"
                    >
                      <ExternalLink
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className="h-3.5 w-3.5"
                      />
                    </a>
                  </>
                )}
                <button
                  type="button"
                  onClick={closeLightbox}
                  aria-label="Close lightbox"
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/10 text-neutral-100 transition-colors hover:bg-white/20"
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Photograph canvas */}
            <div className="pointer-events-none relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-hidden py-3 sm:py-4">
              <m.img
                src={activeLightboxSrc}
                alt={alt || primaryTitle}
                width={activeLightboxWidth}
                height={activeLightboxHeight}
                className="pointer-events-auto h-auto w-auto max-h-full max-w-full rounded-lg object-contain shadow-2xl"
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
              />
            </div>

            {/* Bottom EXIF bar */}
            <div className="relative z-20 mx-auto flex w-full max-w-5xl flex-col gap-2 border-t border-white/10 pt-3 text-xs text-neutral-300">
              {(primaryTitle || alt) && (
                <div className="flex items-center justify-between gap-2 sm:hidden">
                  <p className="text-sm font-medium text-neutral-100">
                    {primaryTitle || alt}
                  </p>
                  {photoMeta?.colorSpace && (
                    <ExifHint tip="色彩空间" className="shrink-0">
                      <span className="inline-block rounded-full border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[10px] text-neutral-300">
                        {photoMeta.colorSpace}
                      </span>
                    </ExifHint>
                  )}
                </div>
              )}
              <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-6 sm:gap-y-2">
                {(primaryGear || lightboxAttributionItems.length > 0) && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {primaryGear && (
                      <ExifHint tip={primaryGear.tip}>
                        <span className="inline-flex items-center gap-1.5 font-medium text-neutral-100">
                          <Camera
                            strokeWidth={1.75}
                            aria-hidden="true"
                            className="h-3.5 w-3.5 shrink-0 opacity-80"
                          />
                          {primaryGear.label}
                        </span>
                      </ExifHint>
                    )}
                    {lightboxAttributionItems.map((item, idx) => (
                      <Fragment key={`${idx}-${item.label}`}>
                        {(primaryGear || idx > 0) && (
                          <span aria-hidden="true" className="text-neutral-600">
                            ·
                          </span>
                        )}
                        <ExifHint tip={item.tip}>
                          <span className="text-neutral-400">{item.label}</span>
                        </ExifHint>
                      </Fragment>
                    ))}
                  </div>
                )}
                {lightboxSpecItems.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 font-mono text-[11px] tabular-nums text-neutral-300">
                    {lightboxSpecItems.map((item, idx) => (
                      <Fragment key={`${idx}-${item.label}`}>
                        {idx > 0 && (
                          <span aria-hidden="true" className="text-neutral-600">
                            ·
                          </span>
                        )}
                        <ExifHint tip={item.tip}>
                          <span>{item.label}</span>
                        </ExifHint>
                      </Fragment>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </m.div>
        )}
      </AnimatePresence>,
      document.body,
    )

  if (isInline) {
    return (
      <>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-label={primaryTitle || alt || 'Open photograph'}
          className="photo-frame-inline relative inline-block cursor-zoom-in overflow-hidden rounded-xl border border-base-300 bg-base-200 align-middle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <img
            ref={imgRef}
            src={inlineSrc}
            srcSet={responsiveSrcSet}
            sizes={
              responsiveSrcSet ? '(max-width: 640px) 100vw, 768px' : undefined
            }
            alt={alt}
            width={inlineWidth}
            height={inlineHeight}
            onLoad={() => setLoaded(true)}
            onError={() => setLoaded(true)}
            className={cn(
              'block h-auto max-w-full transition-opacity duration-300 motion-reduce:transition-none',
              placeholderUrl && !loaded ? 'opacity-0' : 'opacity-100',
            )}
            style={
              placeholderUrl && !loaded
                ? {
                    backgroundImage: `url(${placeholderUrl})`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }
                : undefined
            }
          />
        </button>
        {lightbox}
      </>
    )
  }

  return (
    <>
      <figure
        className={cn(
          'photo-frame not-prose my-8 rounded-2xl border border-base-300 bg-base-200/50',
          isPortrait && 'mx-auto',
        )}
        style={isPortrait ? { maxWidth: 'min(100%, 34rem)' } : undefined}
      >
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-label={
            primaryTitle || alt
              ? `Inspect photo: ${primaryTitle || alt}`
              : 'Inspect photo'
          }
          className={cn(
            'group relative block w-full cursor-zoom-in overflow-hidden bg-base-300/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
            hasFooter
              ? 'rounded-t-[calc(1rem-1px)]'
              : 'rounded-[calc(1rem-1px)]',
          )}
          style={aspectStyle}
        >
          {placeholderUrl && !loaded && (
            <img
              src={placeholderUrl}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full scale-105 object-cover blur-sm"
            />
          )}
          {hdrThumbPreviewUrl && !loaded && (
            <img
              src={hdrThumbPreviewUrl}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            />
          )}
          <img
            ref={imgRef}
            src={inlineSrc}
            srcSet={responsiveSrcSet}
            sizes={
              responsiveSrcSet ? '(max-width: 640px) 100vw, 768px' : undefined
            }
            alt={alt}
            width={inlineWidth}
            height={inlineHeight}
            loading="lazy"
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => setLoaded(true)}
            className={cn(
              'relative block h-auto w-full object-cover transition-[opacity,transform] duration-500 ease-out group-hover:scale-[1.01] motion-reduce:transition-none motion-reduce:group-hover:scale-100',
              (placeholderUrl || hdrThumbPreviewUrl) && !loaded
                ? 'opacity-0'
                : 'opacity-100',
            )}
          />
          {isHdr && (
            <span className="pointer-events-none absolute top-3 right-3 rounded-full border border-white/25 bg-black/55 px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-white backdrop-blur-sm">
              HDR
            </span>
          )}
        </button>
        {hasFooter && (
          <figcaption className="flex flex-col gap-2.5 rounded-b-2xl border-t border-base-300/80 px-4 py-3 text-left sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="min-w-0">
              {primaryTitle && (
                <p className="text-sm font-medium text-base-content">
                  {primaryTitle}
                </p>
              )}
              {secondaryCaption && (
                <p className="mt-0.5 text-xs text-base-content/75">
                  {secondaryCaption}
                </p>
              )}
              {sublineItems.length > 0 && (
                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-base-content/60">
                  {sublineItems.map((item, idx) => (
                    <Fragment key={`${idx}-${item.label}`}>
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <ExifHint tip={item.tip}>
                        <span>{item.label}</span>
                      </ExifHint>
                    </Fragment>
                  ))}
                </p>
              )}
            </div>
            {(gearItems.length > 0 || exposureItems.length > 0) && (
              <div className="flex min-w-0 flex-col items-start gap-0.5 text-left font-mono text-xs tabular-nums text-base-content/70 sm:shrink-0 sm:items-end sm:text-right">
                {gearItems.length > 0 && (
                  <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 font-sans text-xs text-base-content/80">
                    <Camera
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0 opacity-65"
                    />
                    {gearItems.map((item, idx) => (
                      <Fragment key={`${idx}-${item.label}`}>
                        {idx > 0 && <span aria-hidden="true">·</span>}
                        <ExifHint tip={item.tip}>
                          <span>{item.label}</span>
                        </ExifHint>
                      </Fragment>
                    ))}
                  </span>
                )}
                {exposureItems.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 sm:justify-end">
                    {exposureItems.map((item, idx) => (
                      <Fragment key={`${idx}-${item.label}`}>
                        {idx > 0 && <span aria-hidden="true">·</span>}
                        <ExifHint tip={item.tip}>
                          <span>{item.label}</span>
                        </ExifHint>
                      </Fragment>
                    ))}
                  </div>
                )}
              </div>
            )}
          </figcaption>
        )}
      </figure>
      {lightbox}
    </>
  )
}
