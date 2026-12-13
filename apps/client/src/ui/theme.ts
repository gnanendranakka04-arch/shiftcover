/** Design tokens. Line heights are generous so Telugu glyphs, which are taller than Latin ones, never clip.
 * Contrast pairs checked against WCAG AA for normal text. */
export const color = {
  canvas: '#F3F5F1',
  surface: '#FFFFFF',
  surfaceMuted: '#F7F9F6',
  ink: '#16241F',
  inkMuted: '#4A5B54',
  border: '#D5DDD8',
  borderStrong: '#9FB0A8',
  primary: '#0F5E52',
  primaryPressed: '#0A463D',
  onPrimary: '#FFFFFF',
  primarySoft: '#E3EFEA',
  keep: '#17603A',
  keepSoft: '#E5F2E9',
  giveBack: '#8A4B06',
  giveBackSoft: '#FCF0DF',
  danger: '#A4251B',
  dangerSoft: '#FCE9E6',
  info: '#1D4E89',
  infoSoft: '#E7EEF8',
  focus: '#1A5FD0',
} as const

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const
export const radius = { sm: 6, md: 10, lg: 14, pill: 999 } as const

export const type = {
  display: { fontSize: 28, lineHeight: 38, fontWeight: '700' },
  title: { fontSize: 20, lineHeight: 30, fontWeight: '700' },
  heading: { fontSize: 17, lineHeight: 27, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 26, fontWeight: '400' },
  bodyStrong: { fontSize: 16, lineHeight: 26, fontWeight: '600' },
  small: { fontSize: 14, lineHeight: 23, fontWeight: '400' },
  room: { fontSize: 26, lineHeight: 30, fontWeight: '700', fontVariant: ['tabular-nums'] },
} as const

export const WIDE_BREAKPOINT = 900
