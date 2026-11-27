---
name: laser-brand-guidelines
description: Brand, visual token, and UI consistency guidelines for Laser Magic across Admin Back-Office (Light/Dark HIG) and Client Booking/Portal/Table QR experiences. Adapted from anthropics/skills.
---

# Laser Magic Brand & UI Guidelines

Maintain strict visual separation between staff back-office clarity and client booking excitement, with zero external CDN dependencies.

## 1. Visual Surfaces
- **Admin Back-Office (`index.html`):** Apple HIG utility clarity.
  - Light default: Slate surfaces (`#F8FAFC` / `#FFFFFF`), Primary Brand Indigo `#23457C`, high-contrast `#0F172A` text.
  - Dark mode (`[data-theme="dark"]` & OS `prefers-color-scheme`): Deep slate surfaces (`#0B1120` / `#111827`) using `--lm-*` semantic tokens (`--lm-bg`, `--lm-surface`, `--lm-ink`, `--lm-err-ink`). Never hardcode light-only colors in dynamic JS rows.
- **Client Widget (`widget.html`) & Mobile Table QR (`order.html`):** Dark Cosmic Arcade (`#080D1A`) with energetic Electric Cyan (`#00E5FF`) & Magenta/Crimson highlights, clear contrast (`>= 4.5:1`).
- **Client Confirmation Portal (`confirm.html`):** Clean Light HIG (`#F4F7FB` / `#FFFFFF`, Indigo `#23457C`) optimized for printable timelines and invitations.

## 2. Hard Technical & Brand Rules
- **Self-Hosted Fonts & Official Brand Logo:** Never load `fonts.googleapis.com` or `fonts.gstatic.com`. Keep the original official Laser Magic brand logo (`Laser-Magic-Logo.png`) untouched everywhere — never replace or invent a custom logo SVG without explicit approval.
- **SVG-Only Iconography:** Zero Unicode emojis in UI controls/cards. Use crisp vector SVGs from `src/icons.js`.
- **Ergonomics & Accessible Modals:** All mobile touch targets `>= 44x44px` (`320px–1440px`), `tabular-nums` for prices/counters, native `<dialog closedby="any">` with `overscroll-behavior: contain` for legal modals (`legalConfig.js`).
- **Mandatory Legal Microcopy:** Never visually mute `obligation de paiement` CTA text or hide 14 allergens / `<16/<18` alcohol warnings on dark cards.
