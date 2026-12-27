import express, { type Request, type Response, type NextFunction } from 'express'
import { once } from 'node:events'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { openStore } from './infra/store.ts'
import { Accounts, digest } from './infra/auth.ts'
import { Conversations } from './infra/conversations.ts'
import { LlmUsage } from './infra/llm-usage.ts'
import { RateLimit } from './infra/rate-limit.ts'
import { Catalog } from './domain/catalog.ts'
import { Checkout } from './domain/checkout.ts'
import { RuleError, requireRule } from './domain/policy.ts'
import { operations } from './commerce.ts'
import { handleMcp } from './mcp/server.ts'
import { connect } from './mcp/client.ts'
import { Genie, emptyUsage } from './agent/genie.ts'
import { GuardedPlanner } from './agent/guarded.ts'
import { LocalPlanner, type Planner } from './agent/planner.ts'
import { XaiPlanner } from './agent/xai.ts'
import {
  tools,
  loginSchema,
  signupSchema,
  profileSchema,
  type ChatEvent,
  type Tool,
  type User,
} from './contracts.ts'

type Settings = {
  file?: string
  port?: number
  host?: string
  origin?: string
  now?: () => number
  planner?: Planner
  llmDailyLimit?: number
  llmUserHourlyLimit?: number
  evalTokenIpLimit?: number
  chatIpLimit?: number
}
type Auth = { user: User; token: string }
// Prefer the host-set client address. Ignore a caller-supplied X-Forwarded-For.
function clientIp(req: Request) {
  // These headers are trustworthy only when the published host overwrites them.
  if (process.env.CURSOR_APP_ID || process.env.NODE_ENV === 'production') {
    const platform = req.get('x-vercel-forwarded-for') || req.get('x-real-ip')
    const value = platform?.split(',')[0]?.trim()
    if (value) return value
  }
  return req.socket.remoteAddress || 'local'
}
function originAllowed(req: Request, origin: string, localUrl?: string, publicOrigin?: string) {
  if (origin === publicOrigin) return true
  if (localUrl && [localUrl, localUrl.replace('127.0.0.1', 'localhost')].includes(origin)) return true
  // The published host hides the public address from the app, so trust the browser's own verdict.
  const site = req.get('Sec-Fetch-Site')
  return site === 'same-origin' || site === 'none'
}
function stream(res: Response) {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  })
  res.flushHeaders()
  return (value: unknown) => res.write('data: ' + JSON.stringify(value) + '\n\n')
}

export async function createApp(options: Settings = {}) {
  const db = await openStore(options.file ?? ':memory:')
  const now = options.now ?? Date.now
  const accounts = new Accounts(db, now)
  const catalog = new Catalog(db, now)
  const checkout = new Checkout(db, catalog, now)
  const ops = operations(catalog, checkout)
  const planner = options.planner ?? new LocalPlanner()
  const conversations = new Conversations(db, now)
  const llmUsage = new LlmUsage(db, now, options.llmDailyLimit, options.llmUserHourlyLimit)
  const evalLimit = options.evalTokenIpLimit ?? 300
  const chatLimit = options.chatIpLimit ?? 1200
  const rateLimit = new RateLimit(db, now)
  const attempts = new Map<string, { reset: number; count: number }>()
  const app = express()
  let url: string | undefined
  let listening: Promise<Server> | undefined
  function listen(port = 0, host = '127.0.0.1') {
    listening ??= (async () => {
      const server = app.listen(port, host)
      await once(server, 'listening')
      url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
      return server
    })()
    return listening
  }
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    })
    const origin = req.get('Origin')
    if (origin && !originAllowed(req, origin, url, options.origin)) {
      res.status(403).json({ code: 'ORIGIN', message: 'Origin is not allowed.' })
      return
    }
    next()
  })
  app.use(express.json({ limit: '32kb' }))
  app.get('/health', async (_req, res) => {
    await db.query('SELECT 1')
    res.json({ ok: true, planner: planner instanceof XaiPlanner ? 'xai' : 'local' })
  })
  app.use('/api/auth', (req, res, next) => {
    const ip = clientIp(req)
    const nowMs = now()
    for (const [key, value] of attempts) if (value.reset <= nowMs) attempts.delete(key)
    const bucket = attempts.get(ip) ?? { reset: nowMs + 60000, count: 0 }
    attempts.set(ip, bucket)
    requireRule(++bucket.count <= 100, 'LIMIT', 'Slow down and try again in a minute.', 429)
    next()
  })
  app.post('/api/eval/token', async (req, res) => {
    const hit = await rateLimit.hit('eval:' + clientIp(req), evalLimit)
    if (!hit.ok) {
      res.set('Retry-After', String(hit.retryAfter))
      throw new RuleError('LIMIT', 'Too many evaluation tokens from this address. Try again later.', 429)
    }
    res.json(await accounts.create(profileSchema.parse(req.body)))
  })
  app.post('/api/auth/signup', async (req, res) => {
    const body = signupSchema.parse(req.body)
    res.status(201).json(await accounts.create(body.profile, body))
  })
  app.post('/api/auth/login', async (req, res) => {
    const body = loginSchema.parse(req.body)
    res.json(await accounts.login(body.email, body.password))
  })
  app.use(['/api', '/mcp'], async (req, res, next) => {
    try {
      const token = /^Bearer ([A-Za-z0-9_-]+)$/i.exec(req.get('Authorization') ?? '')?.[1] ?? ''
      res.locals.auth = { token, user: await accounts.resolve(token) }
      next()
    } catch (err) {
      next(err)
    }
  })
  app.post('/mcp', (req, res) => handleMcp(req, res, res.locals.auth.user, ops))
  app.all('/mcp', (_req, res) => {
    res.set('Allow', 'POST').sendStatus(405)
  })
  app.get('/api/profile', (_req, res) => res.json(res.locals.auth.user.profile))
  app.put('/api/profile', async (req, res) => {
    const profile = profileSchema.parse(req.body)
    const { token, user }: Auth = res.locals.auth
    await accounts.update(user, profile)
    await conversations.forget(digest(token))
    res.json(profile)
  })
  app.post('/api/auth/logout', async (_req, res) => {
    const { token } = res.locals.auth
    await accounts.logout(token)
    await conversations.forget(digest(token))
    res.sendStatus(204)
  })
  function rest(name: Tool) {
    return async (req: Request, res: Response) => {
      const args = req.method === 'GET' ? req.params : (req.body ?? {})
      res.json(
        tools[name].output.parse(await ops[name](res.locals.auth.user, tools[name].input.parse(args))),
      )
    }
  }
  app.post('/api/restaurants/search', rest('search_restaurants'))
  app.get('/api/restaurants/:restaurant_id/menu', rest('get_menu'))
  app.get('/api/cart', rest('view_cart'))
  app.post('/api/cart', rest('add_to_cart'))
  app.post('/api/orders/preview', rest('preview_order'))
  app.post('/api/orders', rest('place_order'))
  app.get('/api/orders/latest', rest('track_order'))
  app.get('/api/orders/:order_id', rest('track_order'))
  app.post('/api/orders/cancel', rest('cancel_order'))
  app.get('/api/orders/:order_id/events', async (req, res) => {
    const { user, token }: Auth = res.locals.auth
    const id = z.uuid().parse(req.params.order_id)
    let last = await checkout.track(user, id)
    const push = stream(res)
    push(last)
    if (['DELIVERED', 'CANCELLED'].includes(last.status)) return void res.end()
    let open = true
    res.on('close', () => (open = false))
    try {
      while (open && !['DELIVERED', 'CANCELLED'].includes(last.status)) {
        await delay(1000)
        const order = await checkout.track(await accounts.resolve(token), id)
        if (open && order.status !== last.status) push(order)
        last = order
      }
    } catch {
      // An expired session or a database failure ends the stream. The client can reconnect.
    }
    res.end()
  })
  app.delete('/api/chat', async (_req, res) => {
    await conversations.clear(digest(res.locals.auth.token))
    res.sendStatus(204)
  })
  app.post('/api/chat', async (req, res) => {
    const hit = await rateLimit.hit('chat:' + clientIp(req), chatLimit)
    if (!hit.ok) {
      res.set('Retry-After', String(hit.retryAfter))
      throw new RuleError('LIMIT', 'Too many chat messages from this address. Try again later.', 429)
    }
    const { text } = z.strictObject({ text: z.string().trim().min(1).max(600) }).parse(req.body)
    const { token, user }: Auth = res.locals.auth
    const { state, save } = await conversations.begin(digest(token))
    const emit: (e: ChatEvent) => void = stream(res)
    try {
      // The agent is a real HTTP MCP client. A serverless instance opens this loopback port on first use.
      await listen()
      const mcp = await connect(url + '/mcp', token, emit)
      try {
        const guarded =
          planner instanceof LocalPlanner
            ? planner
            : new GuardedPlanner(planner, () => llmUsage.allow(user.id))
        const agent = new Genie(mcp.port, guarded, state, user.profile)
        const reply = await agent.run(text)
        // Save first: the next turn may arrive as soon as the reply is visible.
        await save()
        for (const part of reply.text.match(/[\s\S]{1,20}/gu) ?? []) {
          emit({ type: 'text', text: part })
          await delay(12)
        }
        emit({
          type: 'done',
          reply,
          usage: {
            ...agent.usage,
            ...(guarded instanceof GuardedPlanner && guarded.lastFailure
              ? { fallback: guarded.lastFailure }
              : {}),
          },
        })
      } finally {
        await mcp.close()
      }
    } catch (err) {
      state.pending = undefined
      state.cancelId = undefined
      await save().catch(() => undefined)
      console.error(
        'Chat request failed',
        err instanceof Error ? err.name : 'unknown',
        (err as { status?: number })?.status ?? '',
      )
      emit({
        type: 'done',
        reply: {
          outcome: 'error',
          text: 'I couldn’t finish that request. Review your cart and latest order before retrying.',
        },
        usage: emptyUsage(),
      })
    } finally {
      res.end()
    }
  })
  app.use(express.static('dist'))
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return void res.end()
    if (err instanceof RuleError) {
      if (err.status === 401) res.set('WWW-Authenticate', 'Bearer')
      if (err.retryAfter) res.set('Retry-After', String(err.retryAfter))
      return void res.status(err.status).json({ code: err.code, message: err.message })
    }
    if (err instanceof z.ZodError)
      return void res.status(400).json({
        code: 'INVALID',
        message: err.issues.map((i) => i.path.join('.') + ' ' + i.message).join(', '),
      })
    if (err instanceof SyntaxError || (err as { status?: number })?.status === 413)
      return void res.status(400).json({ message: 'Invalid body.' })
    console.error('Unexpected request error', err instanceof Error ? err.name : 'unknown')
    res.status(500).json({ message: 'Request failed.' })
  })
  return { app, db, listen }
}

export async function start(options: Settings = {}) {
  const { db, listen } = await createApp(options)
  const server = await listen(options.port, options.host)
  return {
    url: 'http://127.0.0.1:' + (server.address() as AddressInfo).port,
    db,
    close: async () => {
      const done = new Promise<void>((resolve) => server.close(() => resolve()))
      server.closeAllConnections()
      await done
      await db.close()
    },
  }
}
