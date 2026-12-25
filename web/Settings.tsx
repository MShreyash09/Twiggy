import React, { useRef, useState, useEffect } from 'react'
import { X } from 'lucide-react'
import { cities, allergens, diets, cuisines, type Profile } from '../src/contracts.ts'
import { api, token, remember, reset } from './api.ts'
export const dietNames = { veg: 'Vegetarian', nonveg: 'Non-veg', jain: 'Jain', eggetarian: 'Eggetarian' }
export type Panel = 'profile' | 'signup' | 'login'
export function Settings({
  profile,
  panel,
  close,
  save,
  hasCart,
}: {
  profile: Profile
  panel: Panel
  close: () => void
  save: (p: Profile) => void
  hasCart: boolean
}) {
  const [p, set] = useState(profile)
  const [page, go] = useState(panel)
  const [error, show] = useState('')
  const [busy, wait] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current!.showModal()
  }, [])
  const signed = token() && sessionStorage.getItem('guest') === 'false'
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    wait(true)
    try {
      if (page === 'profile') {
        if (token()) await api('profile', p, 'PUT')
        else remember((await api<{ token: string }>('eval/token', p)).token, true)
        save(p)
        close()
      } else {
        const credentials = { email: data.get('email'), password: data.get('password') }
        const response = await api<{ token: string }>(
          'auth/' + page,
          page === 'signup' ? { ...credentials, profile: p } : credentials,
        )
        remember(response.token, false)
        location.reload()
      }
    } catch (err) {
      show((err as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <dialog ref={dialog} onCancel={close}>
      <div className="row spread">
        <h2>
          {{ profile: 'Food preferences', login: 'Welcome back', signup: 'Create an account' }[page]}
        </h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <form onSubmit={submit} className="settings">
        {page !== 'profile' && (
          <>
            <label>
              Email
              <input required name="email" type="email" autoComplete="email" />
            </label>
            <label>
              Password
              <input
                required
                name="password"
                type="password"
                minLength={10}
                maxLength={128}
                placeholder="At least 10 characters"
                autoComplete={page === 'signup' ? 'new-password' : 'current-password'}
              />
            </label>
          </>
        )}
        {page !== 'login' && (
          <>
            <label>
              What should Genie call you?
              <input
                maxLength={24}
                value={p.nickname ?? ''}
                placeholder="First name (optional)"
                onChange={(e) => set({ ...p, nickname: e.target.value })}
              />
            </label>
            <div className="row">
              <label>
                City
                <select
                  value={p.city}
                  onChange={(e) =>
                    set({ ...p, city: e.target.value as Profile['city'], location: undefined })
                  }
                >
                  {cities.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Diet
                <select
                  value={p.diet}
                  onChange={(e) => set({ ...p, diet: e.target.value as Profile['diet'] })}
                >
                  {diets.map((d) => (
                    <option value={d} key={d}>
                      {dietNames[d]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Delivery address
              <input
                required
                minLength={2}
                maxLength={180}
                value={p.address}
                onChange={(e) => set({ ...p, address: e.target.value })}
              />
            </label>
            <details>
              <summary>Delivery coordinates · optional</summary>
              <p>ETA uses your city centre unless you set a location.</p>
              <div className="row">
                {(['lat', 'lng'] as const).map((k) => (
                  <label key={k}>
                    {k === 'lat' ? 'Latitude' : 'Longitude'}
                    <input
                      type="number"
                      step="any"
                      value={p.location?.[k] ?? ''}
                      onChange={(e) =>
                        set({
                          ...p,
                          location:
                            e.target.value === ''
                              ? undefined
                              : { lat: 0, lng: 0, ...p.location, [k]: Number(e.target.value) },
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            </details>
            <label>
              Order limit in rupees
              <input
                required
                type="number"
                min={1}
                max={100000}
                value={p.budget || ''}
                onChange={(e) => set({ ...p, budget: Number(e.target.value) })}
              />
            </label>
            <div className="row">
              <label>
                Favourite cuisine
                <select
                  value={p.favourite_cuisine ?? ''}
                  onChange={(e) =>
                    set({
                      ...p,
                      favourite_cuisine: (e.target.value || undefined) as Profile['favourite_cuisine'],
                    })
                  }
                >
                  <option value="">Any cuisine</option>
                  {cuisines.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Preferred spice
                <select
                  value={p.preferred_spice ?? ''}
                  onChange={(e) =>
                    set({
                      ...p,
                      preferred_spice: e.target.value === '' ? undefined : Number(e.target.value),
                    })
                  }
                >
                  <option value="">Any level</option>
                  {[
                    '0 · No heat',
                    '1 · Very mild',
                    '2 · Mild',
                    '3 · Medium',
                    '4 · Hot',
                    '5 · Extra hot',
                  ].map((s, i) => (
                    <option key={i} value={i}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="row memory">
              <input
                type="checkbox"
                checked={p.use_history !== false}
                onChange={(e) => set({ ...p, use_history: e.target.checked })}
              />
              Use recent orders to personalise my picks
            </label>
            <fieldset>
              <legend>Allergens to exclude</legend>
              <div className="pills">
                {allergens.map((a) => (
                  <button
                    type="button"
                    key={a}
                    aria-pressed={p.allergens.includes(a)}
                    onClick={() =>
                      set({
                        ...p,
                        allergens: p.allergens.includes(a)
                          ? p.allergens.filter((x) => x !== a)
                          : [...p.allergens, a],
                      })
                    }
                  >
                    {a.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </fieldset>
            {hasCart && <small>Changing profiles clears your current cart and pending approval.</small>}
          </>
        )}
        {error && <small role="alert">{error}</small>}
        <button disabled={busy} className="primary">
          {{ profile: 'Save preferences', login: 'Sign in', signup: 'Create account' }[page]}
        </button>
      </form>
      {signed ? (
        <button
          className="link"
          onClick={async () => {
            await api('auth/logout', {})
            reset()
          }}
        >
          Sign out
        </button>
      ) : (
        <button
          className="link"
          onClick={() => {
            show('')
            go(page === 'login' ? 'signup' : 'login')
          }}
        >
          {page === 'login' ? 'New to Twiggy? Create an account' : 'Already have an account? Sign in'}
        </button>
      )}
    </dialog>
  )
}
