import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { sha256, sanitizeFilename, buildManifestEntry, buildBundle, buildVerificationTxt } from '../src/evidence.js';
import { winAnsi, parseHtmlBlocks, generatePdf } from '../src/pdf.js';
import { isPaidLicense } from '../src/license.js';

test('parseHtmlBlocks preserves exact document order across mixed tags', () => {
  const html = `
    <h1>1. Security Policy</h1>
    <p>First paragraph introducing controls.</p>
    <pre><code>chmod 600 secrets.env</code></pre>
    <h2>2. Access Matrix</h2>
    <table>
      <tr><th>Role</th><th>Access</th></tr>
      <tr><td>Auditor</td><td>Read-only</td></tr>
    </table>
    <ul>
      <li>Review quarterly</li>
      <li>Revoke within 24h</li>
    </ul>
    <p><img alt="Architecture Diagram" src="/img/arch.png" /></p>
    <p>Final sign-off paragraph.</p>
  `;

  const blocks = parseHtmlBlocks(html);
  assert.deepEqual(
    blocks.map((b) => [b.type, b.text]),
    [
      ['heading', '1. Security Policy'],
      ['paragraph', 'First paragraph introducing controls.'],
      ['code', 'chmod 600 secrets.env'],
      ['heading', '2. Access Matrix'],
      ['tablerow', 'Role | Access'],
      ['tablerow', 'Auditor | Read-only'],
      ['bullet', 'Review quarterly'],
      ['bullet', 'Revoke within 24h'],
      ['image', '[image: Architecture Diagram]'],
      ['paragraph', 'Final sign-off paragraph.'],
    ],
  );
  assert.equal(blocks[4].bold, true);
  assert.equal(blocks[5].bold, false);
});

test('winAnsi normalizes smart quotes and dashes without throwing in pdf-lib', () => {
  const input = 'SOC 2 \u2014 \u201CTrust Services\u201D \u2018v2\u2019 \u2026 \uD83D\uDEE1';
  const cleaned = winAnsi(input);
  assert.equal(cleaned, 'SOC 2 - "Trust Services" \'v2\' ... ??');
});

test('generatePdf + buildBundle produces verifiable SHA-256 ZIP evidence bundle', async () => {
  const page = {
    id: 'p001',
    title: 'Information Security Policy',
    space: { key: 'SEC' },
    version: { number: 7, when: '2026-12-03T10:00:00Z', by: { displayName: 'Rahil Khan' } },
    _links: { base: 'https://example.atlassian.net/wiki', webui: '/spaces/SEC/pages/p001/InfoSec' },
  };
  const viewHtml = '<h1>Purpose</h1><p>Establishes SOC 2 controls.</p><ul><li>MFA enforced</li></ul>';
  const sourceHash = sha256(viewHtml);
  const capturedAt = '2026-12-03T12:00:00.000Z';

  const { buffer: pdfBuffer, pdfSha256 } = await generatePdf(page, viewHtml, sourceHash, capturedAt);
  assert.equal(pdfBuffer.subarray(0, 4).toString('utf8'), '%PDF');
  assert.equal(sha256(pdfBuffer), pdfSha256);

  const entry = buildManifestEntry(page, sourceHash, pdfSha256);
  assert.equal(entry.pageUrl, 'https://example.atlassian.net/wiki/spaces/SEC/pages/p001/InfoSec');
  assert.equal(entry.fileName, `${sanitizeFilename(page.title)}_v7.pdf`);

  const manifest = { exportedAt: capturedAt, exportedBy: 'Rahil Khan', tier: 'paid', pages: [entry] };
  const verificationTxt = buildVerificationTxt(manifest.pages);
  assert.match(verificationTxt, new RegExp(pdfSha256));

  const zipBuf = await buildBundle([
    { name: entry.fileName, data: pdfBuffer },
    { name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') },
    { name: 'VERIFICATION.txt', data: Buffer.from(verificationTxt, 'utf8') },
  ]);

  const unzipped = await JSZip.loadAsync(zipBuf);
  const extractedPdf = await unzipped.files[entry.fileName].async('nodebuffer');
  const extractedManifest = JSON.parse(await unzipped.files['manifest.json'].async('string'));

  assert.equal(sha256(extractedPdf), extractedManifest.pages[0].pdfSha256);
  assert.equal(extractedManifest.pages[0].sourceContentSha256, sourceHash);
});

test('isPaidLicense handles Forge backend isActive, bridge active, trials, and free/inactive states', () => {
  assert.equal(isPaidLicense({ isActive: true, type: 'COMMERCIAL' }), true);
  assert.equal(isPaidLicense({ isActive: true, isEvaluation: true }), true);
  assert.equal(isPaidLicense({ active: true, type: 'COMMERCIAL' }), true);
  assert.equal(isPaidLicense({ isActive: false, type: 'COMMERCIAL' }), false);
  assert.equal(isPaidLicense({ active: false, type: 'COMMERCIAL' }), false);
  assert.equal(isPaidLicense({ isActive: true, type: 'FREE' }), false);
  assert.equal(isPaidLicense({ isActive: true, type: 'free' }), false);
  assert.equal(isPaidLicense(null), false);
  assert.equal(isPaidLicense(undefined), false);
  assert.equal(isPaidLicense({}), false);
});
