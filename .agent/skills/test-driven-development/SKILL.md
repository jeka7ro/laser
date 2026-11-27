---
name: test-driven-development
description: Use when implementing or changing pricing math, Belgian VAT/Peppol rules, participant modification limits, webhooks, exports, or security checks in Laser Magic. Enforces RED-GREEN-REFACTOR with `npm test`.
---

# Test-Driven Development (RED → GREEN → REFACTOR)

Inspired by `obra/superpowers` (`test-driven-development`) & `mattpocock/skills` (`/tdd`).

## The Iron Rule
Write the failing test FIRST before changing production code for any calculation, fiscal/legal invariant, security check, or bug fix.

## Workflow
1. **RED:** Add or extend a focused test in `tests/*.test.js` using Node's built-in `node:test` and `node:assert/strict`.
   Run `npm test` (or `node --test tests/<file>.test.js`) and **observe the exact failure** caused by the missing feature or bug.
2. **GREEN:** Write the minimal, clean production implementation in `src/` or `netlify/functions/` to make the test pass. No speculative over-engineering.
3. **REFACTOR:** Extract duplicated logic into pure helpers (e.g., `officeExport.js`, `billingEngine.js`, `store.js`) while keeping every assertion green.
4. **E2E VERIFICATION:** After unit tests pass (`npm test`), run `npm run build` and headless Chrome CDP suite `node run_mobile_cdp_audit.js` against the running Vite server before claiming completion.

## Mandatory Domains for Unit Tests (`tests/`)
- Split Belgian VAT (`6% / 12% / 21%`) rounding so `totalHt + totalVat === totalTvac` to exact cents.
- Modulo 97 structured communication (`+++XXX/XXXX/XXXXX+++`) validity.
- Peppol BIS Billing 3.0 UBL (`380` Invoice / `381` CreditNote with `BillingReference` & `0208` schemeID).
- `payment-webhook.mts` HMAC-SHA256 replay & signature validation.
- Multi-sheet `.xlsx` & `.pdf` binary generators (valid magic headers, sheet structure, XSS/CSV formula neutralization).
- GDPR Opt-In guard & Art. 17 PII anonymization preserving financial totals.
