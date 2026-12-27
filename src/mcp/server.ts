import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { Request, Response } from 'express'
import type { Operations } from '../commerce.ts'
import { tools, type User, type Tool } from '../contracts.ts'
import { RuleError } from '../domain/policy.ts'

// One stateless transport per HTTP request. No shared mutable "current user".
export async function handleMcp(req: Request, res: Response, user: User, ops: Operations) {
  const server = new McpServer({ name: 'twiggy', version: '1.0.0' })
  for (const name of Object.keys(tools) as Tool[]) {
    const { description, input, output } = tools[name]
    server.registerTool(
      name,
      { description, inputSchema: input, outputSchema: output },
      async (args: unknown) => {
        try {
          const result = output.parse(await ops[name](user, input.parse(args)))
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(result) }],
            structuredContent: result,
          }
        } catch (err) {
          if (!(err instanceof RuleError)) throw err
          return {
            isError: true,
            content: [
              { type: 'text' as const, text: JSON.stringify({ code: err.code, message: err.message }) },
            ],
          }
        }
      },
    )
  }
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  res.once('close', () => {
    void server.close()
  })
  await server.connect(transport)
  await transport.handleRequest(req, res, req.body)
}
