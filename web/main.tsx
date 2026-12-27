import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUp,
  ArrowUpRight,
  MapPin,
  ChevronDown,
  UserRound,
  ShoppingBag,
  Sparkles,
  Clock3,
  Leaf,
  Flame,
  Soup,
  CakeSlice,
  SlidersHorizontal,
  ShieldCheck,
  Check,
  Minus,
  Plus,
  X,
  Trash2,
  CircleCheck,
  LoaderCircle,
  ReceiptText,
  RefreshCw,
} from 'lucide-react'
import '@fontsource-variable/plus-jakarta-sans/index.css'
import '@fontsource/dm-serif-display/latin-400-italic.css'
import './style.css'
import { Bowl, Bag } from './Art.tsx'
import { Picks } from './Picks.tsx'
import { mealAt } from '../src/domain/taste.ts'
import { Settings, dietNames, type Panel } from './Settings.tsx'
import { api, initial, remember, stream, token } from './api.ts'
import type { Profile, Cart, ChatEvent, Order, Reply } from '../src/contracts.ts'

type Turn = {
  ask: string
  answer: string
  trace: Extract<ChatEvent, { type: 'tool' }>[]
  result?: Reply
}
const prompts = [
  { icon: Flame, title: 'Something spicy', text: 'Something spicy under ₹300', color: 'peach' },
  { icon: Soup, title: 'South Indian', text: 'Order a masala dosa', color: 'gold' },
  { icon: Leaf, title: 'Light & fresh', text: 'Get me a light vegetarian lunch', color: 'green' },
  { icon: CakeSlice, title: 'Sweet tooth', text: 'A dessert under ₹200', color: 'pink' },
]
function Brand() {
  return (
    <div className="brand row">
      <span className="mark">
        <Sparkles size={21} fill="white" />
      </span>
      Twiggy <i>Genie</i>
    </div>
  )
}
function Welcome({
  send,
  profile,
  ready,
}: {
  send: (s: string) => void
  profile: Profile
  ready: boolean
}) {
  const [meal, setMeal] = useState(() => mealAt(Date.now()))
  useEffect(() => {
    const tick = setInterval(() => setMeal(mealAt(Date.now())), 30000)
    return () => clearInterval(tick)
  }, [])
  return (
    <div className="welcome">
      <Bowl />
      <h1>
        What are you <i>craving?</i>
      </h1>
      <p>
        {profile.nickname ? `Hi ${profile.nickname}! ` : ''}Tell me your mood, budget or favourite dish.
      </p>
      <button className="for-me row" disabled={!ready} onClick={() => send('Picks for me')}>
        <span className="icon">
          <Sparkles size={22} />
        </span>
        <span>
          <b>My {meal} picks</b>
          <small>
            {profile.favourite_cuisine ?? profile.city} · {dietNames[profile.diet]} · Up to ₹
            {profile.budget}
          </small>
        </span>
        <ArrowUpRight size={18} />
      </button>
      <div className="prompts">
        {prompts.map(({ icon: Icon, title, text, color }) => (
          <button key={title} className="prompt row" disabled={!ready} onClick={() => send(text)}>
            <span className={'icon ' + color}>
              <Icon size={21} />
            </span>
            <span>
              {title}
              <small>{text}</small>
            </span>
            <ArrowUpRight size={16} />
          </button>
        ))}
      </div>
    </div>
  )
}
function App() {
  const [profile, setProfile] = useState(initial)
  const [panel, open] = useState<Panel>()
  const [cart, setCart] = useState<Cart>()
  const [order, track] = useState<Order>()
  const [drawer, toggle] = useState(false)
  const [text, type] = useState('')
  const [turns, change] = useState<Turn[]>([])
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [online, ready] = useState(false)
  const [mode, setMode] = useState('')
  const thread = useRef<HTMLDivElement>(null)
  const guest = !token() || sessionStorage.getItem('guest') === 'true'
  const size = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0
  const active = order && !['CANCELLED', 'DELIVERED'].includes(order.status)
  const status = order?.status.replaceAll('_', ' ').toLowerCase()
  const refresh = async () => setCart(await api<Cart>('cart'))
  useEffect(() => {
    async function init() {
      setMode((await (await fetch('/health')).json()).planner)
      if (token()) {
        setProfile(await api<Profile>('profile'))
        await api('chat', undefined, 'DELETE')
        await refresh()
        try {
          track(await api<Order>('orders/latest'))
        } catch {
          /* first order */
        }
      }
    }
    init()
      .catch((e) => warn(e.message))
      .finally(() => ready(true))
  }, [])
  useEffect(() => {
    if (!order || !active) return
    const ctl = new AbortController()
    stream<Order>('orders/' + order.order_id + '/events', undefined, track, ctl.signal).catch(() => {
      if (!ctl.signal.aborted) warn('Tracking interrupted. Ask “track order” to refresh.')
    })
    return () => ctl.abort()
  }, [order?.order_id, active])
  useEffect(() => {
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight
  }, [turns, order])
  async function send(raw: string) {
    const ask = raw.trim()
    if (!ask || busy || !online) return
    toggle(false)
    wait(true)
    warn('')
    type('')
    const turn: Turn = { ask, answer: '', trace: [] }
    const draw = () => change([...turns, { ...turn }])
    draw()
    try {
      if (!token()) remember((await api<{ token: string }>('eval/token', profile)).token, true)
      await stream<ChatEvent>('chat', { text: ask }, (event) => {
        if (event.type === 'tool') {
          turn.trace = [...turn.trace, event]
          if (event.tool === 'add_to_cart' && event.ok) void refresh().catch(() => {})
        } else if (event.type === 'text') turn.answer += event.text
        else {
          turn.result = event.reply
          turn.answer = event.reply.text
          if (event.reply.order) track(event.reply.order)
          // “yes” and similar commands never call the planner, so keep the last served badge.
          if (!/^(yes|haan|ha|han|no|nope|nahi|stop|cancel)$/i.test(ask.replace(/[.!?]+$/, '')))
            setMode(event.usage.planner === 'local' ? 'local' : 'xai')
        }
        draw()
      })
      await refresh()
    } catch (err) {
      turn.answer = (err as Error).message
      draw()
    } finally {
      wait(false)
    }
  }
  async function edit(id: string, quantity: number) {
    if (busy) return
    wait(true)
    warn('')
    try {
      setCart(
        await api<Cart>('cart', {
          mode: 'set',
          dish_id: id,
          quantity,
          expected_revision: cart?.revision,
        }),
      )
    } catch (err) {
      warn((err as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <header>
        <Brand />
        <button className="row location" onClick={() => open('profile')}>
          <MapPin size={17} />
          {profile.city}
          <ChevronDown size={15} />
        </button>
        <button className="row account" onClick={() => open(guest ? 'login' : 'profile')}>
          <UserRound size={17} />
          {guest ? 'Sign in' : 'Profile'}
        </button>
        <button className="mobile row" aria-label="Open cart" onClick={() => toggle(true)}>
          <ShoppingBag size={19} />
          {size}
        </button>
      </header>
      <main>
        <section className="chat">
          <div className="chatbar row spread">
            <span className="row">
              <span className="dot" />
              Genie {mode === 'xai' ? '· xAI' : mode === 'gemini' ? '· Gemini' : '· Local'}
            </span>
            {turns.length > 0 && (
              <button
                className="row"
                disabled={busy}
                onClick={async () => {
                  await api('chat', undefined, 'DELETE')
                  change([])
                  warn('')
                }}
              >
                <RefreshCw size={14} />
                Clear chat
              </button>
            )}
          </div>
          <div ref={thread} className={'thread ' + (!turns.length ? 'center' : '')}>
            {!turns.length ? (
              <Welcome send={send} profile={profile} ready={online && !busy} />
            ) : (
              <div className="history" aria-live="polite">
                {turns.map((turn, i) => {
                  const result = turn.result
                  const confirming =
                    result &&
                    ['preview', 'confirm_again'].includes(result.outcome) &&
                    result.cart?.revision === cart?.revision
                  return (
                    <article key={i}>
                      <div className="question">{turn.ask}</div>
                      <div className="response">
                        <span className="mark">
                          <Sparkles size={17} fill="white" />
                        </span>
                        <div>
                          <b>Genie</b>
                          {!!turn.trace.length && (
                            <details className="trace">
                              <summary>
                                {turn.trace.length} tool call{turn.trace.length === 1 ? '' : 's'} ·{' '}
                                {turn.trace.reduce((n, t) => n + t.ms, 0)} ms
                              </summary>
                              {turn.trace.map((t, j) => (
                                <div className="row" key={j}>
                                  {t.ok ? <Check size={14} /> : <X size={14} />}
                                  <code>{t.tool}</code>
                                  <span>{t.ms} ms</span>
                                </div>
                              ))}
                            </details>
                          )}
                          {result?.picks ? (
                            <Picks
                              reply={result}
                              enabled={!busy && i === turns.length - 1}
                              send={send}
                            />
                          ) : (
                            <div className="answer">
                              {turn.answer || <LoaderCircle className="loading" size={18} />}
                            </div>
                          )}
                          {confirming && i === turns.length - 1 && !busy && (
                            <div className="row actions">
                              <button className="primary" onClick={() => send('yes')}>
                                {result.outcome === 'confirm_again'
                                  ? 'Yes, confirm again'
                                  : 'Yes, proceed'}
                              </button>
                              <button onClick={() => send('no')}>No thanks</button>
                            </div>
                          )}
                          {result?.order?.order_id === order?.order_id && order && result?.order && (
                            <div className="row progress">
                              <CircleCheck size={16} />
                              {status}
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </div>
          <div className="composer">
            {error && <div role="alert">{error}</div>}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void send(text)
              }}
            >
              <input
                aria-label="Ask Genie"
                value={text}
                onChange={(e) => type(e.target.value)}
                maxLength={600}
                placeholder="Ask Genie for a dish, a craving, a budget…"
              />
              <button
                className="send"
                aria-label="Send message"
                disabled={!online || busy || !text.trim()}
              >
                {busy ? <LoaderCircle className="loading" /> : <ArrowUp size={23} />}
              </button>
            </form>
            <small className="row">
              <ShieldCheck size={15} />
              You’ll always review your order before it’s placed.
              {mode === 'xai' && ' Messages are processed by xAI.'}
            </small>
          </div>
        </section>
        {drawer && <button className="scrim" aria-label="Close drawer" onClick={() => toggle(false)} />}
        <aside className={drawer ? 'open' : ''}>
          <div className="row carthead">
            <ShoppingBag size={21} />
            <h2>Your cart</h2>
            <span>{size}</span>
            <button className="mobile" onClick={() => toggle(false)}>
              <X />
            </button>
          </div>
          {order && (
            <div className="tracking">
              <b className="row">
                <ReceiptText size={17} />
                {order.restaurant?.name} · ₹{order.total}
              </b>
              <div className="row progress">
                <span className="dot" />
                {status}
              </div>
              {order.status !== 'CANCELLED' && (
                <button
                  className="link"
                  disabled={busy}
                  onClick={() => send(active ? 'track order' : 'my usual')}
                >
                  {active ? 'Track in chat' : 'Order my usual'}
                </button>
              )}
              {['PLACED', 'ACCEPTED'].includes(order.status) && (
                <button className="link" disabled={busy} onClick={() => send('cancel order')}>
                  Cancel order
                </button>
              )}
            </div>
          )}
          {cart && size ? (
            <div className="items">
              <h3>{cart.restaurant?.name}</h3>
              <small className="row">
                <Clock3 size={14} />
                {cart.eta_minutes} min · {profile.city}
              </small>
              {cart.items.map((d) => (
                <div className="item" key={d.id}>
                  <div className="row spread">
                    <b>{d.name}</b>
                    <b>₹{d.quantity * d.price}</b>
                  </div>
                  <div className="row spread">
                    <small>
                      {d.veg_type} · Spice {d.spice_level}/5
                    </small>
                    <div className="counter row">
                      <button
                        aria-label={'Decrease ' + d.name}
                        disabled={busy}
                        onClick={() => edit(d.id, d.quantity - 1)}
                      >
                        {d.quantity === 1 ? <Trash2 size={14} /> : <Minus size={14} />}
                      </button>
                      {d.quantity}
                      <button
                        aria-label={'Increase ' + d.name}
                        disabled={busy}
                        onClick={() => edit(d.id, d.quantity + 1)}
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  </div>
                  {!!d.allergens.length && <small>Contains {d.allergens.join(', ')}</small>}
                </div>
              ))}
              <div className="row spread total">
                <b>Total</b>
                <b>₹{cart.total}</b>
              </div>
              <button className="primary" disabled={busy} onClick={() => send('Preview order')}>
                Review order <ArrowUpRight size={16} />
              </button>
            </div>
          ) : (
            <div className="empty">
              <Bag />
              <h3>Your cart is empty</h3>
              <p>
                Ask Genie for a dish and it’ll
                <br /> show up here.
              </p>
            </div>
          )}
          <button className="preferences" disabled={busy} onClick={() => open('profile')}>
            <span className="row spread">
              <b>My preferences</b>
              <SlidersHorizontal size={16} />
            </span>
            <span className="pills">
              <span>
                <Leaf size={13} />
                {dietNames[profile.diet]}
              </span>
              <span>Up to ₹{profile.budget}</span>
              {profile.favourite_cuisine && <span>{profile.favourite_cuisine}</span>}
              {profile.preferred_spice !== undefined && <span>Spice {profile.preferred_spice}/5</span>}
              {profile.allergens.map((a) => (
                <span key={a}>No {a.replace('_', ' ')}</span>
              ))}
            </span>
          </button>
        </aside>
      </main>
      {panel && (
        <Settings
          profile={profile}
          panel={panel}
          close={() => open(undefined)}
          hasCart={size > 0}
          save={(p) => {
            setProfile(p)
            setCart(undefined)
            change([])
            toggle(false)
            warn('')
          }}
        />
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
