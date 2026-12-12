import { MdStar, MdStarBorder } from 'react-icons/md'

/**
 * The star a thing on Progress is pinned to the top by (see lib/progressStars).
 * Only drawn where the page is being arranged — a hold away, like every other
 * change to the page.
 */
export function StarButton({
  starred,
  label,
  onToggle,
}: {
  starred: boolean
  /** What is starred, for the button's name. */
  label: string
  onToggle: () => void
}) {
  return (
    <button
      onClick={onToggle}
      aria-pressed={starred}
      aria-label={`${starred ? 'unstar' : 'star'} ${label}`}
      className={`flex h-[48px] w-11 shrink-0 items-center justify-center text-2xl active:opacity-60 ${
        starred ? 'text-accent' : 'text-neutral-500'
      }`}
    >
      {starred ? <MdStar aria-hidden /> : <MdStarBorder aria-hidden />}
    </button>
  )
}
