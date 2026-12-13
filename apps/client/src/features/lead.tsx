import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { AuditEntry, LeadCarerView, LeadOverview } from '@shiftcover/domain'
import { queryKeys, useAction, useAudit } from '../api/hooks'
import { formatTime, useI18n } from '../i18n/i18n'
import { useSession } from '../session'
import { Body, Button, Card, Muted, Notice, Row, ToggleChip } from '../ui/components'
import { color, radius, space, type } from '../ui/theme'
import { describeError, isUncertain } from './shared'

const STATUS_TEXT: Record<string, string> = {
  requested: 'Waiting for an answer',
  active: 'Active',
  return_pending: 'Waiting for the returning colleague to confirm',
}

function rooms(value: unknown): string {
  return Array.isArray(value) && value.length > 0 ? value.join(', ') : 'none'
}

/** "room 16", "rooms 14, 16" or "no rooms". */
function roomPhrase(value: unknown): string {
  if (!Array.isArray(value) || value.length === 0) return 'no rooms'
  return `${value.length === 1 ? 'room' : 'rooms'} ${value.join(', ')}`
}

/** One plain-language line per audit event. */
export function auditSentence(entry: AuditEntry): string {
  const actor = entry.actor.name
  const subject = entry.subject?.name ?? 'a colleague'
  const d = entry.details
  switch (entry.event) {
    case 'cover.requested':
      return `${actor} asked ${subject} to cover ${roomPhrase(d.rooms)}.`
    case 'cover.accepted':
      return `${actor} accepted cover for ${subject}: ${roomPhrase(d.rooms)}.`
    case 'cover.declined':
      return `${actor} declined ${subject}'s request.`
    case 'cover.return_requested':
      return `${actor} asked ${subject} to take rooms back. Keeps ${rooms(d.keep)}; gives back ${rooms(d.giveBack)}.`
    case 'cover.return_confirmed':
      return `${actor} confirmed the return. ${subject} kept ${rooms(d.keep)}; gave back ${rooms(d.giveBack)}.`
    case 'assignments.updated':
      return `${actor} changed ${subject}'s regular rooms from ${rooms(d.before)} to ${rooms(d.after)}.`
    case 'demo.reset':
      return `${actor} reset the demo data.`
  }
}

export function AssignmentsCard({ overview }: { overview: LeadOverview }) {
  return (
    <Card
      title="Regular room assignments"
      subtitle="Changing regular rooms never touches active cover. A carer keeps covered rooms until the cover ends."
      testID="assignments-card"
    >
      {overview.carers.map(carer => (
        <CarerAssignments key={carer.staff.id} carer={carer} unitRooms={overview.unitRooms} />
      ))}
    </Card>
  )
}

function CarerAssignments({ carer, unitRooms }: { carer: LeadCarerView; unitRooms: number[] }) {
  const { t, list } = useI18n()
  const { session } = useSession()
  const meId = session?.me.id ?? ''
  const [draft, setDraft] = useState<number[] | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const current = draft ?? carer.regularRooms
  const dirty = draft !== null && draft.join(',') !== carer.regularRooms.join(',')

  const save = useAction<number[], { regularRooms: number[]; changed: boolean }>({
    method: 'PUT',
    path: () => `/lead/staff/${carer.staff.id}/regular-rooms`,
    body: next => ({ rooms: next }),
    invalidate: [queryKeys.lead(meId), queryKeys.audit(meId)],
    onDone: (_result, next) => {
      setDraft(null)
      setSaved(`Saved. ${carer.staff.name}'s regular rooms are now ${next.length ? next.join(', ') : 'none'}.`)
    },
  })

  const toggle = (room: number) => {
    setSaved(null)
    setDraft(previous => {
      const base = previous ?? carer.regularRooms
      return base.includes(room) ? base.filter(r => r !== room) : [...base, room].sort((a, b) => a - b)
    })
  }

  return (
    <View style={styles.carer} testID={`assign-${carer.staff.id}`}>
      <Text style={[type.bodyStrong, { color: color.ink }]}>{carer.staff.name}</Text>
      <Muted testID={`alerts-${carer.staff.id}`}>
        {carer.rooms.length === 0
          ? 'Receives no alerts right now.'
          : `Alerts now: ${carer.rooms
              .map(entry => `${entry.room} (${list(entry.reasons.map(reason => (reason.kind === 'regular' ? 'regular' : `covering for ${reason.requester.name}`)))})`)
              .join(', ')}`}
      </Muted>
      <Row>
        {unitRooms.map(room => (
          <ToggleChip
            key={room}
            testID={`assign-${carer.staff.id}-${room}`}
            label={String(room)}
            accessibilityLabel={`${carer.staff.name}: regular room ${room}`}
            checked={current.includes(room)}
            onToggle={() => toggle(room)}
            disabled={save.isPending}
          />
        ))}
      </Row>
      {save.error ? (
        <Notice
          tone="danger"
          action={
            isUncertain(save.error) && save.variables ? (
              <Button label={t('error.checkAgain')} variant="secondary" onPress={() => save.mutate(save.variables)} />
            ) : undefined
          }
        >
          {describeError(save.error, t)}
        </Notice>
      ) : null}
      {saved ? <Notice tone="success">{saved}</Notice> : null}
      {dirty ? (
        <Row>
          <Button
            testID={`save-${carer.staff.id}`}
            label={`Save ${carer.staff.name}'s rooms`}
            busy={save.isPending}
            busyLabel="Saving…"
            onPress={() => save.mutate(current)}
          />
          <Button label="Undo changes" variant="quiet" onPress={() => setDraft(null)} disabled={save.isPending} />
        </Row>
      ) : null}
    </View>
  )
}

export function OpenCoversCard({ overview }: { overview: LeadOverview }) {
  return (
    <Card title="Open cover" testID="open-covers-card">
      {overview.openCovers.length === 0 ? <Muted>No open cover requests.</Muted> : null}
      {overview.openCovers.map(cover => (
        <View key={cover.id} style={styles.carer}>
          <Body>
            {cover.coverer.name} for {cover.requester.name}: {roomPhrase(cover.rooms)}
          </Body>
          <Muted>Status: {STATUS_TEXT[cover.status] ?? cover.status}</Muted>
        </View>
      ))}
    </Card>
  )
}

export function HistoryCard() {
  const audit = useAudit()
  return (
    <Card title="History" subtitle="Every change in this unit, newest first. Saved in the same transaction as the change." testID="history-card">
      {audit.isPending ? <Muted>Loading history…</Muted> : null}
      {audit.isError && !audit.data ? (
        <Notice tone="danger" action={<Button label="Try again" variant="secondary" onPress={() => void audit.refetch()} />}>
          Could not load the history.
        </Notice>
      ) : null}
      {audit.data?.length === 0 ? <Muted>Nothing has happened yet.</Muted> : null}
      <View role="list" style={{ gap: space.xs }} testID="history-list">
        {audit.data?.map(entry => (
          <View key={entry.id} role="listitem" style={styles.historyRow} testID={`history-${entry.event}`}>
            <Text style={[type.small, styles.historyTime]}>{formatTime(entry.at)}</Text>
            <Text style={[type.small, { color: color.ink, flex: 1 }]}>{auditSentence(entry)}</Text>
          </View>
        ))}
      </View>
    </Card>
  )
}

export function DemoResetCard() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const [done, setDone] = useState(false)
  const reset = useAction<void, void>({
    path: () => '/demo/reset',
    invalidate: [],
    onDone: () => {
      setConfirming(false)
      setDone(true)
      void queryClient.invalidateQueries()
    },
  })
  return (
    <Card title="Demo controls" subtitle="Local demo only. Restores the seeded rooms and clears cover and history." testID="demo-card">
      {done ? <Notice tone="success">Demo data reset.</Notice> : null}
      {reset.error ? <Notice tone="danger">{describeError(reset.error, t)}</Notice> : null}
      {confirming ? (
        <Row>
          <Button testID="reset-confirm" label="Yes, reset the demo" variant="danger" busy={reset.isPending} busyLabel="Resetting…" onPress={() => reset.mutate()} />
          <Button label="Keep current data" variant="quiet" onPress={() => setConfirming(false)} />
        </Row>
      ) : (
        <Button
          testID="reset-demo"
          label="Reset demo data"
          variant="secondary"
          onPress={() => {
            setDone(false)
            setConfirming(true)
          }}
          style={{ alignSelf: 'flex-start' }}
        />
      )}
    </Card>
  )
}

const styles = StyleSheet.create({
  carer: {
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surfaceMuted,
  },
  historyRow: {
    flexDirection: 'row',
    gap: space.md,
    paddingVertical: space.xs,
    borderBottomWidth: 1,
    borderBottomColor: color.border,
  },
  historyTime: { color: color.inkMuted, width: 76, fontVariant: ['tabular-nums'] },
})
