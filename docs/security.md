# Security Policy — Audit Evidence Exporter for Confluence

**Effective date:** 2026-12-07
**Security contact:** raphy78626@gmail.com

---

## Architecture & Runs on Atlassian

**Audit Evidence Exporter for Confluence** is built natively on **Atlassian Forge** (`nodejs22.x`).

- **Zero external egress:** The app declares no external fetch permissions, makes no outbound network calls, and does not send any Confluence content, metadata, or telemetry to external servers.
- **Tenant-local processing:** PDF generation, SHA-256 cryptographic hashing, and ZIP bundling execute entirely inside Atlassian's Forge serverless runtime within your Atlassian tenant boundary.
- **Multi-tenant isolation:** Execution contexts and Forge Key-Value Storage (KVS) are strictly isolated per Confluence Cloud installation by the Atlassian Forge platform.

---

## Authentication, Authorization & Least Privilege

- **User-scoped interactive access:** All interactive Confluence API calls execute under the calling user's identity (`api.asUser()`). The app explicitly verifies Confluence content permissions (`canRead` before exporting pages; `canUpdate` before attaching an export ZIP to a page) so users can never export or modify pages they do not have permission to access.
- **Scheduled captures:** When a licensed user enables optional weekly scheduled capture, the background trigger runs only for the explicitly configured space and page IDs. Viewing or deleting a schedule is restricted to authorized users.
- **Declared Forge OAuth scopes:**

| Scope | Purpose |
|---|---|
| `read:page:confluence` | Read selected Confluence pages to render timestamped PDFs |
| `read:space:confluence` | List spaces and resolve space keys for the bundle manifest |
| `read:space-details:confluence` | Read space metadata for space-level exports |
| `read:user:confluence` / `read:confluence-user` | Resolve page author display names for the audit manifest |
| `read:confluence-content.permission` | Enforce per-page read/update permission checks |
| `write:confluence-file` | Attach exported ZIP bundles to a Confluence page when requested |
| `storage:app` | Store optional weekly schedule config and numeric usage counters in tenant-scoped Forge KVS |

---

## Data Protection, Encryption & Retention

- **Encryption in transit and at rest:** All traffic between Confluence, the Forge runtime, and Forge KVS is encrypted in transit (TLS 1.2+) and at rest (AES-256) by Atlassian's Forge infrastructure.
- **Data minimization:** No Confluence page content, PDF files, or user email addresses are stored by the app. Only optional weekly schedule metadata and aggregate numeric export counts are stored in your tenant's Forge KVS.
- **Retention & deletion:** You can delete a saved schedule at any time from the app UI. Uninstalling the app from your Confluence site removes all app-managed KVS data.

---

## Evidence Integrity Verification

Every exported ZIP bundle contains:
- Timestamped PDFs stamped with Confluence version, space key, capture time (UTC), and source hash.
- `manifest.json` recording the SHA-256 digest of both source content and final PDF bytes.
- `VERIFICATION.txt` with standard `shasum -a 256` and PowerShell `Get-FileHash` commands so auditors can independently verify file integrity without any proprietary tool.

---

## Secure Development & Vulnerability Management

- **Automated testing & CI:** Code changes are verified via automated unit tests and static analysis before deployment to Forge production.
- **Dependency hygiene:** Dependencies are minimized, pinned, and audited regularly (`npm audit`) to remediate known CVEs promptly.
- **Atlassian Marketplace security compliance:** The app is maintained in alignment with Atlassian Marketplace Security Requirements, including EcoScanner / Forge Security Requirements Testing (FSRT).

---

## Vulnerability Disclosure & Incident Response

If you discover a potential security vulnerability or suspect a security incident involving Audit Evidence Exporter for Confluence, please report it immediately to **raphy78626@gmail.com** with reproduction steps and impact details.

- **Acknowledgement:** We acknowledge security reports within **48 hours**.
- **Remediation:** Confirmed vulnerabilities are prioritized and patched in accordance with Atlassian Marketplace Security Bug Fix SLA timelines.
- **Incident notification:** In the event of a confirmed security incident affecting customer data, we will notify affected customers and Atlassian within **72 hours** with scope, impact, and remediation details.

---

## Related Documentation

- [Privacy Policy](https://raphy78626.github.io/screenshot-api/privacy)
- [Product Documentation](https://raphy78626.github.io/screenshot-api/audit-evidence/)
- [Atlassian Trust Center](https://www.atlassian.com/trust)
