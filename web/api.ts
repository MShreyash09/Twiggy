import type { Profile } from '../src/contracts.ts'
export const initial: Profile = {
  city: 'Bengaluru',
  diet: 'veg',
  budget: 500,
  allergens: [],
  address: 'City centre',
}
export const token = () => sessionStorage.getItem('twiggy')
export function remember(value: string, guest: boolean) {
  sessionStorage.setItem('twiggy', value)
  sessionStorage.setItem('guest', String(guest))
}
export function reset() {
  sessionStorage.removeItem('twiggy')
  sessionStorage.removeItem('guest')
  location.reload()
}
async function request(path: string, body?: unknown, method?: string, signal?: AbortSignal) {
  const response = await fetch('/api/' + path, {
    method: method ?? (body ? 'POST' : 'GET'),
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(token() ? { Authorization: 'Bearer ' + token() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok) {
    // A proxy or host error page is not JSON.
    const error = await response
      .json()
      .catch(() => ({ message: 'Twiggy’s server is unavailable right now. Please try again shortly.' }))
    if (error.code === 'AUTH' && token()) reset()
    throw new Error(error.message)
  }
  return response
}
export async function api<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const response = await request(path, body, method)
  return response.status === 204 ? (undefined as T) : response.json()
}
export async function stream<T>(
  path: string,
  body: unknown,
  onEvent: (value: T) => void,
  signal?: AbortSignal,
) {
  const response = await request(path, body, undefined, signal)
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += value
    const frames = buffer.split('\n\n')
    buffer = frames.pop()!
    for (const frame of frames) if (frame.startsWith('data: ')) onEvent(JSON.parse(frame.slice(6)))
  }
}
