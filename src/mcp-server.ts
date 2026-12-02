import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { SsrfBlockedError } from './ssrf.ts'
import {
  capturePdf,
  captureScreenshot,
  describePage,
  SelectorNotFoundError,
} from './capture.ts'

export interface McpServerOptions {
  navTimeoutMs?: number
  /** Optional concurrency wrapper (e.g. p-limit) shared with the HTTP server. */
  runLimited?: <T>(fn: () => Promise<T>) => Promise<T>
}

export function createMcpServer(opts: McpServerOptions = {}): McpServer {
  const run = opts.runLimited ?? (<T>(fn: () => Promise<T>) => fn())

  const server = new McpServer({
    name: 'screenshot-api',
    version: '1.0.0',
  })

  server.registerTool(
    'take_screenshot',
    {
      title: 'Take Screenshot',
      description:
        'Capture a public URL and return it as an image. ' +
        'Supports optional cookie/ad blocking, CSS selector cropping, and hiding distracting elements.',
      inputSchema: {
        url: z.string().url().describe('The public URL to capture (http/https only)'),
        format: z.enum(['png', 'jpeg']).default('png').describe('Image format'),
        width: z.number().int().min(320).max(3840).default(1280).describe('Viewport width in pixels'),
        full_page: z.boolean().default(false).describe('Capture the full scrollable page, not just the visible viewport'),
        block_ads_and_cookies: z.boolean().default(false).describe('Block common ad/tracker networks and hide GDPR cookie banners'),
        selector: z.string().optional().describe('Optional CSS selector to capture only a specific element'),
        hide_selectors: z.array(z.string()).optional().describe('Optional CSS selectors to hide before capturing'),
      },
    },
    async ({ url, format, width, full_page, block_ads_and_cookies, selector, hide_selectors }) => {
      try {
        const start = Date.now()
        const { data, mime } = await run(() =>
          captureScreenshot({
            url,
            format,
            width,
            height: 800,
            fullPage: full_page,
            blockAdsAndCookies: block_ads_and_cookies,
            selector,
            hideSelectors: hide_selectors,
            navTimeoutMs: opts.navTimeoutMs,
          })
        )
        const elapsed = Date.now() - start

        return {
          content: [
            {
              type: 'image' as const,
              data: data.toString('base64'),
              mimeType: mime,
            },
            {
              type: 'text' as const,
              text: `Captured ${url} in ${elapsed}ms (${width}px wide, full_page=${full_page}${selector ? `, selector=${selector}` : ''})`,
            },
          ],
        }
      } catch (err) {
        if (err instanceof SsrfBlockedError || err instanceof SelectorNotFoundError) {
          return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true }
        }
        throw err
      }
    }
  )

  server.registerTool(
    'describe_page',
    {
      title: 'Describe Page',
      description:
        'Screenshot a URL and extract structured metadata (title, H1, meta description) plus clean Markdown body text ' +
        'in a single call so you can understand a page visually and textually in one round-trip.',
      inputSchema: {
        url: z.string().url().describe('The public URL to inspect'),
        width: z.number().int().min(320).max(3840).default(1280).describe('Viewport width in pixels'),
        block_ads_and_cookies: z.boolean().default(true).describe('Block common ad/tracker networks and hide GDPR cookie banners'),
        include_markdown: z.boolean().default(true).describe('Extract clean Markdown body text alongside metadata'),
        hide_selectors: z.array(z.string()).optional().describe('Optional CSS selectors to hide before capturing'),
      },
    },
    async ({ url, width, block_ads_and_cookies, include_markdown, hide_selectors }) => {
      try {
        const { title, h1, metaDesc, markdown, screenshot } = await run(() =>
          describePage({
            url,
            width,
            blockAdsAndCookies: block_ads_and_cookies,
            includeMarkdown: include_markdown,
            hideSelectors: hide_selectors,
            navTimeoutMs: opts.navTimeoutMs,
          })
        )

        const parts = [
          `URL: ${url}`,
          `Title: ${title || '(none)'}`,
          `H1: ${h1 || '(none)'}`,
          `Meta description: ${metaDesc || '(none)'}`,
        ]
        if (include_markdown && markdown) {
          parts.push('', '--- Markdown Content ---', markdown)
        }

        return {
          content: [
            { type: 'text' as const, text: parts.join('\n') },
            { type: 'image' as const, data: screenshot.toString('base64'), mimeType: 'image/png' },
          ],
        }
      } catch (err) {
        if (err instanceof SsrfBlockedError) {
          return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true }
        }
        throw err
      }
    }
  )

  server.registerTool(
    'capture_pdf',
    {
      title: 'Capture Page as PDF',
      description: 'Render a public URL as an A4 PDF. Useful for archiving, reports, or printing.',
      inputSchema: {
        url: z.string().url().describe('The public URL to render as PDF'),
        block_ads_and_cookies: z.boolean().default(false).describe('Block common ad/tracker networks and hide GDPR cookie banners'),
        hide_selectors: z.array(z.string()).optional().describe('Optional CSS selectors to hide before rendering'),
      },
    },
    async ({ url, block_ads_and_cookies, hide_selectors }) => {
      try {
        const { data } = await run(() =>
          capturePdf({
            url,
            blockAdsAndCookies: block_ads_and_cookies,
            hideSelectors: hide_selectors,
            navTimeoutMs: opts.navTimeoutMs,
          })
        )

        return {
          content: [
            { type: 'text' as const, text: `PDF captured for ${url} (${(data.length / 1024).toFixed(1)} KB)` },
            {
              type: 'resource' as const,
              resource: {
                uri: `data:application/pdf;base64,${data.toString('base64')}`,
                mimeType: 'application/pdf',
                text: `PDF of ${url}`,
              },
            },
          ],
        }
      } catch (err) {
        if (err instanceof SsrfBlockedError) {
          return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true }
        }
        throw err
      }
    }
  )

  return server
}
