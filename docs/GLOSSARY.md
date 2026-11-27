# Laser Magic — Domain Glossary & Architectural Invariants

Living project reference (*Single Source of Truth*) inspired by `mattpocock/skills` (`grill-with-docs` & `chief-of-staff`). Read this before changing pricing, Belgian legal notices, VAT rules, booking capacity, or authentication.

## 1. Legal Entity & Venue Addresses (`KDS Vilvoorde BV`)
- **Legal Entity:** `KDS Vilvoorde BV` (`BV / SRL`), **RPM/RPR Brussel** (Nederlandstalige afdeling)
- **BCE / KBO:** `0632.827.109` | **VAT:** `BE0632827109` (`BE 0632.827.109`)
- **Peppol Participant ID:** `0208:0632827109` (VAT fallback `9925:BE0632827109`)
- **Registered Seat (*Siège social* — mandatory on invoices & legal notices):** `Leuvensesteenweg 331, 1800 Vilvoorde, Belgique`
- **Venue Operating / Parking Access (*Accès joueurs & parking*):** `Schaarbeeklei 26, 1800 Vilvoorde`
- **Official Contacts:** Tel `+32 2 253 22 22`, Info `info@lasermagic.be`, Bookings `reservations@lasermagic.be`, Privacy `privacy@lasermagic.be`

## 2. Horeca & Fiscal Cash Register Separation (**POSGARD**)
- **POSGARD (`GKS / SCE` Black Box):** On-site physical fiscal cash register operated at reception by Laser Magic staff for Horeca VAT tickets (`ticket TVA`) and settling balances/bar tabs.
- **Web App Scope:** Records table orders (`Ardoise` / direct online pay), computes indicative VAT breakdowns (`12%` food on-site vs `21%` alcohol/drinks/leisure vs `6%` sport entry), displays mandatory **14 EU 1169/2011 allergens**, and blocks **alcoholic drinks on children's birthday/school tables** (`drinks_alcohol` hidden and server-rejected). Web UI never claims to replace `POSGARD` GKS tickets.

## 3. Core Scheduling & Pricing Terminology
- **5-Place / 30-Minute Grid:** Half-hour slots (`07:00–22:00`). Full hours (`10:00–16:00`) have **4 places active + 5th reserve place** (`[true, true, true, true, false]`) disabled until staff unlocks Place 5.
- **Cascade After 16:00 (`Cascade >16h`):** Evening birthday slots (`17:00–20:00`) remain closed to birthdays by default and unlock automatically when `16:00` / daytime reaches threshold.
- **Weekday Team Building Conflict:** On weekdays (`Mon–Fri`), if a Team Building / Corporate event occupies a slot, minor/birthday groups are blocked on that slot.
- **Option 7 Jours (`status = "option"`):** B2B instant quote holds a slot for 7 calendar days (`DEV-YYYY-NNNN` + Modulo 97 communication), then auto-expires via cron (`scheduled-automation.mts`) to `option_expired`.
- **3-Stage Participant Rules (Client Portal `confirm.html`):**
  - **Stage 1 (`weekly_open`, `> J-7` / `> J-15` B2B):** Free decrease down to `formulaMin`.
  - **Stage 2 (`last_week`, `J-7..J-1`):** B2C max drop `-3` kids from locked J-7 baseline (`-20%` B2B/buffet). Enforced both on client and authoritatively on server (`public-booking.mts`).
  - **Stage 3 (`day_j`):** Additional `-2` final tolerance B2C (`0` buffet). Client-side stage simulator pills (`.stage-sim-btn`) **must remain hidden outside `IS_DEMO_MODE`**.
- **Deposit Policy:** Fixed `20 €` B2C deposit (optional `100%` online); B2B `<30` days & `<30` pax `0 €` or `>30` pax invoiced.
- **Modulo 97 Structured Communication:** Format `+++XXX/XXXX/XXXXX+++`, checksum = `base10 % 97 || 97`.

## 4. Security, Privacy & GDPR Rules
- **RLS Lockdown:** `supabase_schema.sql` blocks `anon SELECT/UPDATE/DELETE` on bookings, clients, vouchers, settings. Public browser requests MUST go through `/.netlify/functions/public-booking` (`availability`, `get_portal`, `update_portal`, `table_info`, `table_order_submit`, `validate_voucher`).
- **`VITE_` Secret Rule:** Never put `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `MOLLIE_API_KEY`, `BREVO_API_KEY`, or WhatsApp tokens in `VITE_*` variables.
- **Table QR Redaction:** Public `?table=N` QR scans MUST NOT expose customer/child names (`verifiedBookingAccess = false`) without a valid `accessToken`.
- **Opt-In Enforcement:** `marketingOptIn` defaults to `false` (unchecked). Promotional emails & WhatsApp (`birthday_coupon`, etc.) are blocked by guard (`blockedByCompliance`) unless `marketingOptIn === true`.
- **Fiscal Non-Deletion:** Invoiced bookings or bookings with paid deposits cannot be hard-deleted (`credit_note_created` or `archived_fiscal_protection`, Art. 60 CTVA). GDPR Art. 17 anonymizes PII while keeping ledger amounts.
