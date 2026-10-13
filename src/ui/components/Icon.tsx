/** Minimal stroke icon set (16×16 grid, inherits the text colour). */
const PATHS = {
  play: 'M5 3.5v9l7.5-4.5z',
  pause: 'M5 3.5v9M11 3.5v9',
  stepBack: 'M11 4 6 8l5 4M5 4v8',
  stepForward: 'M5 4l5 4-5 4M11 4v8',
  prevKey: 'M3 3v10M13 8 9 4.5 5 8l4 3.5z',
  nextKey: 'M13 3v10M3 8l4-3.5L11 8l-4 3.5z',
  key: 'M8 2.5 13.5 8 8 13.5 2.5 8z',
  trash: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5',
  revert: 'M3.5 6.5A5 5 0 1 1 4 10.5M3.5 2.5v4h4',
  export: 'M8 10V2.5M5 5.5l3-3 3 3M3 9.5v3.5h10V9.5',
  open: 'M2 4.5h4l1.5 1.5H14v6.5H2z',
  help: 'M6.2 6a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.2v.5M8 11.5v.5',
  heart: 'M8 13.5S2.5 10 2.5 6.2A2.7 2.7 0 0 1 8 4.8a2.7 2.7 0 0 1 5.5 1.4C13.5 10 8 13.5 8 13.5z',
  code: 'M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5',
  globe: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM2 8h12M8 2c2 2 2 10 0 12M8 2c-2 2-2 10 0 12',
  eye: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  equirect: 'M1.5 4h13v8h-13zM1.5 8h13M5 4c-1 2.5-1 5.5 0 8M11 4c1 2.5 1 5.5 0 8',
  fisheye: 'M4.5 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM11.5 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  normal: 'M2 4.5h12v7H2z',
  wide: 'M1.5 5c4-1.5 9-1.5 13 0v6c-4 1.5-9 1.5-13 0z',
  planet: 'M8 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM8 4V1.5M4.5 5.5 3 4M11.5 5.5 13 4',
  tunnel: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  spiritLevel: 'M1.5 5.5h13v5h-13zM8 6.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zM5.5 5.5v5M10.5 5.5v5',
  levelOff: 'M2.5 7.5l9.5-3.5 1.5 4.5-9.5 3.5zM6.5 9.6l2.5-.9',
  sunset: 'M1.5 11.5h13M4.5 11.5a3.5 3.5 0 0 1 7 0M8 4v1.5M3.2 6.3l1.1 1.1M12.8 6.3l-1.1 1.1M3 13.5h10',
  anchor: 'M8 5v8.5M5.5 7h5M3 10a5 5 0 0 0 10 0M8 2a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
  floppy: 'M3 2.5h8l2.5 2.5v8.5h-11zM5.5 2.5v3h4.5v-3M5 13.5v-4h6v4',
  folderOpen: 'M2 12.5v-8h4l1.5 1.5H12.5v1.5M2 12.5l2-5h10.5l-2 5z',
  file: 'M4 2h5l3 3v9H4zM9 2v3h3',
  wand: 'M3 13l7-7M9 3.5V2M12.5 7H14M11.5 4.5l1-1M10 6l1 1',
  reset: 'M12.5 9.5A4.5 4.5 0 1 1 11 5M12.5 2.5v3h-3',
  save: 'M8 2.5V10M5 7l3 3 3-3M3 12.5h10',
  load: 'M8 10V2.5M5 5.5l3-3 3 3M3 12.5h10',
  clear: 'M4 4l8 8M12 4l-8 8',
  lens: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  'easing-smooth': 'M2 11.5C5 3 9.5 14 14 4.5',
  'easing-ease': 'M2 13c7 0 5-10 12-10',
  'easing-linear': 'M2 13 14 3',
  'easing-hold': 'M2 12h7V4h5',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 14, filled = name === 'play' }: { name: IconName; size?: number; filled?: boolean }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 16 16" aria-hidden
      fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}
