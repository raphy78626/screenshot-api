// Pure HTML-to-PDF rendering using pdf-lib (zero native deps, zero @forge/* imports).
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { sha256 } from './evidence.js';

// WinAnsi-safe string — strip chars outside printable Latin-1 + ASCII control chars.
// WinAnsi encoding rejects 0x00-0x1F control chars, 0x7F DEL, and 0x80-0x9F C1 controls.
export function winAnsi(s) {
  return String(s || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x00-\xFF]/g, '?')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, ' ')
    .replace(/\r\n?/g, '\n');
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => {
      const code = parseInt(n, 10);
      return Number.isFinite(code) && code >= 32 && code <= 255 ? String.fromCharCode(code) : ' ';
    })
    .replace(/&[a-z]+;/gi, ' ');
}

function stripTags(s) {
  return decodeEntities(String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));
}

// Single-pass document-order HTML block parser.
// Returns Array<{ type: 'heading'|'paragraph'|'bullet'|'code'|'tablerow'|'image', text, level?, indent?, bold? }>
export function parseHtmlBlocks(html) {
  const blocks = [];
  const src = String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '');

  const blockRe =
    /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>|<pre[^>]*>([\s\S]*?)<\/pre>|<tr[^>]*>([\s\S]*?)<\/tr>|<li[^>]*>([\s\S]*?)<\/li>|<p[^>]*>([\s\S]*?)<\/p>|<img\b[^>]*>/gi;

  let lastIndex = 0;
  let match;

  while ((match = blockRe.exec(src)) !== null) {
    // Capture any non-tag text between matched blocks in its original position
    if (match.index > lastIndex) {
      const between = winAnsi(stripTags(src.slice(lastIndex, match.index)).replace(/\s+/g, ' ').trim());
      if (between) {
        blocks.push({ type: 'paragraph', text: between });
      }
    }
    lastIndex = blockRe.lastIndex;

    const [full, hLevel, hInner, preInner, trInner, liInner, pInner] = match;

    if (hLevel !== undefined) {
      const text = winAnsi(stripTags(hInner).replace(/\s+/g, ' ').trim());
      if (text) blocks.push({ type: 'heading', level: parseInt(hLevel, 10), text });
    } else if (preInner !== undefined) {
      const text = winAnsi(decodeEntities(preInner.replace(/<[^>]+>/g, '')).trim());
      if (text) blocks.push({ type: 'code', text });
    } else if (trInner !== undefined) {
      const cells = [];
      trInner.replace(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi, (_, cell) => {
        cells.push(winAnsi(stripTags(cell).replace(/\s+/g, ' ').trim()));
      });
      if (cells.length) {
        const isHeader = /<th\b/i.test(trInner);
        blocks.push({ type: 'tablerow', text: cells.join(' | '), bold: isHeader });
      }
    } else if (liInner !== undefined) {
      const text = winAnsi(stripTags(liInner).replace(/\s+/g, ' ').trim());
      if (text) blocks.push({ type: 'bullet', text, indent: 16 });
    } else if (pInner !== undefined) {
      // Preserve inline image alt text if a paragraph only contains an <img>
      if (/<img\b/i.test(pInner) && !stripTags(pInner).trim()) {
        const altMatch = pInner.match(/alt="([^"]*)"/i);
        const label = altMatch && altMatch[1] ? `[image: ${winAnsi(altMatch[1])}]` : '[image]';
        blocks.push({ type: 'image', text: label });
      } else {
        const text = winAnsi(stripTags(pInner).replace(/[ \t]+/g, ' ').trim());
        if (text) blocks.push({ type: 'paragraph', text });
      }
    } else if (/^<img\b/i.test(full)) {
      const altMatch = full.match(/alt="([^"]*)"/i);
      const label = altMatch && altMatch[1] ? `[image: ${winAnsi(altMatch[1])}]` : '[image]';
      blocks.push({ type: 'image', text: label });
    }
  }

  if (lastIndex < src.length) {
    const tail = winAnsi(stripTags(src.slice(lastIndex)).replace(/\s+/g, ' ').trim());
    if (tail) blocks.push({ type: 'paragraph', text: tail });
  }

  return blocks;
}

export async function generatePdf(page, viewHtml, sourceHash, capturedAt) {
  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const W = 595, H = 842, margin = 50, lineH = 14;
  const blue = rgb(0, 0.32, 0.8);
  const grey = rgb(0.42, 0.47, 0.55);
  const black = rgb(0.09, 0.17, 0.3);

  function wrapText(text, font, size, maxW) {
    const lines = [];
    for (const para of String(text || '').split('\n')) {
      const words = para.split(' ');
      let line = '';
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(test, size) > maxW && line) {
          lines.push(line);
          line = word;
        } else {
          line = test;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  function newPage() {
    const p = pdfDoc.addPage([W, H]);
    return { page: p, y: H - margin };
  }

  function drawText(ctx, text, font, size, color, indent = 0) {
    const maxW = W - margin * 2 - indent;
    const wrapped = wrapText(text, font, size, maxW);
    for (const line of wrapped) {
      if (ctx.y < margin + lineH) {
        const next = newPage();
        ctx.page = next.page;
        ctx.y = next.y;
      }
      ctx.page.drawText(line, { x: margin + indent, y: ctx.y, size, font, color });
      ctx.y -= lineH;
    }
  }

  const ctx = newPage();

  // Title
  drawText(ctx, winAnsi(page.title), fontBold, 16, blue);
  ctx.y -= 6;

  // Metadata block
  const baseUrl = (page._links?.base ?? '').replace(/\/wiki\/?$/, '');
  const webui = page._links?.webui ?? '';
  const meta = [
    ['Space', page.space?.key ?? '-'],
    ['Version', String(page.version?.number ?? '-')],
    ['Last modified', page.version?.when ?? '-'],
    ['Captured at', capturedAt],
    ['Source SHA-256', sourceHash],
    ['URL', webui ? winAnsi(`${baseUrl}/wiki${webui}`) : '-'],
  ];
  for (const [label, value] of meta) {
    if (ctx.y < margin + lineH) {
      const n = newPage();
      ctx.page = n.page;
      ctx.y = n.y;
    }
    ctx.page.drawText(`${label}: `, { x: margin, y: ctx.y, size: 9, font: fontBold, color: grey });
    const labelW = fontBold.widthOfTextAtSize(`${label}: `, 9);
    drawText(ctx, winAnsi(value), fontReg, 9, grey, labelW + 2);
    ctx.y -= 2;
  }

  // Divider
  ctx.y -= 6;
  ctx.page.drawLine({
    start: { x: margin, y: ctx.y },
    end: { x: W - margin, y: ctx.y },
    thickness: 0.5,
    color: grey,
  });
  ctx.y -= 14;

  // Structured body rendering in true document order
  const headingSizes = [0, 15, 13.5, 12.5, 12, 11.5, 11];
  const blocks = parseHtmlBlocks(viewHtml);

  if (blocks.length === 0) {
    drawText(ctx, '(no content)', fontReg, 11, grey);
  }

  for (const block of blocks) {
    if (ctx.y < margin + lineH * 2) {
      const n = newPage();
      ctx.page = n.page;
      ctx.y = n.y;
    }
    switch (block.type) {
      case 'heading': {
        ctx.y -= 4;
        const sz = headingSizes[block.level] ?? 11;
        drawText(ctx, block.text, fontBold, sz, black);
        ctx.y -= 2;
        break;
      }
      case 'paragraph':
        drawText(ctx, block.text, fontReg, 11, black);
        ctx.y -= 4;
        break;
      case 'bullet':
        drawText(ctx, `- ${block.text}`, fontReg, 11, black, block.indent ?? 16);
        break;
      case 'code': {
        const codeLines = block.text.split('\n');
        for (const cl of codeLines) {
          drawText(ctx, cl || ' ', fontMono, 9, black);
        }
        ctx.y -= 4;
        break;
      }
      case 'tablerow':
        drawText(ctx, block.text, block.bold ? fontBold : fontReg, 10, black);
        break;
      case 'image':
        drawText(ctx, block.text, fontReg, 10, grey);
        ctx.y -= 2;
        break;
      default:
        break;
    }
  }

  // Audit footer on every page (hash computed over final bytes below)
  const allPages = pdfDoc.getPages();
  const footer = winAnsi(`Captured for audit evidence - ${capturedAt}`);
  allPages.forEach((p, i) => {
    p.drawText(footer, { x: margin, y: 30, size: 7, font: fontReg, color: grey });
    p.drawText(`page ${i + 1} of ${allPages.length}`, { x: W - margin - 60, y: 30, size: 7, font: fontReg, color: grey });
  });

  const finalBytes = await pdfDoc.save();
  const finalBuf = Buffer.from(finalBytes);
  const pdfSha256 = sha256(finalBuf);

  return { buffer: finalBuf, pdfSha256 };
}
