import clsx from 'clsx'
import { useState } from 'react'
import { useChampions } from '@/api/champions'

/** Riot portrait, or the champion's initials when the image cannot be loaded. */
export function ChampionPortrait({ id, size = 40, className, dimmed }:
  { id: string; size?: number; className?: string; dimmed?: boolean }) {
  const { byId } = useChampions()
  const champion = byId.get(id)
  const [failedUrl, setFailedUrl] = useState<string>()
  const name = champion?.name ?? id
  const style = { width: size, height: size }
  const look = clsx('shrink-0 overflow-hidden rounded-sm bg-raised', dimmed && 'opacity-35 grayscale', className)
  if (!champion || failedUrl === champion.image_url) {
    return (
      <span role="img" aria-label={name} title={name} style={{ ...style, fontSize: Math.max(10, size * 0.34) }}
        className={clsx(look, 'inline-flex items-center justify-center font-display font-semibold text-ink-2')}>
        {name.replace(/[^A-Za-z ]/g, '').split(' ').map((w) => w[0]).join('').slice(0, 2) + (name.includes(' ') ? '' : name[1] ?? '')}
      </span>
    )
  }
  return (
    <img src={champion.image_url} alt={name} title={name} style={style} loading="lazy" draggable={false}
      onError={() => setFailedUrl(champion.image_url)} className={clsx(look, 'object-cover')} />
  )
}
