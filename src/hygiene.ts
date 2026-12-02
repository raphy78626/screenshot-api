/**
 * Agent-first visual hygiene helpers:
 * - Ad / tracker / CMP domain blocklist for network interception
 * - Common GDPR cookie-banner & overlay CSS hider
 * - Clean HTML -> Markdown body extractor (runs inside page.evaluate)
 */

const BLOCKED_AD_DOMAINS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'googletagmanager.com',
  'google-analytics.com',
  'adservice.google.com',
  'connect.facebook.net',
  'static.hotjar.com',
  'script.hotjar.com',
  'cdn.segment.com',
  'cdn.cookielaw.org',
  'geolocation.onetrust.com',
  'consent.cookiebot.com',
  'consentcdn.cookiebot.com',
  'cmp.osano.com',
  'cdn-cookieyes.com',
  'sdk.privacy-center.org',
  'quantcast.mgr.consensu.org',
  'consent.trustarc.com',
  'adnxs.com',
  'criteo.com',
  'taboola.com',
  'outbrain.com',
  'adsrvr.org',
]

export function isBlockedAdOrCmpHost(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase()
    return BLOCKED_AD_DOMAINS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`)
    )
  } catch {
    return false
  }
}

export const COOKIE_BANNER_HIDE_CSS = `
  #onetrust-consent-sdk,
  #onetrust-banner-sdk,
  .onetrust-pc-dark-filter,
  #CybotCookiebotDialog,
  #CybotCookiebotDialogBodyUnderlay,
  .cc-window,
  .cc-banner,
  .qc-cmp2-container,
  #didomi-host,
  #didomi-popup,
  .truste_overlay,
  .truste_box_overlay,
  .cky-consent-container,
  .cky-overlay,
  .osano-cm-window,
  [id*="cookie-banner" i],
  [id*="cookie-consent" i],
  [id*="cookiebanner" i],
  [id*="cookieconsent" i],
  [class*="cookie-banner" i],
  [class*="cookie-consent" i],
  [class*="cookiebanner" i],
  [class*="cookieconsent" i],
  [aria-label*="cookie" i][role="dialog"],
  [aria-label*="consent" i][role="dialog"] {
    display: none !important;
    visibility: hidden !important;
    opacity: 0 !important;
    pointer-events: none !important;
  }
  html, body {
    overflow: auto !important;
  }
`

export function buildHideSelectorsCss(selectors: string[]): string {
  const safe = selectors
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.includes('{') && !s.includes('}'))
  if (safe.length === 0) return ''
  return `${safe.join(', ')} { display: none !important; visibility: hidden !important; }`
}

/**
 * Extracts clean, compact Markdown from the live DOM inside Chromium.
 * Passed directly to `page.evaluate(extractPageMarkdown, maxChars)`.
 */
export function extractPageMarkdown(maxChars = 4000): string {
  const SKIP_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'SVG',
    'CANVAS',
    'IFRAME',
    'NAV',
    'FOOTER',
    'ASIDE',
    'TEMPLATE',
  ])

  const root =
    document.querySelector('main, article, [role="main"]') ?? document.body
  if (!root) return ''

  const lines: string[] = []
  let totalLen = 0

  const push = (line: string): boolean => {
    const clean = line.replace(/\s+/g, ' ').trim()
    if (!clean) return true
    if (totalLen + clean.length + 1 > maxChars) {
      const remaining = maxChars - totalLen - 1
      if (remaining > 20) lines.push(clean.slice(0, remaining) + '…')
      totalLen = maxChars
      return false
    }
    lines.push(clean)
    totalLen += clean.length + 1
    return true
  }

  const walk = (el: Element): boolean => {
    if (SKIP_TAGS.has(el.tagName)) return true
    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return true

    const tag = el.tagName
    if (/^H[1-6]$/.test(tag)) {
      const level = Number(tag[1])
      return push(`${'#'.repeat(level)} ${el.textContent ?? ''}`)
    }
    if (tag === 'LI') {
      return push(`- ${el.textContent ?? ''}`)
    }
    if (tag === 'PRE') {
      const code = (el.textContent ?? '').trim()
      if (!code) return true
      return push('```\n' + code.slice(0, 800) + '\n```')
    }
    if (tag === 'P' || tag === 'BLOCKQUOTE') {
      const prefix = tag === 'BLOCKQUOTE' ? '> ' : ''
      return push(`${prefix}${el.textContent ?? ''}`)
    }

    for (const child of Array.from(el.children)) {
      if (!walk(child)) return false
    }
    return true
  }

  walk(root)

  // Fallback for pages that put text directly inside <div>s without <p>/<h*>
  if (lines.length === 0) {
    const fallback = (root.textContent ?? '').replace(/\s+/g, ' ').trim()
    return fallback.length > maxChars
      ? fallback.slice(0, maxChars - 1) + '…'
      : fallback
  }

  return lines.join('\n\n')
}
