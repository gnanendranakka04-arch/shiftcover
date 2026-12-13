import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import type { CarerDashboard, CoverView, PreviewView } from '@shiftcover/domain'
import { ApiError } from '../api/client'
import { queryKeys, useAction, useFetchCover, useFrozenPreview, useRoomCheck } from '../api/hooks'
import { formatTime, useI18n } from '../i18n/i18n'
import { useSession } from '../session'
import { Body, Button, Card, Muted, Notice, RadioRow, Row, ToggleChip } from '../ui/components'
import { color, radius, space, type } from '../ui/theme'
import { PreviewLists, describeError, isUncertain, reasonText } from './shared'

type Message = {
  tone: 'success' | 'warning' | 'danger' | 'info'
  text: string
  retry?: () => void
  /** Hide the message once the server data no longer matches what it describes. */
  validWhile?: (dashboard: CarerDashboard) => boolean
} | null

function current(message: Message, dashboard: CarerDashboard): Message {
  return message && (!message.validWhile || message.validWhile(dashboard)) ? message : null
}

function useDashboardKey() {
  const { session } = useSession()
  return queryKeys.dashboard(session?.me.id ?? '')
}

function MessageView({ message, testID }: { message: Message; testID?: string }) {
  const { t } = useI18n()
  if (!message) return null
  return (
    <Notice
      tone={message.tone}
      testID={testID}
      action={
        message.retry ? (
          <Button label={t('error.checkAgain')} variant="secondary" onPress={message.retry} style={{ alignSelf: 'flex-start' }} />
        ) : undefined
      }
    >
      {message.text}
    </Notice>
  )
}

// ---------------------------------------------------------------- Rooms

export function RoomsCard({ dashboard }: { dashboard: CarerDashboard }) {
  const { t, roomList } = useI18n()
  const count = dashboard.rooms.length
  const away = dashboard.myCover && (dashboard.myCover.status === 'active' || dashboard.myCover.status === 'return_pending') ? dashboard.myCover : null
  return (
    <Card
      title={t('rooms.title')}
      subtitle={t('rooms.subtitle')}
      testID="rooms-card"
      right={<Text style={styles.count} testID="rooms-count">{count === 1 ? t('rooms.countOne') : t('rooms.count', { count })}</Text>}
    >
      {count === 0 ? <Muted>{t('rooms.empty')}</Muted> : null}
      {away ? (
        <Muted testID="rooms-away-note">{t('rooms.alsoCovered', { name: away.coverer.name, rooms: roomList(away.rooms) })}</Muted>
      ) : null}
      <View style={{ gap: space.sm }} role="list" testID="room-list">
        {dashboard.rooms.map(entry => {
          const reasons = entry.reasons.map(reason => reasonText(reason, t))
          return (
            <View
              key={entry.room}
              role="listitem"
              style={styles.roomRow}
              testID={`room-row-${entry.room}`}
              accessibilityLabel={`${t('rooms.room', { room: entry.room })}: ${reasons.join(', ')}`}
            >
              <Text style={[type.room, styles.roomNumber]}>{entry.room}</Text>
              <View style={{ flex: 1, gap: 2 }}>
                {entry.reasons.map((reason, index) => (
                  <Text
                    key={reason.kind === 'regular' ? 'regular' : reason.coverId}
                    style={[type.body, { color: reason.kind === 'regular' ? color.ink : color.primary }]}
                  >
                    {reason.kind === 'regular' ? '● ' : '↻ '}
                    {reasons[index]}
                  </Text>
                ))}
              </View>
            </View>
          )
        })}
      </View>
    </Card>
  )
}

// ---------------------------------------------------------------- Incoming requests

export function IncomingCard({ dashboard }: { dashboard: CarerDashboard }) {
  const { t } = useI18n()
  const [message, setMessage] = useState<Message>(null)
  return (
    <Card title={t('incoming.title')} testID="incoming-card">
      <MessageView message={current(message, dashboard)} testID="incoming-message" />
      {dashboard.incoming.length === 0 ? <Muted>{t('incoming.empty')}</Muted> : null}
      {dashboard.incoming.map(cover => (
        <IncomingItem key={cover.id} cover={cover} coveringCount={dashboard.covering.length} onMessage={setMessage} />
      ))}
    </Card>
  )
}

function IncomingItem({
  cover,
  coveringCount,
  onMessage,
}: {
  cover: CoverView
  coveringCount: number
  onMessage: (message: Message) => void
}) {
  const { t, roomList } = useI18n()
  const fetchCover = useFetchCover()
  const dashboardKey = useDashboardKey()
  const rooms = roomList(cover.rooms)
  const answerConfig = (answer: 'accept' | 'decline') => ({
    path: () => `/covers/${cover.id}/${answer}`,
    verify: async () => (await fetchCover(cover.id)).status === (answer === 'accept' ? 'active' : 'declined'),
    invalidate: [dashboardKey],
    onDone: () =>
      onMessage({
        tone: answer === 'accept' ? 'success' : 'info',
        text: answer === 'accept' ? t('incoming.accepted', { rooms, name: cover.requester.name }) : t('incoming.declined'),
        validWhile:
          answer === 'accept'
            ? dashboard => dashboard.covering.some(item => item.id === cover.id && item.status === 'active')
            : dashboard => !dashboard.incoming.some(item => item.id === cover.id) && dashboard.covering.length === coveringCount,
      }),
  })
  const accept = useAction<void, { cover: CoverView }>(answerConfig('accept'))
  const decline = useAction<void, { cover: CoverView }>(answerConfig('decline'))
  const busy = accept.isPending || decline.isPending
  const error = accept.error ?? decline.error
  const failed = accept.isError ? accept : decline.isError ? decline : null

  return (
    <View style={styles.item} testID={`incoming-${cover.requester.id}`}>
      <Body>{t('incoming.body', { name: cover.requester.name, rooms })}</Body>
      <Muted>{formatTime(cover.requestedAt)}</Muted>
      {error ? (
        <MessageView
          message={{
            tone: 'danger',
            text: describeError(error, t),
            retry: failed && isUncertain(error) ? () => failed.mutate() : undefined,
          }}
        />
      ) : null}
      <Row>
        <Button
          testID="accept-cover"
          label={t('incoming.accept')}
          busy={accept.isPending}
          busyLabel={t('status.sending')}
          disabled={busy}
          onPress={() => accept.mutate()}
        />
        <Button
          testID="decline-cover"
          label={t('incoming.decline')}
          variant="secondary"
          busy={decline.isPending}
          busyLabel={t('status.sending')}
          disabled={busy}
          onPress={() => decline.mutate()}
        />
      </Row>
    </View>
  )
}

// ---------------------------------------------------------------- Covering for others

/** Which handover preview is open. Kept by the screen so it survives a switch between phone and wide layouts. */
export type PreviewState = { openFor: string | null; setOpenFor: (coverId: string | null) => void }

export function CoveringCard({ dashboard, previewState }: { dashboard: CarerDashboard; previewState: PreviewState }) {
  const { t } = useI18n()
  if (dashboard.covering.length === 0) return null
  return (
    <Card title={t('covering.title')} testID="covering-card">
      {dashboard.covering.map(cover => (
        <CoveringItem key={cover.id} cover={cover} previewState={previewState} />
      ))}
    </Card>
  )
}

function CoveringItem({ cover, previewState }: { cover: CoverView; previewState: PreviewState }) {
  const { t, roomList } = useI18n()
  const queryClient = useQueryClient()
  const dashboardKey = useDashboardKey()
  const fetchCover = useFetchCover()
  const open = previewState.openFor === cover.id
  const setOpen = (next: boolean) => previewState.setOpenFor(next ? cover.id : null)
  const [message, setMessage] = useState<Message>(null)
  const preview = useFrozenPreview(open ? cover.id : null)
  const name = cover.requester.name

  const requestReturn = useAction<PreviewView, { cover: CoverView }>({
    path: () => `/covers/${cover.id}/request-return`,
    body: snapshot => ({ previewVersion: snapshot.version }),
    verify: async () => (await fetchCover(cover.id)).status !== 'active',
    invalidate: [dashboardKey],
    onDone: () => {
      setOpen(false)
      queryClient.removeQueries({ queryKey: queryKeys.preview(cover.id) })
      setMessage({ tone: 'success', text: t('preview.sent', { name }) })
    },
  })

  // A stale preview comes back with a fresh one: show it, and let the person decide again.
  useEffect(() => {
    const error = requestReturn.error
    if (error instanceof ApiError && error.code === 'STALE_PREVIEW' && error.body.preview) {
      queryClient.setQueryData(queryKeys.preview(cover.id), error.body.preview)
    }
  }, [requestReturn.error, queryClient, cover.id])

  const openPreview = () => {
    queryClient.removeQueries({ queryKey: queryKeys.preview(cover.id) })
    requestReturn.reset()
    setMessage(null)
    setOpen(true)
  }

  return (
    <View style={styles.item} testID={`covering-${cover.requester.id}`}>
      <Text style={[type.bodyStrong, { color: color.ink }]}>{t('covering.body', { name, rooms: roomList(cover.rooms) })}</Text>
      <Body testID="covering-status">
        {cover.status === 'return_pending'
          ? t('covering.waiting', { name })
          : t('covering.activeSince', { time: formatTime(cover.respondedAt ?? cover.requestedAt) })}
      </Body>
      <MessageView message={message} testID="covering-message" />

      {cover.status === 'active' && !open ? (
        <Button testID="prepare-handover" label={t('covering.prepare')} variant="secondary" onPress={openPreview} style={{ alignSelf: 'flex-start' }} />
      ) : null}

      {open ? (
        <View style={styles.previewBox} testID="handover-preview" accessibilityLabel={t('preview.title', { name })} role="region">
          <Text role="heading" aria-level={3} style={[type.heading, { color: color.ink }]}>
            {t('preview.title', { name })}
          </Text>
          {preview.isPending ? <Muted>{t('preview.loading')}</Muted> : null}
          {preview.isError ? (
            <Notice tone="danger" action={<Button label={t('status.retry')} variant="secondary" onPress={() => void preview.refetch()} />}>
              {describeError(preview.error, t)}
            </Notice>
          ) : null}
          {requestReturn.error ? (
            <MessageView
              testID="request-return-error"
              message={{
                tone: requestReturn.error instanceof ApiError && requestReturn.error.code === 'STALE_PREVIEW' ? 'warning' : 'danger',
                text: describeError(requestReturn.error, t),
                retry:
                  isUncertain(requestReturn.error) && requestReturn.variables
                    ? () => requestReturn.mutate(requestReturn.variables)
                    : undefined,
              }}
            />
          ) : null}
          {preview.data ? (
            <>
              <PreviewLists preview={preview.data} perspective="coverer" />
              <Muted>{t('preview.readOnly', { name })}</Muted>
              <Row>
                <Button
                  testID="request-return"
                  label={t('preview.request', { name })}
                  busy={requestReturn.isPending}
                  busyLabel={t('status.sending')}
                  onPress={() => preview.data && requestReturn.mutate(preview.data)}
                />
                <Button label={t('preview.close')} variant="quiet" onPress={() => setOpen(false)} disabled={requestReturn.isPending} />
              </Row>
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

// ---------------------------------------------------------------- Your break

const OPEN = new Set(['requested', 'active', 'return_pending'])

export function BreakCard({ dashboard }: { dashboard: CarerDashboard }) {
  const { t, roomList } = useI18n()
  const [message, setMessage] = useState<Message>(null)
  const latest = dashboard.myCover
  const open = latest && OPEN.has(latest.status) ? latest : null
  const visible = current(message, dashboard)

  return (
    <Card title={t('break.title')} testID="break-card">
      <MessageView message={visible} testID="break-message" />
      {open?.status === 'requested' ? (
        <Body testID="break-status">{t('break.requested', { name: open.coverer.name, rooms: roomList(open.rooms) })}</Body>
      ) : null}
      {open?.status === 'active' ? (
        <Body testID="break-status">{t('break.active', { name: open.coverer.name, rooms: roomList(open.rooms) })}</Body>
      ) : null}
      {open?.status === 'return_pending' ? <ConfirmReturn cover={open} onMessage={setMessage} /> : null}
      {!open ? (
        <>
          {latest?.status === 'declined' && !visible ? (
            <Notice tone="info" testID="break-declined">
              {t('break.declined', { name: latest.coverer.name, time: formatTime(latest.respondedAt ?? latest.requestedAt) })}
            </Notice>
          ) : null}
          {latest?.status === 'ended' && !visible ? <Muted>{t('break.ended', { time: formatTime(latest.endedAt ?? '') })}</Muted> : null}
          <AskForCover dashboard={dashboard} onMessage={setMessage} />
        </>
      ) : null}
    </Card>
  )
}

function ConfirmReturn({ cover, onMessage }: { cover: CoverView; onMessage: (message: Message) => void }) {
  const { t, roomList } = useI18n()
  const queryClient = useQueryClient()
  const dashboardKey = useDashboardKey()
  const fetchCover = useFetchCover()
  const preview = useFrozenPreview(cover.id)
  const name = cover.coverer.name

  const confirm = useAction<PreviewView, { cover: CoverView; covererRooms: number[] }>({
    path: () => `/covers/${cover.id}/confirm-return`,
    body: snapshot => ({ previewVersion: snapshot.version }),
    verify: async () => (await fetchCover(cover.id)).status === 'ended',
    invalidate: [dashboardKey],
    onDone: (result, snapshot) => {
      // The cached preview is left alone: removing it while this panel is still mounted would
      // trigger a pointless re-fetch for a cover that has just ended.
      const text = result.verifiedAfterLoss
        ? t('break.confirmedVerified')
        : snapshot.giveBack.length > 0
          ? t('break.confirmed', { name, rooms: roomList(snapshot.giveBack) })
          : t('break.confirmedNothing', { name })
      onMessage({
        tone: 'success',
        text,
        validWhile: dashboard => dashboard.myCover?.id === cover.id && dashboard.myCover.status === 'ended',
      })
    },
  })

  useEffect(() => {
    const error = confirm.error
    if (error instanceof ApiError && error.code === 'STALE_PREVIEW' && error.body.preview) {
      queryClient.setQueryData(queryKeys.preview(cover.id), error.body.preview)
    }
  }, [confirm.error, queryClient, cover.id])

  return (
    <View style={{ gap: space.md }} testID="confirm-return-panel">
      <Body testID="break-status">{t('break.returnPending', { name })}</Body>
      {preview.isPending ? <Muted>{t('preview.loading')}</Muted> : null}
      {preview.isError ? (
        <Notice tone="danger" action={<Button label={t('status.retry')} variant="secondary" onPress={() => void preview.refetch()} />}>
          {describeError(preview.error, t)}
        </Notice>
      ) : null}
      {confirm.error ? (
        <MessageView
          testID="confirm-error"
          message={{
            tone: confirm.error instanceof ApiError && confirm.error.code === 'STALE_PREVIEW' ? 'warning' : 'danger',
            text: describeError(confirm.error, t),
            retry: isUncertain(confirm.error) && confirm.variables ? () => confirm.mutate(confirm.variables) : undefined,
          }}
        />
      ) : null}
      {preview.data ? (
        <>
          <PreviewLists preview={preview.data} perspective="requester" />
          <Muted>{t('break.confirmHint')}</Muted>
          <Button
            testID="confirm-return"
            label={t('break.confirm')}
            busy={confirm.isPending}
            busyLabel={t('status.sending')}
            onPress={() => preview.data && confirm.mutate(preview.data)}
            style={{ alignSelf: 'flex-start' }}
          />
        </>
      ) : null}
    </View>
  )
}

function AskForCover({ dashboard, onMessage }: { dashboard: CarerDashboard; onMessage: (message: Message) => void }) {
  const { t, list } = useI18n()
  const dashboardKey = useDashboardKey()
  const [covererId, setCovererId] = useState<string | null>(null)
  const [rooms, setRooms] = useState<number[]>(dashboard.regularRooms)
  const [problem, setProblem] = useState<string | null>(null)

  // Follow the server's regular rooms if a lead changes them while the form is untouched.
  const regularKey = dashboard.regularRooms.join(',')
  useEffect(() => {
    setRooms(regularKey ? regularKey.split(',').map(Number) : [])
  }, [regularKey])

  const create = useAction<{ covererId: string; rooms: number[] }, { cover: CoverView }>({
    path: () => '/covers',
    body: vars => vars,
    invalidate: [dashboardKey],
    onDone: (result, vars) => {
      const coverer = dashboard.colleagues.find(colleague => colleague.id === vars.covererId)
      const id = result.data?.cover.id
      onMessage({
        tone: 'success',
        text: t('break.sent', { name: coverer?.name ?? '' }),
        validWhile: next => id !== undefined && next.myCover?.id === id && next.myCover.status === 'requested',
      })
      setCovererId(null)
    },
  })

  if (dashboard.covering.length > 0) return <Muted>{t('break.coveringOthers')}</Muted>
  if (dashboard.regularRooms.length === 0) return <Muted>{t('break.noRooms')}</Muted>

  const submit = () => {
    if (!covererId) return setProblem(t('break.pickColleague'))
    if (rooms.length === 0) return setProblem(t('break.pickRooms'))
    setProblem(null)
    onMessage(null)
    create.mutate({ covererId, rooms: [...rooms].sort((a, b) => a - b) })
  }

  return (
    <View style={{ gap: space.md }} testID="ask-cover-form">
      <Text style={[type.bodyStrong, { color: color.ink }]}>{t('break.ask')}</Text>
      <View style={{ gap: space.sm }} role="radiogroup" accessibilityLabel={t('break.colleague')}>
        <Muted>{t('break.colleague')}</Muted>
        {dashboard.colleagues.map(colleague => (
          <RadioRow
            key={colleague.id}
            testID={`colleague-${colleague.id}`}
            label={colleague.name}
            detail={colleague.available ? list(colleague.regularRooms) : t('break.unavailable')}
            selected={covererId === colleague.id}
            disabled={!colleague.available}
            onSelect={() => setCovererId(colleague.id)}
          />
        ))}
      </View>
      <View style={{ gap: space.sm }} role="group" accessibilityLabel={t('break.rooms')}>
        <Muted>{t('break.rooms')}</Muted>
        <Row>
          {dashboard.regularRooms.map(room => (
            <ToggleChip
              key={room}
              testID={`ask-room-${room}`}
              label={String(room)}
              accessibilityLabel={t('rooms.room', { room })}
              checked={rooms.includes(room)}
              onToggle={() => setRooms(current => (current.includes(room) ? current.filter(r => r !== room) : [...current, room]))}
            />
          ))}
        </Row>
      </View>
      {problem ? <Notice tone="warning">{problem}</Notice> : null}
      {create.error ? (
        <MessageView
          message={{
            tone: 'danger',
            text: describeError(create.error, t),
            retry: isUncertain(create.error) && create.variables ? () => create.mutate(create.variables) : undefined,
          }}
        />
      ) : null}
      <Button
        testID="send-request"
        label={t('break.send')}
        busy={create.isPending}
        busyLabel={t('status.sending')}
        onPress={submit}
        style={{ alignSelf: 'flex-start' }}
      />
    </View>
  )
}

// ---------------------------------------------------------------- Check a room

export function RoomCheckCard() {
  const { t, list } = useI18n()
  const [text, setText] = useState('')
  const [focused, setFocused] = useState(false)
  const [check, setCheck] = useState<{ room: number; nonce: number } | null>(null)
  const [invalid, setInvalid] = useState(false)
  const result = useRoomCheck(check)

  const submit = () => {
    const room = Number(text.trim())
    if (!Number.isInteger(room) || room < 1 || room > 9999) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    setCheck({ room, nonce: Date.now() })
  }

  return (
    <Card title={t('check.title')} subtitle={t('check.help')} testID="room-check-card">
      <Row style={{ alignItems: 'flex-end' }}>
        <View style={{ gap: space.xs }}>
          <Text nativeID="room-check-label" style={[type.small, { color: color.inkMuted }]}>
            {t('check.label')}
          </Text>
          <TextInput
            testID="room-check-input"
            accessibilityLabel={t('check.label')}
            aria-labelledby="room-check-label"
            inputMode="numeric"
            keyboardType="number-pad"
            value={text}
            onChangeText={setText}
            onSubmitEditing={submit}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={t('check.placeholder')}
            placeholderTextColor={color.inkMuted}
            maxLength={4}
            style={[styles.input, focused && styles.inputFocused]}
          />
        </View>
        <Button testID="room-check-button" label={t('check.button')} onPress={submit} busy={result.isFetching} busyLabel={t('status.sending')} />
      </Row>
      <View aria-live="polite" testID="room-check-result">
        {invalid ? <Notice tone="warning">{t('check.invalid')}</Notice> : null}
        {!invalid && result.isError ? <Notice tone="danger">{describeError(result.error, t)}</Notice> : null}
        {!invalid && result.data && !result.isFetching ? (
          <Notice tone={result.data.receives ? 'success' : 'info'}>
            {result.data.receives ? t('check.yes', { room: result.data.room }) : t('check.no', { room: result.data.room })}
            {result.data.receives ? ` ${t('check.because', { reasons: list(result.data.reasons.map(reason => reasonText(reason, t))) })}` : ''}
            {` ${t('check.checkedAt', { time: formatTime(result.dataUpdatedAt) })}`}
          </Notice>
        ) : null}
      </View>
    </Card>
  )
}

const styles = StyleSheet.create({
  count: { ...type.bodyStrong, color: color.primary },
  roomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: color.surfaceMuted,
    borderWidth: 1,
    borderColor: color.border,
  },
  roomNumber: { color: color.ink, minWidth: 48, textAlign: 'center' },
  item: {
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surfaceMuted,
  },
  previewBox: {
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.borderStrong,
    backgroundColor: color.canvas,
  },
  input: {
    ...type.body,
    minHeight: 48,
    width: 120,
    paddingHorizontal: space.md,
    borderWidth: 2,
    borderColor: color.borderStrong,
    borderRadius: radius.md,
    backgroundColor: color.surface,
    color: color.ink,
  },
  inputFocused: { borderColor: color.focus, outlineColor: color.focus, outlineWidth: 2, outlineStyle: 'solid' } as object,
})
