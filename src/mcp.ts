import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createMcpServer } from './mcp-server.ts'
import { closeBrowser } from './capture.ts'

const server = createMcpServer()
const transport = new StdioServerTransport()

process.on('SIGTERM', async () => { await closeBrowser(); process.exit(0) })
process.on('SIGINT', async () => { await closeBrowser(); process.exit(0) })

await server.connect(transport)
