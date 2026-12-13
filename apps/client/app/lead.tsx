import { Redirect } from 'expo-router'
import { View } from 'react-native'
import { useLeadOverview } from '../src/api/hooks'
import { AssignmentsCard, DemoResetCard, HistoryCard, OpenCoversCard } from '../src/features/lead'
import { describeError } from '../src/features/shared'
import { useI18n } from '../src/i18n/i18n'
import { useSession } from '../src/session'
import { AppShell, EnglishOnlyNote, SyncStatus, useIsWide } from '../src/ui/AppShell'
import { Button, Muted, Notice } from '../src/ui/components'
import { space } from '../src/ui/theme'

export default function LeadScreen() {
  const { ready, session } = useSession()
  const { t } = useI18n()
  const wide = useIsWide()
  const overview = useLeadOverview()

  if (ready && !session) return <Redirect href="/" />
  if (ready && session?.me.role === 'carer') return <Redirect href="/carer" />

  return (
    <AppShell>
      <EnglishOnlyNote />
      {overview.data ? (
        <SyncStatus updatedAt={overview.dataUpdatedAt} isError={overview.isError} onRetry={() => void overview.refetch()} />
      ) : null}
      {!overview.data && overview.isPending ? <Muted testID="loading">{t('status.loading')}</Muted> : null}
      {!overview.data && overview.isError ? (
        <Notice tone="danger" action={<Button label={t('status.retry')} variant="secondary" onPress={() => void overview.refetch()} />}>
          {`${t('status.loadFailed')} ${describeError(overview.error, t)}`}
        </Notice>
      ) : null}
      {overview.data ? (
        <View style={{ flexDirection: wide ? 'row' : 'column', gap: space.lg, alignItems: wide ? 'flex-start' : 'stretch' }}>
          <View style={{ flex: wide ? 6 : undefined, gap: space.lg }}>
            <AssignmentsCard overview={overview.data} />
            <OpenCoversCard overview={overview.data} />
          </View>
          <View style={{ flex: wide ? 5 : undefined, gap: space.lg }}>
            <HistoryCard />
            <DemoResetCard />
          </View>
        </View>
      ) : null}
    </AppShell>
  )
}
