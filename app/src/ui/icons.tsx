import type { SVGProps } from 'react'

const base = (p: SVGProps<SVGSVGElement>) => ({
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  ...p,
})

export const Expand = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" /></svg>
)
export const Close = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="m3.5 3.5 9 9m0-9-9 9" /></svg>
)
export const Gear = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}>
    <circle cx="8" cy="8" r="2.2" />
    <path d="M8 1.5v1.8M8 12.7v1.8M14.5 8h-1.8M3.3 8H1.5M12.6 3.4l-1.3 1.3M4.7 11.3l-1.3 1.3M12.6 12.6l-1.3-1.3M4.7 4.7 3.4 3.4" />
  </svg>
)
export const Flag = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M3.5 14V2.5h8l-1.6 3 1.6 3h-8" /></svg>
)
export const Repeat = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M2.5 7V6a2.5 2.5 0 0 1 2.5-2.5h8m-2-2 2 2-2 2M13.5 9v1a2.5 2.5 0 0 1-2.5 2.5H3m2 2-2-2 2-2" /></svg>
)
export const Plus = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M8 3v10M3 8h10" /></svg>
)
export const Trash = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9" /></svg>
)
export const Link = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M6.5 9.5 9.5 6.5M7 4.5l1-1a2.8 2.8 0 0 1 4 4l-1 1M9 11.5l-1 1a2.8 2.8 0 0 1-4-4l1-1" /></svg>
)
export const Chevron = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="m6 3.5 4.5 4.5L6 12.5" /></svg>
)
export const Pencil = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M10.5 2.5 13.5 5.5 5.5 13.5H2.5V10.5ZM9 4l3 3" /></svg>
)
export const Pause = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M5.5 3.5v9M10.5 3.5v9" /></svg>
)
export const Play = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M5 3.2v9.6L12.5 8 5 3.2Z" /></svg>
)
