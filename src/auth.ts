import { createHash, timingSafeEqual } from 'node:crypto'
import type { FastifyRequest } from 'fastify'

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

export function extractBearerOrApiKey(req: FastifyRequest): string | null {
  const xApiKey = req.headers['x-api-key']
  if (typeof xApiKey === 'string' && xApiKey.trim()) {
    return xApiKey.trim()
  }
  const auth = req.headers.authorization
  if (typeof auth === 'string') {
    const m = /^Bearer\s+(.+)$/i.exec(auth.trim())
    if (m && m[1].trim()) return m[1].trim()
  }
  return null
}

export function extractProxySecret(req: FastifyRequest): string | null {
  const secret =
    req.headers['x-rapidapi-proxy-secret'] ?? req.headers['x-proxy-secret']
  return typeof secret === 'string' && secret.trim() ? secret.trim() : null
}

export interface AuthConfig {
  proxySecret: string
  apiKeys: string[]
}

export interface AuthResult {
  ok: boolean
  identity: string
}

/**
 * Authenticates a request against configured API keys (Authorization: Bearer / X-API-Key)
 * and/or RapidAPI proxy secret. If neither is configured, auth is open (local dev default).
 */
export function authenticateRequest(
  req: FastifyRequest,
  cfg: AuthConfig
): AuthResult {
  const hasProxySecret = cfg.proxySecret.length > 0
  const hasApiKeys = cfg.apiKeys.length > 0

  if (!hasProxySecret && !hasApiKeys) {
    return { ok: true, identity: `ip:${req.ip}` }
  }

  if (hasProxySecret) {
    const secret = extractProxySecret(req)
    if (secret && safeEqual(secret, cfg.proxySecret)) {
      const rapidUser = req.headers['x-rapidapi-user']
      return {
        ok: true,
        identity: rapidUser ? `rapid:${String(rapidUser)}` : `proxy:${req.ip}`,
      }
    }
  }

  if (hasApiKeys) {
    const key = extractBearerOrApiKey(req)
    if (key && cfg.apiKeys.some((valid) => safeEqual(key, valid))) {
      const fingerprint = createHash('sha256').update(key).digest('hex').slice(0, 12)
      return { ok: true, identity: `key:${fingerprint}` }
    }
  }

  return { ok: false, identity: `ip:${req.ip}` }
}
