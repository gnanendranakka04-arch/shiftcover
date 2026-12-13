import { useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import { color, radius, space, type } from './theme'

type ButtonProps = {
  label: string
  onPress: () => void
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger'
  disabled?: boolean
  busy?: boolean
  busyLabel?: string
  testID?: string
  accessibilityHint?: string
  /** Set for one option of a radio group: it is then announced as a radio and shows a tick when checked. */
  checked?: boolean
  style?: StyleProp<ViewStyle>
}

/** Large, keyboard-reachable button with a visible focus ring and a text busy state. */
export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  busy,
  busyLabel,
  testID,
  accessibilityHint,
  checked,
  style,
}: ButtonProps) {
  const [focused, setFocused] = useState(false)
  const inactive = disabled || busy
  const palette = buttonPalette[variant]
  const isOption = checked !== undefined
  const text = busy && busyLabel ? busyLabel : label
  return (
    <Pressable
      testID={testID}
      accessibilityRole={isOption ? 'radio' : 'button'}
      accessibilityLabel={text}
      accessibilityHint={accessibilityHint}
      aria-checked={isOption ? checked : undefined}
      aria-disabled={!!inactive}
      aria-busy={!!busy}
      disabled={inactive}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: pressed ? palette.pressed : palette.bg, borderColor: palette.border },
        inactive && styles.buttonInactive,
        focused && styles.focusRing,
        style,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={palette.fg} style={{ marginRight: space.sm }} /> : null}
      <Text style={[styles.buttonText, { color: palette.fg }]}>
        {checked ? '✓ ' : ''}
        {text}
      </Text>
    </Pressable>
  )
}

const buttonPalette = {
  primary: { bg: color.primary, pressed: color.primaryPressed, fg: color.onPrimary, border: color.primary },
  secondary: { bg: color.surface, pressed: color.primarySoft, fg: color.primary, border: color.primary },
  quiet: { bg: 'transparent', pressed: color.primarySoft, fg: color.primary, border: 'transparent' },
  danger: { bg: color.surface, pressed: color.dangerSoft, fg: color.danger, border: color.danger },
} as const

/** A toggle shown as a chip. Announced as a checkbox and shows a tick, so the state never depends on colour. */
export function ToggleChip({
  label,
  checked,
  onToggle,
  disabled,
  testID,
  accessibilityLabel,
}: {
  label: string
  checked: boolean
  onToggle: () => void
  disabled?: boolean
  testID?: string
  accessibilityLabel?: string
}) {
  const [focused, setFocused] = useState(false)
  return (
    <Pressable
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel ?? label}
      aria-checked={checked}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={onToggle}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.chip, checked && styles.chipOn, disabled && styles.buttonInactive, focused && styles.focusRing]}
    >
      <Text style={[styles.chipText, checked && styles.chipTextOn]}>
        {checked ? '✓ ' : ''}
        {label}
      </Text>
    </Pressable>
  )
}

/** A radio option for choosing one item from a short list. */
export function RadioRow({
  label,
  detail,
  selected,
  onSelect,
  disabled,
  testID,
}: {
  label: string
  detail?: string
  selected: boolean
  onSelect: () => void
  disabled?: boolean
  testID?: string
}) {
  const [focused, setFocused] = useState(false)
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      aria-checked={selected}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={onSelect}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.radio, selected && styles.radioOn, disabled && styles.buttonInactive, focused && styles.focusRing]}
    >
      <View style={[styles.radioDot, selected && styles.radioDotOn]} />
      <View style={{ flex: 1 }}>
        <Text style={type.bodyStrong}>{label}</Text>
        {detail ? <Text style={[type.small, { color: color.inkMuted }]}>{detail}</Text> : null}
      </View>
    </Pressable>
  )
}

export function Card({ title, subtitle, children, testID, right }: {
  title: string
  subtitle?: string
  children: ReactNode
  testID?: string
  right?: ReactNode
}) {
  return (
    <View style={styles.card} testID={testID} accessibilityLabel={title} role="region">
      <View style={styles.cardHeader}>
        <View style={{ flex: 1 }}>
          <Text role="heading" aria-level={2} style={[type.heading, { color: color.ink }]}>
            {title}
          </Text>
          {subtitle ? <Text style={[type.small, styles.muted]}>{subtitle}</Text> : null}
        </View>
        {right}
      </View>
      {children}
    </View>
  )
}

type Tone = 'info' | 'success' | 'warning' | 'danger'
const toneStyle: Record<Tone, { bg: string; fg: string; icon: string }> = {
  info: { bg: color.infoSoft, fg: color.info, icon: 'ℹ' },
  success: { bg: color.keepSoft, fg: color.keep, icon: '✓' },
  warning: { bg: color.giveBackSoft, fg: color.giveBack, icon: '!' },
  danger: { bg: color.dangerSoft, fg: color.danger, icon: '✕' },
}

/** Status message. Read out by screen readers and prefixed with a symbol, not only a colour. */
export function Notice({ tone, children, action, testID }: {
  tone: Tone
  children: ReactNode
  action?: ReactNode
  testID?: string
}) {
  const palette = toneStyle[tone]
  return (
    <View
      testID={testID}
      style={[styles.notice, { backgroundColor: palette.bg, borderLeftColor: palette.fg }]}
      aria-live={tone === 'danger' || tone === 'warning' ? 'assertive' : 'polite'}
      role={tone === 'danger' ? 'alert' : 'status'}
    >
      <Text style={[styles.noticeIcon, { color: palette.fg }]} aria-hidden>
        {palette.icon}
      </Text>
      <View style={{ flex: 1, gap: space.sm }}>
        <Text style={[type.body, { color: color.ink }]}>{children}</Text>
        {action}
      </View>
    </View>
  )
}

export function Pill({ label, tone = 'neutral', style }: { label: string; tone?: 'neutral' | 'keep' | 'giveBack' | 'primary'; style?: StyleProp<TextStyle> }) {
  const tones = {
    neutral: { bg: color.surfaceMuted, fg: color.inkMuted, border: color.border },
    keep: { bg: color.keepSoft, fg: color.keep, border: color.keep },
    giveBack: { bg: color.giveBackSoft, fg: color.giveBack, border: color.giveBack },
    primary: { bg: color.primarySoft, fg: color.primary, border: color.primary },
  } as const
  const palette = tones[tone]
  return (
    <Text style={[styles.pill, { backgroundColor: palette.bg, color: palette.fg, borderColor: palette.border }, style]}>
      {label}
    </Text>
  )
}

export function Muted({ children, style, testID }: { children: ReactNode; style?: StyleProp<TextStyle>; testID?: string }) {
  return (
    <Text testID={testID} style={[type.small, styles.muted, style]}>
      {children}
    </Text>
  )
}

export function Body({ children, style, testID }: { children: ReactNode; style?: StyleProp<TextStyle>; testID?: string }) {
  return (
    <Text testID={testID} style={[type.body, { color: color.ink }, style]}>
      {children}
    </Text>
  )
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.row, style]}>{children}</View>
}

export const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    maxWidth: '100%',
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.md,
    borderWidth: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { ...type.bodyStrong, textAlign: 'center', flexShrink: 1 },
  buttonInactive: { opacity: 0.5 },
  focusRing: { outlineColor: color.focus, outlineWidth: 3, outlineStyle: 'solid', outlineOffset: 2 } as ViewStyle,
  chip: {
    minHeight: 44,
    minWidth: 56,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: color.borderStrong,
    backgroundColor: color.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: color.primary, borderColor: color.primary },
  chipText: { ...type.bodyStrong, color: color.ink },
  chipTextOn: { color: color.onPrimary },
  radio: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: color.border,
    backgroundColor: color.surface,
    minHeight: 48,
  },
  radioOn: { borderColor: color.primary, backgroundColor: color.primarySoft },
  radioDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: color.borderStrong },
  radioDotOn: { borderColor: color.primary, borderWidth: 6 },
  card: {
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.lg,
    gap: space.md,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  notice: {
    flexDirection: 'row',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    borderLeftWidth: 4,
  },
  noticeIcon: { ...type.bodyStrong, width: 18, textAlign: 'center' },
  pill: {
    ...type.small,
    fontWeight: '600',
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
    overflow: 'hidden',
    alignSelf: 'flex-start',
  },
  muted: { color: color.inkMuted },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
})
