import {
  siBilibili,
  siGithub,
  siGitlab,
  siTelegram,
  siX,
  siYoutube,
} from 'simple-icons'
import { cn } from '../cn'

interface BrandIconProps {
  className?: string
}

/** Custom SVG wrapper for `simple-icons` 24×24 path data. */
export const SimpleIcon = ({
  path,
  className,
}: {
  path: string
  className?: string
}) => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    className={cn('h-6 w-6 fill-current', className)}
  >
    <path d={path} />
  </svg>
)

const brandIcon = (path: string) => {
  const Icon = ({ className }: BrandIconProps) => (
    <SimpleIcon path={path} className={className} />
  )
  return Icon
}

export const GitHubIcon = brandIcon(siGithub.path)
export const GitLabIcon = brandIcon(siGitlab.path)
export const XIcon = brandIcon(siX.path)
export const TelegramIcon = brandIcon(siTelegram.path)
export const YouTubeIcon = brandIcon(siYoutube.path)
export const BilibiliIcon = brandIcon(siBilibili.path)
