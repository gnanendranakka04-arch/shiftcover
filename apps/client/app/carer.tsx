import { Redirect } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { useDashboard } from '../src/api/hooks'
import { BreakCard, CoveringCard, IncomingCard, RoomCheckCard, RoomsCard } from '../src/features/carer'
import { describeError } from '../src/features/shared'
import { useI18n } from '../src/i18n/i18n'
import { useSession } from '../src/session'
import { AppShell, SyncStatus, useIsWide } from '../src/ui/AppShell'
import { Button, Muted, Notice } from '../src/ui/components'
import { space } from '../src/ui/theme'

export default function CarerScreen() {
  const { ready, session } = useSession()
  const { t } = useI18n()
  const wide = useIsWide()
  const dashboard = useDashboard()
  const [openFor, setOpenFor] = useState<string | null>(null)
  const previewState = { openFor, setOpenFor }

  if (ready && !session) return <Redirect href="/" />
  if (ready && session?.me.role === 'lead') return <Redirect href="/lead" />

  return (
    <AppShell>
      {dashboard.data ? (
        <SyncStatus updatedAt={dashboard.dataUpdatedAt} isError={dashboard.isError} onRetry={() => void dashboard.refetch()} />
      ) : null}
      {!dashboard.data && dashboard.isPending ? <Muted testID="loading">{t('status.loading')}</Muted> : null}
      {!dashboard.data && dashboard.isError ? (
        <Notice
          tone="danger"
          testID="load-error"
          action={<Button label={t('status.retry')} variant="secondary" onPress={() => void dashboard.refetch()} style={{ alignSelf: 'flex-start' }} />}
        >
          {`${t('status.loadFailed')} ${describeError(dashboard.error, t)}`}
        </Notice>
      ) : null}
      {dashboard.data && wide ? (
        <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' }}>
          <View style={{ flex: 5, gap: space.lg }}>
            <RoomsCard dashboard={dashboard.data} />
            <RoomCheckCard />
          </View>
          <View style={{ flex: 6, gap: space.lg }}>
            <IncomingCard dashboard={dashboard.data} />
            <CoveringCard dashboard={dashboard.data} previewState={previewState} />
            <BreakCard dashboard={dashboard.data} />
          </View>
        </View>
      ) : null}
      {dashboard.data && !wide ? (
        // On a phone, anything waiting for an answer comes first.
        <View style={{ gap: space.lg }}>
          {dashboard.data.incoming.length > 0 ? <IncomingCard dashboard={dashboard.data} /> : null}
          <RoomsCard dashboard={dashboard.data} />
          <CoveringCard dashboard={dashboard.data} previewState={previewState} />
          <BreakCard dashboard={dashboard.data} />
          {dashboard.data.incoming.length === 0 ? <IncomingCard dashboard={dashboard.data} /> : null}
          <RoomCheckCard />
        </View>
      ) : null}
    </AppShell>
  )
}
