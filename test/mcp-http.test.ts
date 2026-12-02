import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { buildApp } from '../src/server.ts'
import type { FastifyInstance } from 'fastify'

const MCP_HEADERS = {
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
}

describe('Remote Streamable HTTP MCP (/mcp) & API key auth', () => {
  let app: FastifyInstance
  let baseUrl: string

  beforeAll(async () => {
    app = await buildApp({ apiKeys: ['sk_live_test_key_1', 'sk_live_test_key_2'] })
    const addr = await app.listen({ port: 0, host: '127.0.0.1' })
    baseUrl = addr
  })

  afterAll(async () => {
    await app.close()
  })

  it('keeps /health and /.well-known/mcp/server-card.json public when API_KEYS is set', async () => {
    const health = await fetch(`${baseUrl}/health`)
    expect(health.status).toBe(200)

    const card = await fetch(`${baseUrl}/.well-known/mcp/server-card.json`)
    expect(card.status).toBe(200)
    const cardJson = (await card.json()) as { name: string }
    expect(cardJson.name).toBe('screenshot-api-mcp')
  })

  it('rejects unauthenticated or invalid-key requests to /mcp and /screenshot with 401', async () => {
    const noAuthMcp = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: MCP_HEADERS,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })
    expect(noAuthMcp.status).toBe(401)

    const badKeyMcp = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { ...MCP_HEADERS, authorization: 'Bearer sk_live_wrong' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })
    expect(badKeyMcp.status).toBe(401)

    const noAuthRest = await fetch(`${baseUrl}/screenshot?url=https://example.com`)
    expect(noAuthRest.status).toBe(401)
  })

  it('accepts X-API-Key on /screenshot', async () => {
    const res = await fetch(`${baseUrl}/screenshot`, {
      headers: { 'x-api-key': 'sk_live_test_key_2' },
    })
    // Passes auth, fails on missing url param (400, not 401)
    expect(res.status).toBe(400)
  })

  it('handles MCP initialize and tools/list over Streamable HTTP with Bearer auth', async () => {
    const initRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { ...MCP_HEADERS, authorization: 'Bearer sk_live_test_key_1' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'vitest', version: '1.0.0' },
        },
      }),
    })
    expect(initRes.status).toBe(200)
    const initBody = (await initRes.json()) as {
      result?: { serverInfo?: { name: string } }
    }
    expect(initBody.result?.serverInfo?.name).toBe('screenshot-api')

    const listRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { ...MCP_HEADERS, authorization: 'Bearer sk_live_test_key_1' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {},
      }),
    })
    expect(listRes.status).toBe(200)
    const listBody = (await listRes.json()) as {
      result?: { tools?: Array<{ name: string }> }
    }
    const toolNames = listBody.result?.tools?.map((t) => t.name) ?? []
    expect(toolNames).toEqual(
      expect.arrayContaining(['take_screenshot', 'describe_page', 'capture_pdf'])
    )
  })

  it('enforces SSRF protection inside MCP tools/call over HTTP', async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { ...MCP_HEADERS, 'x-api-key': 'sk_live_test_key_1' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'take_screenshot',
          arguments: { url: 'http://169.254.169.254/latest/meta-data/' },
        },
      }),
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      result?: { isError?: boolean; content?: Array<{ text?: string }> }
    }
    expect(body.result?.isError).toBe(true)
    expect(body.result?.content?.[0]?.text).toMatch(/private|internal/i)
  })

  it('returns 405 for GET /mcp and 204 for OPTIONS /mcp', async () => {
    const opt = await fetch(`${baseUrl}/mcp`, { method: 'OPTIONS' })
    expect(opt.status).toBe(204)
    expect(opt.headers.get('access-control-allow-origin')).toBe('*')

    const getRes = await fetch(`${baseUrl}/mcp`, {
      headers: { authorization: 'Bearer sk_live_test_key_1' },
    })
    expect(getRes.status).toBe(405)
  })
})
