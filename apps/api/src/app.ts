import cors from '@fastify/cors'
import { and, eq, inArray, sql } from 'drizzle-orm'
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify'
import type { z } from 'zod'
import {
  COVERING_STATUSES,
  explainRoom,
  type CarerDashboard,
  type DemoIdentity,
  type LeadOverview,
  type RoomCheck,
  type SessionResponse,
} from '@shiftcover/domain'
import type { Config } from './config.ts'
import type { Db, Tx } from './db/client.ts'
import { coverPeriods, staff, units } from './db/schema.ts'
import { DEMO_STAFF, resetDemoData } from './db/seed.ts'
import { HttpError, badRequest, notFound } from './errors.ts'
import { authenticate, createSession, revokeSession, toMe, type Actor } from './services/auth.ts'
import { confirmReturn, createCover, getPreview, requestReturn, respondToCover, writeAudit } from './services/covers.ts'
import { runIdempotent, type StoredResult } from './services/idempotency.ts'
import {
  leadCarerViews,
  loadAudit,
  loadUnitCarers,
  loadUnitRooms,
  openCoversInUnit,
  requireLead,
  setRegularRooms,
} from './services/lead.ts'
import { currentRoomViews, loadCarerState, loadCoverViews, toRoomViews } from './services/state.ts'
import {
  AuditQuery,
  CoverIdParam,
  CreateCoverBody,
  DemoSignInBody,
  EmptyBody,
  IdempotencyKey,
  PreviewVersionBody,
  RegularRoomsBody,
  RoomParam,
  StaffIdParam,
} from './validation.ts'

declare module 'fastify' {
  interface FastifyRequest {
    actor: Actor | null
  }
}

function actorOf(request: FastifyRequest): Actor {
  if (!request.actor) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
  return request.actor
}

type Out<T extends z.ZodType> = z.output<T>

export async function buildApp(config: Config, db: Db): Promise<FastifyInstance> {
  const app = Fastify({
    bodyLimit: 16 * 1024,
    logger:
      config.logLevel === 'silent'
        ? false
        : {
            level: config.logLevel,
            // Never write session tokens or cookies to logs.
            redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
          },
  })

  // Validate params, query and body with Zod schemas declared on each route.
  app.setValidatorCompiler(({ schema }) => data => {
    const result = (schema as z.ZodType).safeParse(data)
    if (result.success) return { value: result.data }
    return { error: new Error(result.error.issues.map(issue => issue.message).join(' ')) }
  })

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) return reply.status(error.statusCode).send(error.toBody())
    const err = error as { validation?: unknown; statusCode?: number; message?: string; code?: string }
    if (err.validation || (err.statusCode && err.statusCode >= 400 && err.statusCode < 500)) {
      return reply.status(err.statusCode ?? 400).send({ error: { code: 'BAD_REQUEST', message: err.message ?? 'Bad request.' } })
    }
    // Postgres unique violation: a concurrent request won a race this one lost.
    if (err.code === '23505') {
      return reply.status(409).send({ error: { code: 'INVALID_TRANSITION', message: 'Someone else changed this first. Refresh and try again.' } })
    }
    request.log.error({ err: error }, 'Unhandled error')
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Something went wrong on the server. Nothing was changed.' } })
  })

  await app.register(cors, {
    origin: config.corsOrigins,
    methods: ['GET', 'POST', 'PUT'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
    exposedHeaders: ['Idempotent-Replayed'],
    maxAge: 600,
  })

  app.decorateRequest('actor', null)

  /** Runs a state change in one transaction with database-backed idempotency. */
  async function idempotent(
    request: FastifyRequest,
    reply: FastifyReply,
    route: string,
    work: (tx: Tx, actor: Actor) => Promise<StoredResult>,
  ) {
    const actor = actorOf(request)
    const key = IdempotencyKey.safeParse(request.headers['idempotency-key'])
    if (!key.success) throw badRequest('Send an Idempotency-Key header with each change so retries are safe.')
    const result = await runIdempotent(
      db,
      { actorId: actor.id, key: key.data, route, payload: { params: request.params, body: request.body ?? null } },
      tx => work(tx, actor),
    )
    if (result.replayed) void reply.header('Idempotent-Replayed', 'true')
    return reply.status(result.statusCode).send(result.body)
  }

  // ---------- Public routes ----------

  app.get('/health', async (_request, reply) => {
    try {
      await db.execute(sql`select 1`)
      return { status: 'ok', database: 'ok', time: new Date().toISOString() }
    } catch {
      return reply.status(503).send({ status: 'unavailable', database: 'unreachable' })
    }
  })

  const demoIds = DEMO_STAFF.map(person => person.id)
  function requireDemo(): void {
    if (!config.demoSignIn) throw new HttpError(404, 'DEMO_DISABLED', 'Demo sign-in is only available in local development and tests.')
  }

  app.get('/auth/demo-identities', async (): Promise<{ identities: DemoIdentity[] }> => {
    requireDemo()
    const rows = await db
      .select({ id: staff.id, name: staff.name, role: staff.role, unitName: units.name, unitId: units.id })
      .from(staff)
      .innerJoin(units, eq(units.id, staff.unitId))
      .where(inArray(staff.id, demoIds))
    const identities = await Promise.all(
      rows.map(async row => ({
        id: row.id,
        name: row.name,
        role: row.role as DemoIdentity['role'],
        unitName: row.unitName,
        regularRooms: (await loadCarerState(db, row.id)).regular,
      })),
    )
    identities.sort((a, b) => demoIds.indexOf(a.id as never) - demoIds.indexOf(b.id as never))
    return { identities }
  })

  app.post<{ Body: Out<typeof DemoSignInBody> }>(
    '/auth/demo-sign-in',
    { schema: { body: DemoSignInBody } },
    async (request, reply): Promise<SessionResponse> => {
      requireDemo()
      const { staffId } = request.body
      if (!demoIds.includes(staffId as never)) throw notFound('Unknown demo identity.')
      const [row] = await db
        .select({ id: staff.id, name: staff.name, role: staff.role, unitId: units.id, unitName: units.name })
        .from(staff)
        .innerJoin(units, eq(units.id, staff.unitId))
        .where(eq(staff.id, staffId))
      if (!row) throw notFound('Unknown demo identity. Run npm run db:seed.')
      const session = await createSession(db, row.id, config.sessionTtlMs)
      void reply.status(201)
      return {
        token: session.token,
        expiresAt: session.expiresAt.toISOString(),
        me: toMe({ ...row, role: row.role as Actor['role'] }),
      }
    },
  )

  // ---------- Signed-in routes ----------

  await app.register(async scope => {
    // Runs before body parsing, so an unauthenticated request never reaches validation or handlers.
    scope.addHook('onRequest', async request => {
      request.actor = await authenticate(db, request)
    })

    scope.post('/auth/sign-out', async (request, reply) => {
      await revokeSession(db, actorOf(request).tokenHash)
      return reply.status(204).send()
    })

    scope.get('/me', async request => ({ me: toMe(actorOf(request)) }))

    scope.get('/me/dashboard', async (request): Promise<CarerDashboard> => {
      const actor = actorOf(request)
      // One consistent snapshot for the whole screen.
      return db.transaction(
        async tx => {
          const state = await loadCarerState(tx, actor.id)
          const carers = (await loadUnitCarers(tx, actor.unitId)).filter(carer => carer.id !== actor.id)
          const onBreak = await tx
            .select({ id: coverPeriods.requesterId })
            .from(coverPeriods)
            .where(and(eq(coverPeriods.unitId, actor.unitId), inArray(coverPeriods.status, [...COVERING_STATUSES])))
          const away = new Set(onBreak.map(row => row.id))
          // Sequential on purpose: a transaction is one connection, which runs one query at a time.
          const colleagues = []
          for (const carer of carers) {
            colleagues.push({
              ...carer,
              regularRooms: (await loadCarerState(tx, carer.id)).regular,
              available: !away.has(carer.id),
            })
          }
          const [myCover] = await loadCoverViews(tx, eq(coverPeriods.requesterId, actor.id), 1)
          return {
            me: toMe(actor),
            regularRooms: state.regular,
            rooms: currentRoomViews(state),
            colleagues,
            incoming: await loadCoverViews(tx, and(eq(coverPeriods.covererId, actor.id), eq(coverPeriods.status, 'requested'))),
            covering: await loadCoverViews(
              tx,
              and(eq(coverPeriods.covererId, actor.id), inArray(coverPeriods.status, [...COVERING_STATUSES])),
            ),
            myCover: myCover ?? null,
            serverTime: new Date().toISOString(),
          }
        },
        { isolationLevel: 'repeatable read', accessMode: 'read only' },
      )
    })

    scope.get<{ Params: Out<typeof RoomParam> }>(
      '/rooms/:room/check',
      { schema: { params: RoomParam } },
      async (request): Promise<RoomCheck> => {
        const actor = actorOf(request)
        const room = request.params.room
        const unitRooms = await loadUnitRooms(db, actor.unitId)
        if (!unitRooms.includes(room)) throw notFound(`Room ${room} is not part of ${actor.unitName}.`)
        const state = await loadCarerState(db, actor.id)
        const result = explainRoom(room, state.regular, state.covers)
        const [view] = toRoomViews([{ room, reasons: result.reasons }], state.covers)
        return { room, receives: result.receives, reasons: view?.reasons ?? [] }
      },
    )

    scope.get<{ Params: Out<typeof CoverIdParam> }>(
      '/covers/:coverId',
      { schema: { params: CoverIdParam } },
      async request => {
        const actor = actorOf(request)
        const [cover] = await loadCoverViews(
          db,
          and(eq(coverPeriods.id, request.params.coverId), eq(coverPeriods.unitId, actor.unitId)),
          1,
        )
        if (!cover) throw notFound('That cover request was not found in your unit.')
        return { cover }
      },
    )

    scope.post<{ Body: Out<typeof CreateCoverBody> }>(
      '/covers',
      { schema: { body: CreateCoverBody } },
      (request, reply) =>
        idempotent(request, reply, 'POST /covers', async (tx, actor) => ({
          statusCode: 201,
          body: { cover: await createCover(tx, actor, request.body) },
        })),
    )

    for (const answer of ['accept', 'decline'] as const) {
      scope.post<{ Params: Out<typeof CoverIdParam> }>(
        `/covers/:coverId/${answer}`,
        { schema: { params: CoverIdParam, body: EmptyBody } },
        (request, reply) =>
          idempotent(request, reply, `POST /covers/:coverId/${answer}`, async (tx, actor) => ({
            statusCode: 200,
            body: { cover: await respondToCover(tx, actor, request.params.coverId, answer) },
          })),
      )
    }

    scope.get<{ Params: Out<typeof CoverIdParam> }>(
      '/covers/:coverId/handover-preview',
      { schema: { params: CoverIdParam } },
      async request => ({ preview: await getPreview(db, actorOf(request), request.params.coverId) }),
    )

    scope.post<{ Params: Out<typeof CoverIdParam>; Body: Out<typeof PreviewVersionBody> }>(
      '/covers/:coverId/request-return',
      { schema: { params: CoverIdParam, body: PreviewVersionBody } },
      (request, reply) =>
        idempotent(request, reply, 'POST /covers/:coverId/request-return', async (tx, actor) => ({
          statusCode: 200,
          body: { cover: await requestReturn(tx, actor, request.params.coverId, request.body.previewVersion) },
        })),
    )

    scope.post<{ Params: Out<typeof CoverIdParam>; Body: Out<typeof PreviewVersionBody> }>(
      '/covers/:coverId/confirm-return',
      { schema: { params: CoverIdParam, body: PreviewVersionBody } },
      (request, reply) =>
        idempotent(request, reply, 'POST /covers/:coverId/confirm-return', async (tx, actor) => ({
          statusCode: 200,
          body: await confirmReturn(tx, actor, request.params.coverId, request.body.previewVersion),
        })),
    )

    // ---------- Shift lead ----------

    scope.get('/lead/overview', async (request): Promise<LeadOverview> => {
      const actor = actorOf(request)
      requireLead(actor)
      return db.transaction(
        async tx => ({
          me: toMe(actor),
          unitRooms: await loadUnitRooms(tx, actor.unitId),
          carers: await leadCarerViews(tx, actor.unitId),
          openCovers: await openCoversInUnit(tx, actor.unitId),
          serverTime: new Date().toISOString(),
        }),
        { isolationLevel: 'repeatable read', accessMode: 'read only' },
      )
    })

    scope.put<{ Params: Out<typeof StaffIdParam>; Body: Out<typeof RegularRoomsBody> }>(
      '/lead/staff/:staffId/regular-rooms',
      { schema: { params: StaffIdParam, body: RegularRoomsBody } },
      (request, reply) =>
        idempotent(request, reply, 'PUT /lead/staff/:staffId/regular-rooms', async (tx, actor) => ({
          statusCode: 200,
          body: await setRegularRooms(tx, actor, request.params.staffId, request.body.rooms),
        })),
    )

    scope.get<{ Querystring: Out<typeof AuditQuery> }>(
      '/lead/audit',
      { schema: { querystring: AuditQuery } },
      async request => ({ entries: await loadAudit(db, actorOf(request), request.query.limit) }),
    )

    scope.post('/demo/reset', { schema: { body: EmptyBody } }, async (request, reply) => {
      requireDemo()
      const actor = actorOf(request)
      requireLead(actor)
      await db.transaction(async tx => {
        await resetDemoData(tx)
        await writeAudit(tx, actor, 'demo.reset')
      })
      return reply.status(204).send()
    })
  })

  return app
}
