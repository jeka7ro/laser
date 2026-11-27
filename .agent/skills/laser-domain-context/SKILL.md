---
name: laser-domain-context
description: Activate before modifying pricing, Belgian legal/tax logic, VAT splits, Peppol invoicing, POSGARD workflows, booking slot rules, or Supabase/GDPR access control in Laser Magic.
---

# Laser Magic Domain Context & Invariants

Before planning or editing business logic, read [docs/GLOSSARY.md](../../../docs/GLOSSARY.md) to verify exact domain rules and legal invariants.

## Mandatory Pre-Edit Checks
1. **Belgian Company Identity:** Always source legal entity fields from `getLegalConfig()` / `BELGIAN_COMPANY_LEGAL` in `src/legalConfig.js` (never hardcode duplicate VAT/address strings). Support `configureTenantLegal()` overrides for SaaS multi-tenant readiness.
2. **Horeca / POSGARD Boundary:** Bar & snack receipts (`ticket TVA / GKS-SCE`) belong to on-site `POSGARD`. Web flows MUST retain:
   - EU 1169/2011 14 allergens disclosure (`HORECA_ALLERGENS_LIST`)
   - Strict `<16 / <18` alcohol blocking (`drinks_alcohol`) on children's birthday and school tables.
3. **Production Gateway Discipline (`!IS_DEMO_MODE`):**
   - Never relax `supabase_schema.sql` RLS policies for `anon`.
   - Never expose customer/child PII on unauthenticated Table QR (`order.html?table=N`) or availability calls.
   - Never show demo simulators (`.stage-sim-btn`) or demo gift vouchers when `IS_DEMO_MODE` is `false`.
4. **Accounting & GDPR Immutability:**
   - Never allow hard deletion of invoiced or deposit-paid bookings (`NC-YYYY-NNNN` credit note or fiscal archive required).
   - Promotional messaging requires explicit `marketingOptIn === true` and one-click `gdpr-optout` links.
