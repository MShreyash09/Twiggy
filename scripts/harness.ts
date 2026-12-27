import { start } from '../src/app.ts'
import type { ChatEvent, Profile } from '../src/contracts.ts'
import { connect } from '../src/mcp/client.ts'

export async function request(
  url: string,
  path: string,
  token?: string,
  body?: unknown,
  method?: string,
) {
  return fetch(url + path, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
}
export async function json(url: string, path: string, token?: string, body?: unknown, method?: string) {
  const response = await request(url, path, token, body, method)
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
  return response.json()
}
export async function user(url: string, profile: Partial<Profile> = {}) {
  const { token } = await json(url, '/api/eval/token', undefined, {
    diet: 'veg',
    city: 'Bengaluru',
    allergens: [],
    ...profile,
  })
  return as(url, token)
}
export function as(url: string, token: string) {
  return {
    token,
    connect: () => connect(url + '/mcp', token),
    api: (path: string, body?: unknown, method?: string) =>
      json(url, '/api/' + path, token, body, method),
    chat: async (text: string) => {
      const response = await request(url, '/api/chat', token, { text })
      if (!response.ok) throw new Error(await response.text())
      const events: ChatEvent[] = (await response.text())
        .split('\n\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line.slice(6)))
      const done = events.at(-1)
      if (done?.type !== 'done') throw new Error('Stream incomplete')
      return {
        ...done,
        trace: events.filter((e) => e.type === 'tool'),
        stream: events
          .filter((e) => e.type === 'text')
          .map((e) => e.text)
          .join(''),
      }
    },
  }
}
export { start }
