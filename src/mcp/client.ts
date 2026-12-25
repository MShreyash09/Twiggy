import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { tools, type ChatEvent, type Input, type Output, type Tool } from '../contracts.ts'
import { RuleError } from '../domain/policy.ts'

export interface ToolPort {
  call<K extends Tool>(name: K, args: Input<K>): Promise<Output<K>>
}
export async function connect(url: string, token: string, emit: (e: ChatEvent) => void = () => {}) {
  const client = new Client({ name: 'genie', version: '1.0.0' })
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: 'Bearer ' + token } },
    reconnectionOptions: {
      maxReconnectionDelay: 1000,
      initialReconnectionDelay: 500,
      reconnectionDelayGrowFactor: 1.5,
      maxRetries: 0,
    },
  })
  try {
    await client.connect(transport)
  } catch (error) {
    await client.close()
    throw error
  }
  const port: ToolPort = {
    async call<K extends Tool>(name: K, args: Input<K>) {
      const start = performance.now()
      let ok = false
      try {
        const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 8000 })
        if (result.isError) {
          const first = Array.isArray(result.content) ? result.content[0] : undefined
          let issue
          try {
            issue = JSON.parse(first.type === 'text' ? first.text : '')
          } catch {
            /* SDK validation */
          }
          throw new RuleError(issue?.code ?? 'TOOL', issue?.message ?? 'Invalid tool input.')
        }
        const value = tools[name].output.parse(result.structuredContent) as Output<K>
        ok = true
        return value
      } finally {
        emit({ type: 'tool', tool: name, ok, ms: Math.round(performance.now() - start) })
      }
    },
  }
  return { port, client, close: () => client.close() }
}
