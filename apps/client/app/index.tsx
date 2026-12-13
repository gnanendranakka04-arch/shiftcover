import { useMutation, useQuery } from '@tanstack/react-query'
import { Redirect, useRouter } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import type { DemoIdentity } from '@shiftcover/domain'
import { apiRequest } from '../src/api/client'
import { apiBaseUrl } from '../src/config'
import { useSession } from '../src/session'
import { AppShell, EnglishOnlyNote, useIsWide } from '../src/ui/AppShell'
import { Body, Button, Card, Muted, Notice, Pill } from '../src/ui/components'
import { color, radius, space, type } from '../src/ui/theme'

const HINTS: Record<string, string> = {
  ben: 'Start here. Ask Asha to cover rooms 14 and 16 during your break.',
  asha: 'Open in a second tab. Accept Ben’s request, then hand rooms back.',
  cara: 'Optional. Ask Asha to cover 16 and 18 to see overlapping cover.',
  dana: 'Edit regular rooms and read the unit’s history.',
  eli: 'Separate unit. Cannot see North Unit data.',
  faye: 'Lead of the separate unit. Sees only South Unit history.',
}

export default function Welcome() {
  const { ready, session, signIn } = useSession()
  const router = useRouter()
  const wide = useIsWide()
  const identities = useQuery({
    queryKey: ['demo-identities'],
    queryFn: async () => (await apiRequest<{ identities: DemoIdentity[] }>('GET', '/auth/demo-identities')).identities,
    enabled: ready && !session,
  })
  const signInMutation = useMutation({
    mutationFn: (staffId: string) => signIn(staffId),
    onSuccess: next => router.replace(next.me.role === 'lead' ? '/lead' : '/carer'),
  })

  if (ready && session) return <Redirect href={session.me.role === 'lead' ? '/lead' : '/carer'} />

  const order = ['ben', 'asha', 'cara', 'dana']
  const north = (identities.data?.filter(identity => identity.unitName.startsWith('North')) ?? []).sort(
    (a, b) => order.indexOf(a.id) - order.indexOf(b.id),
  )
  const other = identities.data?.filter(identity => !identity.unitName.startsWith('North')) ?? []

  const identityButton = (identity: DemoIdentity, prominent: boolean) => (
    <View key={identity.id} style={[styles.identity, prominent && identity.id === 'ben' && styles.identityStart, wide && styles.identityWide]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        <Text style={[type.title, { color: color.ink }]}>{identity.name}</Text>
        <Pill label={identity.role === 'lead' ? 'Shift lead' : 'Carer'} tone={identity.role === 'lead' ? 'primary' : 'neutral'} />
      </View>
      <Muted>
        {identity.unitName}
        {identity.regularRooms.length > 0 ? ` · regular rooms ${identity.regularRooms.join(', ')}` : ''}
      </Muted>
      <Body style={{ flexGrow: 1 }}>{HINTS[identity.id] ?? ''}</Body>
      <Button
        testID={`sign-in-${identity.id}`}
        label={`Continue as ${identity.name}`}
        variant={identity.id === 'ben' ? 'primary' : 'secondary'}
        busy={signInMutation.isPending && signInMutation.variables === identity.id}
        busyLabel="Signing in…"
        disabled={signInMutation.isPending}
        onPress={() => signInMutation.mutate(identity.id)}
      />
    </View>
  )

  return (
    <AppShell>
      <EnglishOnlyNote />
      <View style={styles.hero}>
        <Text role="heading" aria-level={2} style={[type.display, { color: color.ink }]}>
          Break cover that never drops a room
        </Text>
        <Body style={{ maxWidth: 720 }}>
          Asha normally gets alerts for rooms 12 and 14. Ben has 14 and 16. When Asha covers Ben’s break she has 12, 14
          and 16, with room 14 listed once. When Ben comes back, only 16 goes back: Asha still has 14 because it is her
          own room. ShiftCover works out every list from the reasons that apply now, so no current room is ever lost.
        </Body>
        <View style={styles.steps}>
          {[
            'Continue as Ben and ask Asha to cover.',
            'In a second browser tab, continue as Asha and accept.',
            'As Asha, prepare the handover: keep 12 and 14, give back 16.',
            'Back as Ben, confirm you are back.',
          ].map((step, index) => (
            <View key={step} style={styles.step}>
              <Text style={styles.stepNumber} aria-hidden>
                {index + 1}
              </Text>
              <Body style={{ flex: 1 }}>{step}</Body>
            </View>
          ))}
        </View>
      </View>

      {identities.isPending && ready ? <Muted>Loading demo identities…</Muted> : null}
      {identities.isError ? (
        <Notice
          tone="danger"
          testID="api-unreachable"
          action={<Button label="Try again" variant="secondary" onPress={() => void identities.refetch()} style={{ alignSelf: 'flex-start' }} />}
        >
          {`Cannot reach the ShiftCover API at ${apiBaseUrl()}. Start it with “npm run dev” and check that demo sign-in is enabled.`}
        </Notice>
      ) : null}
      {signInMutation.isError ? <Notice tone="danger">{signInMutation.error.message}</Notice> : null}

      {north.length > 0 ? (
        <Card title="North Unit (demo)" subtitle="Pick a fictional identity. Each browser tab keeps its own sign-in.">
          <View style={[styles.grid, wide && styles.gridWide]}>{north.map(identity => identityButton(identity, true))}</View>
        </Card>
      ) : null}
      {other.length > 0 ? (
        <Card title="South Unit (demo)" subtitle="A separate unit used to show that data never crosses units.">
          <View style={[styles.grid, wide && styles.gridWide]}>{other.map(identity => identityButton(identity, false))}</View>
        </Card>
      ) : null}

      <Muted style={{ textAlign: 'center' }}>
        Independent portfolio simulation. Fictional staff and rooms. No real alerts are sent and no health data is used.
      </Muted>
    </AppShell>
  )
}

const styles = StyleSheet.create({
  hero: { gap: space.md, paddingBottom: space.sm },
  steps: { gap: space.sm, marginTop: space.sm },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, maxWidth: 720 },
  stepNumber: {
    ...type.bodyStrong,
    width: 28,
    height: 28,
    lineHeight: 28,
    borderRadius: 14,
    textAlign: 'center',
    backgroundColor: color.primary,
    color: color.onPrimary,
  },
  grid: { gap: space.md },
  gridWide: { flexDirection: 'row', flexWrap: 'wrap' },
  identity: {
    gap: space.sm,
    padding: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surfaceMuted,
  },
  identityWide: { flexBasis: 260, flexGrow: 1 },
  identityStart: { borderColor: color.primary, borderWidth: 2, backgroundColor: color.primarySoft },
})
