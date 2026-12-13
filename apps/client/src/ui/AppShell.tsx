import { onlineManager } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { STALE_AFTER_MS } from '../config'
import type { Language } from '../i18n/catalog'
import { formatTime, useI18n } from '../i18n/i18n'
import { useSession } from '../session'
import { Button, Muted, Notice, Pill, Row } from './components'
import { color, space, type, WIDE_BREAKPOINT } from './theme'

export function useIsWide(): boolean {
  return useWindowDimensions().width >= WIDE_BREAKPOINT
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(onlineManager.isOnline())
  useEffect(() => onlineManager.subscribe(setOnline), [])
  return online
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'te', label: 'తెలుగు' },
]

/** A radio group: the chosen language is announced as checked and marked with a tick, not only a colour. */
export function LanguageSwitch() {
  const { language, setLanguage, t } = useI18n()
  return (
    <View accessibilityLabel={t('app.language')} role="radiogroup" style={{ flexDirection: 'row', gap: space.xs }}>
      {LANGUAGES.map(option => (
        <Button
          key={option.id}
          testID={`lang-${option.id}`}
          label={option.label}
          checked={language === option.id}
          variant={language === option.id ? 'primary' : 'quiet'}
          onPress={() => setLanguage(option.id)}
          style={shell.langButton}
        />
      ))}
    </View>
  )
}

/** Shown on screens outside the handover flow, which are not translated, so the switch never looks broken. */
export function EnglishOnlyNote() {
  const { language, t } = useI18n()
  if (language === 'en') return null
  return (
    <Notice tone="info" testID="english-only">
      {t('app.englishOnly')}
    </Notice>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets()
  const { session, signOut } = useSession()
  const { t } = useI18n()
  const wide = useIsWide()
  return (
    <View style={[shell.root, { paddingTop: insets.top }]}>
      <View style={shell.header}>
        <View style={[shell.headerInner, !wide && shell.headerNarrow]}>
          <Row style={{ flexShrink: 1 }}>
            <Text style={shell.brand} role="heading" aria-level={1}>
              {t('app.name')}
            </Text>
            <Pill label={t('app.demo')} tone="primary" />
          </Row>
          <Row style={{ justifyContent: wide ? 'flex-end' : 'flex-start' }}>
            {session ? (
              <Text style={[type.small, { color: color.inkMuted }]} testID="signed-in-as">
                {t('app.signedInAs', { name: session.me.name })} · {t(session.me.role === 'lead' ? 'role.lead' : 'role.carer')}
              </Text>
            ) : null}
            <Row>
              <LanguageSwitch />
              {session ? (
                <Button testID="sign-out" label={t('app.signOut')} variant="secondary" onPress={() => void signOut()} style={shell.langButton} />
              ) : null}
            </Row>
          </Row>
        </View>
      </View>
      <ScrollView contentContainerStyle={[shell.content, { paddingBottom: insets.bottom + space.xxl }]}>
        <View style={shell.inner}>{children}</View>
      </ScrollView>
    </View>
  )
}

/** Loading, offline and out-of-date indicators for a polled query. */
export function SyncStatus({
  updatedAt,
  isError,
  onRetry,
}: {
  updatedAt: number
  isError: boolean
  onRetry: () => void
}) {
  const { t } = useI18n()
  const online = useOnline()
  const now = useNow(1000)
  const time = updatedAt ? formatTime(updatedAt) : '—'
  if (!online) return <Notice tone="warning" testID="offline-notice">{t('status.offline', { time })}</Notice>
  if (isError || (updatedAt && now - updatedAt > STALE_AFTER_MS)) {
    return (
      <Notice
        tone="warning"
        testID="stale-notice"
        action={<Button label={t('status.retry')} variant="secondary" onPress={onRetry} style={{ alignSelf: 'flex-start' }} />}
      >
        {t('status.stale', { time })}
      </Notice>
    )
  }
  return <Muted testID="updated-at">{t('status.updated', { time })}</Muted>
}

export const shell = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  header: { backgroundColor: color.surface, borderBottomWidth: 1, borderBottomColor: color.border },
  headerInner: {
    width: '100%',
    maxWidth: 1180,
    alignSelf: 'center',
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    flexWrap: 'wrap',
  },
  headerNarrow: { flexDirection: 'column', alignItems: 'flex-start' },
  brand: { ...type.title, color: color.primary, letterSpacing: -0.3 },
  langButton: { minHeight: 40, paddingVertical: space.xs, paddingHorizontal: space.md },
  content: { paddingHorizontal: space.lg, paddingTop: space.xl },
  inner: { width: '100%', maxWidth: 1180, alignSelf: 'center', gap: space.lg },
})
