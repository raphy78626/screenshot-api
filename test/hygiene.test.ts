import { describe, it, expect, afterAll } from 'vitest'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { isBlockedAdOrCmpHost, buildHideSelectorsCss } from '../src/hygiene.ts'
import {
  captureScreenshot,
  describePage,
  withSafePage,
  closeBrowser,
  SelectorNotFoundError,
} from '../src/capture.ts'
import { isAllowedUrl } from '../src/ssrf.ts'

describe('Hygiene helpers (unit)', () => {
  it('identifies ad/tracker/CMP hosts and allows normal hosts', () => {
    expect(isBlockedAdOrCmpHost('https://cdn.cookielaw.org/scripttemplates/otSDKStub.js')).toBe(true)
    expect(isBlockedAdOrCmpHost('https://sub.doubleclick.net/pixel.gif')).toBe(true)
    expect(isBlockedAdOrCmpHost('https://consent.cookiebot.com/uc.js')).toBe(true)
    expect(isBlockedAdOrCmpHost('https://example.com/app.js')).toBe(false)
    expect(isBlockedAdOrCmpHost('https://github.com/raphy78626/screenshot-api')).toBe(false)
  })

  it('sanitizes hide_selectors against CSS brace injection', () => {
    expect(buildHideSelectorsCss(['.modal', '#banner'])).toBe(
      '.modal, #banner { display: none !important; visibility: hidden !important; }'
    )
    expect(buildHideSelectorsCss(['.ok', 'body { background: red }'])).toBe(
      '.ok { display: none !important; visibility: hidden !important; }'
    )
    expect(buildHideSelectorsCss(['', '   '])).toBe('')
  })
})

describe('Playwright capture hygiene (E2E)', () => {
  afterAll(async () => {
    await closeBrowser()
  })

  it('hides cookie banners, supports hide_selectors, crops to selector, and extracts Markdown', async () => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' })
      res.end(`
        <!doctype html>
        <html>
          <head>
            <title>Hygiene Test Page</title>
            <meta name="description" content="Testing agent-first capture controls" />
            <style>
              body { margin: 0; font-family: sans-serif; overflow: hidden; }
              #onetrust-banner-sdk { position: fixed; inset: 0; background: #111; color: #fff; z-index: 9999; }
              .promo-popup { position: fixed; top: 20px; right: 20px; width: 200px; height: 100px; background: red; }
              #hero-card { width: 300px; height: 120px; background: #0052cc; color: #fff; padding: 16px; }
            </style>
          </head>
          <body>
            <nav>Navigation noise should be skipped</nav>
            <div id="onetrust-banner-sdk">Accept all cookies!</div>
            <div class="promo-popup">Subscribe now!</div>
            <main>
              <h1>Agentic Screenshot Engine</h1>
              <p>Fast headless captures for AI agents.</p>
              <ul>
                <li>SSRF hardened</li>
                <li>Cookie banner stripping</li>
              </ul>
              <div id="hero-card"><h2>Hero Card</h2></div>
            </main>
            <footer>Footer copyright noise</footer>
            <script>window.__ignored = true;</script>
          </body>
        </html>
      `)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as AddressInfo).port
    const url = `http://127.0.0.1:${port}/`

    const allowLocalTest = async (rawUrl: string) => {
      const parsed = new URL(rawUrl)
      if (parsed.hostname === '127.0.0.1' && parsed.port === String(port)) {
        return { ok: true }
      }
      return isAllowedUrl(rawUrl)
    }

    try {
      // 1. Cookie banner + hide_selectors actually hidden in live DOM
      const vis = await withSafePage(
        url,
        {
          width: 800,
          height: 600,
          blockAdsAndCookies: true,
          hideSelectors: ['.promo-popup'],
          urlValidator: allowLocalTest,
        },
        async (page) =>
          page.evaluate(() => ({
            cookieDisplay: getComputedStyle(document.querySelector('#onetrust-banner-sdk')!).display,
            popupDisplay: getComputedStyle(document.querySelector('.promo-popup')!).display,
            bodyOverflow: getComputedStyle(document.body).overflow,
          }))
      )
      expect(vis.cookieDisplay).toBe('none')
      expect(vis.popupDisplay).toBe('none')
      expect(vis.bodyOverflow).toBe('auto')

      // 2. Selector crop captures smaller PNG than full viewport
      const fullShot = await captureScreenshot({
        url,
        format: 'png',
        width: 800,
        height: 600,
        fullPage: false,
        blockAdsAndCookies: true,
        urlValidator: allowLocalTest,
      })
      const cardShot = await captureScreenshot({
        url,
        format: 'png',
        width: 800,
        height: 600,
        fullPage: false,
        selector: '#hero-card',
        blockAdsAndCookies: true,
        urlValidator: allowLocalTest,
      })
      expect(cardShot.data.length).toBeGreaterThan(200)
      expect(cardShot.data.length).toBeLessThan(fullShot.data.length)

      // 3. Missing selector throws SelectorNotFoundError
      await expect(
        captureScreenshot({
          url,
          format: 'png',
          width: 800,
          height: 600,
          fullPage: false,
          selector: '#does-not-exist',
          urlValidator: allowLocalTest,
        })
      ).rejects.toThrow(SelectorNotFoundError)

      // 4. describePage returns clean Markdown without nav/footer/cookie banner/script noise
      const desc = await describePage({
        url,
        width: 800,
        blockAdsAndCookies: true,
        includeMarkdown: true,
        urlValidator: allowLocalTest,
      })
      expect(desc.title).toBe('Hygiene Test Page')
      expect(desc.h1).toBe('Agentic Screenshot Engine')
      expect(desc.metaDesc).toBe('Testing agent-first capture controls')
      expect(desc.markdown).toContain('# Agentic Screenshot Engine')
      expect(desc.markdown).toContain('Fast headless captures for AI agents.')
      expect(desc.markdown).toContain('- SSRF hardened')
      expect(desc.markdown).not.toContain('Accept all cookies!')
      expect(desc.markdown).not.toContain('Navigation noise')
      expect(desc.markdown).not.toContain('Footer copyright noise')
      expect(desc.screenshot.length).toBeGreaterThan(500)
    } finally {
      server.close()
    }
  }, 30_000)
})
