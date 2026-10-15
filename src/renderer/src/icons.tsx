/** Small line icons drawn in the current text colour. Arrows that mean "on" and "back" turn round in a right-to-left page. */
import type { ReactNode } from 'react'

const Icon = ({ children, flip, size = 20 }: { children: ReactNode; flip?: boolean; size?: number }) => (
  <svg className={flip ? 'icon flip' : 'icon'} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

export const PlayIcon = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none" />
  </Icon>
)

export const PauseIcon = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" />
    <rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" />
  </Icon>
)

/** To the next bait: points the way the poem is read. */
export const NextIcon = () => (
  <Icon flip>
    <path d="M6 5l9 7-9 7z" fill="currentColor" stroke="none" />
    <path d="M18 5v14" />
  </Icon>
)

export const PreviousIcon = () => (
  <Icon flip>
    <path d="M18 5l-9 7 9 7z" fill="currentColor" stroke="none" />
    <path d="M6 5v14" />
  </Icon>
)

export const SaveIcon = () => (
  <Icon>
    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
  </Icon>
)

export const EditIcon = () => (
  <Icon>
    <path d="M4 20h4L19 9l-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </Icon>
)

export const PasteIcon = () => (
  <Icon>
    <rect x="6" y="5" width="12" height="16" rx="2" />
    <path d="M9 3h6v4H9z" />
  </Icon>
)

export const SearchIcon = () => (
  <Icon size={18}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M20 20l-4.2-4.2" />
  </Icon>
)

export const CheckIcon = () => (
  <Icon size={16}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icon>
)

export const Spinner = () => <span className="spinner" aria-hidden="true" />
