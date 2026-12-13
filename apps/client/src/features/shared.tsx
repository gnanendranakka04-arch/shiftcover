import { StyleSheet, Text, View } from 'react-native'
import type { PreviewView, ReasonView } from '@shiftcover/domain'
import { ApiError, NetworkError, OfflineError } from '../api/client'
import { NotAppliedError } from '../api/hooks'
import type { MessageKey } from '../i18n/catalog'
import { useI18n } from '../i18n/i18n'
import { useIsWide } from '../ui/AppShell'
import { Muted, Pill } from '../ui/components'
import { color, radius, space, type } from '../ui/theme'

type T = (key: MessageKey, params?: Record<string, string | number>) => string

export function describeError(error: unknown, t: T): string {
  if (error instanceof OfflineError) return t('error.offline')
  if (error instanceof NotAppliedError) return t('error.notApplied')
  if (error instanceof NetworkError) return t('error.unknown')
  if (error instanceof ApiError) {
    if (error.code === 'ALREADY_DONE') return t('error.alreadyDone')
    if (error.code === 'STALE_PREVIEW') return t('preview.changed')
    return error.message
  }
  return error instanceof Error ? error.message : String(error)
}

/** True when retrying the same action with the same key is the right next step. */
export function isUncertain(error: unknown): boolean {
  return error instanceof NetworkError || error instanceof NotAppliedError
}

export function reasonText(reason: ReasonView, t: T): string {
  return reason.kind === 'regular' ? t('reason.regular') : t('reason.cover', { name: reason.requester.name })
}

/**
 * The Keep / Give back lists of a handover preview.
 * "coverer" speaks to the person handing rooms back; "requester" to the person returning.
 */
export function PreviewLists({ preview, perspective }: { preview: PreviewView; perspective: 'coverer' | 'requester' }) {
  const { t, list } = useI18n()
  const wide = useIsWide()
  const coverer = preview.coverer.name
  const keepReason = (reason: ReasonView) => {
    if (perspective === 'coverer') {
      return reason.kind === 'regular' ? t('preview.because.regular') : t('preview.because.cover', { name: reason.requester.name })
    }
    return reason.kind === 'regular'
      ? t('preview.because.theirRegular', { name: coverer })
      : t('preview.because.theirCover', { name: coverer, other: reason.requester.name })
  }
  const keepTitle = perspective === 'coverer' ? t('preview.keep') : t('preview.ownerKeep', { name: coverer })
  const giveTitle = perspective === 'coverer' ? t('preview.giveBack') : t('preview.ownerGiveBack', { name: coverer })

  return (
    <View style={[styles.columns, wide && styles.columnsWide]}>
      <View style={[styles.column, wide && styles.columnWide, { borderColor: color.keep }]} testID="preview-keep" accessibilityLabel={keepTitle}>
        <Pill label={`✓ ${keepTitle}`} tone="keep" />
        {preview.keep.length === 0 ? <Muted>{t('preview.nothing')}</Muted> : null}
        {preview.keep.map(entry => (
          <View key={entry.room} style={styles.previewRow} testID={`keep-${entry.room}`}>
            <Text style={[type.room, { color: color.ink, minWidth: 44 }]}>{entry.room}</Text>
            <Text style={[type.body, { color: color.ink, flex: 1 }]}>{list(entry.reasons.map(keepReason))}</Text>
          </View>
        ))}
      </View>
      <View style={[styles.column, wide && styles.columnWide, { borderColor: color.giveBack }]} testID="preview-give-back" accessibilityLabel={giveTitle}>
        <Pill label={`↩ ${giveTitle}`} tone="giveBack" />
        {preview.giveBack.length === 0 ? <Muted>{t('preview.nothing')}</Muted> : null}
        {preview.giveBack.map(room => (
          <View key={room} style={styles.previewRow} testID={`give-back-${room}`}>
            <Text style={[type.room, { color: color.ink, minWidth: 44 }]}>{room}</Text>
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  columns: { gap: space.md },
  columnsWide: { flexDirection: 'row' },
  columnWide: { flex: 1 },
  column: {
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 2,
    borderStyle: 'dashed',
    backgroundColor: color.surface,
  },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
})
