---
name: requesting-code-review
description: Pre-completion and pre-deploy quality gate adapted from obra/superpowers. Inspects diffs systematically for security, GDPR/Belgian compliance, XSS, and regressions before shipping.
---

# Requesting Code Review

Perform an isolated review of changes (`git diff`) before concluding major feature work or production releases.

## Review Checklist (Severity: Critical → Important → Minor)

### Critical (Block Ship)
- **XSS / Injection:** Any interpolated user string (`customerName`, `childName`, `specialNotes`, `voucherCode`, `billingAddress`) in `innerHTML` or printable HTML MUST pass through `escapeHtml()`. Exported cells in CSV/XLSX MUST neutralize `=`, `+`, `-`, `@` formulas while preserving negative numbers (`-20.50`).
- **Secret Leaks:** Zero `service_role`, PSP secrets, Brevo keys, or WhatsApp tokens with `VITE_` prefix or in browser `localStorage`.
- **GDPR & PII Leakage:** Zero child/parent PII exposed in `availability`, unauthenticated `?table=N` QR views, or generic webhooks (`child_birth_date`). Promotional sends gated on `marketingOptIn === true`.
- **Fiscal Integrity:** `totalHt + totalVat === totalTvac`, sequential non-colliding `FAC-`/`NC-`, credit note / archive blocking hard deletes on paid bookings.

### Important
- **Modularity & Single Source:** Shared constants (`legalConfig.js`), no duplicated pricing/tax calculators between server `.mts` and client `.js` without explicit alignment.
- **Popup-blocker & Offline Resilience:** Every critical export (`.pdf` / `.xlsx`) must support direct file download rather than relying solely on `window.open()`.
- **Demo/Prod Parity:** Dev simulators (`.stage-sim-btn`, demo vouchers, demo bookings) strictly fenced behind `IS_DEMO_MODE`.

### Verification Sign-off
- `npm test` passes 100%
- `npm run build` exits 0
- `esbuild --loader=ts` compiles all `netlify/functions/*.mts`
- `node run_mobile_cdp_audit.js` passes all functional, security, and viewport/HIG checks (0 runtime errors).
