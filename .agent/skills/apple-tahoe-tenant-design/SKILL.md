---
name: apple-tahoe-tenant-design
description: Portable macOS Tahoe (Apple HIG) & Liquid Glass design system skill with ZERO hardcoded brand colors. All accent colors dynamically derive from the active tenant's brand color (--tenant-accent) via CSS color-mix(), paired with true neutral Light/Dark surfaces (zero blue-slate tint), WCAG AA contrast enforcement, iOS Safari mobile guards, and Playwright visual QA rules.
---

# Apple Tahoe Multi-Tenant Design System (Zero Hardcoded Brand Colors)

Use this skill whenever building, styling, auditing, or refactoring UI in a **multi-tenant** web or desktop application.

> **Golden Rule of Color:** **NEVER hardcode a brand color** (`#047857`, `emerald-*`, `blue-*`, `indigo-*`, `violet-*`) for brand accents, primary buttons, active tabs, focus rings, or selected states. Every brand accent MUST resolve from **`--tenant-accent`** injected at runtime for the active tenant. All structural surfaces stay **100% true neutral** (pure alabaster `#F2F2F4` / `#FFFFFF` in Light Mode, pure Apple charcoal `#0C0C0E` / `#1C1C1E` in Dark Mode — **zero blue-slate tint**).

---

## 1. Dynamic Tenant Color Engine (1 Variable In → Full Palette Out)

Set **only two CSS variables** on `<html>` when a tenant loads (e.g., from DB/JWT/`configureTenantLegal`):

```js
export function applyTenantTheme(primaryHex, secondaryHex) {
  const hex = /^#[0-9a-fA-F]{6}$/.test(primaryHex) ? primaryHex : '#23457C';
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const toLinear = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

  // Automatic WCAG AA readable text on top of --tenant-accent
  const fg = luminance > 0.42 ? '#111113' : '#FFFFFF';

  const root = document.documentElement;
  root.style.setProperty('--tenant-accent', hex);
  root.style.setProperty('--tenant-accent-fg', fg);
  if (secondaryHex && /^#[0-9a-fA-F]{6}$/.test(secondaryHex)) {
    root.style.setProperty('--tenant-secondary', secondaryHex);
  } else {
    root.style.removeProperty('--tenant-secondary');
  }
}
```

---

## 2. Derived Tenant Scale & True Neutral Surfaces

- **Derived tokens via pure CSS `oklch` `color-mix()`:**
  - `--tenant-accent-hover`: `color-mix(in oklch, var(--tenant-accent) 86%, black)` (light) / `color-mix(in oklch, var(--tenant-accent) 84%, white)` (dark)
  - `--tenant-accent-text`: `color-mix(in oklch, var(--tenant-accent) 78%, white)` in dark mode for >= 4.5:1 readability
  - `--tenant-accent-soft`: `color-mix(in oklch, var(--tenant-accent) 10%, transparent)` (16% dark)
  - `--tenant-accent-border`: `color-mix(in oklch, var(--tenant-accent) 28%, transparent)` (36% dark)
- **Light neutral canvas:** `#F2F2F4` / `#FFFFFF` / `#F6F6F8`, text `#1D1D1F` / `#48484A` / `#636366`
- **Dark pure charcoal canvas:** `#0C0C0E` / `#1C1C1E` / `#262629`, text `#F5F5F7` / `#AEAEB2` / `#8E8E93` (ZERO `#0F172A` / `#1E293B` / `bg-slate-900` bluish tint!)
- **Semantic status colors (independent of tenant):** OK `#15803D` (`#34D399` dark), Warn `#B45309` (`#FBBF24` dark), Danger `#BE123C` (`#FB7185` dark).

---

## 3. Non-Negotiable Architecture & Craft Rules

1. **Two-Layer Separation (Apple Liquid Glass Rule):**
   - **Functional Layer (Glass):** Floating sidebar, sticky topbar, popovers, modal sheet headers (`backdrop-filter: blur(...) saturate(195%)`).
   - **Content Layer (Opaque Neutral):** Data cards, KPI tiles, tables, forms, modals. Never apply blur or tinted dark blue backgrounds to data cards or table cells.
2. **Dark Mode Purity:** Never use `#0F172A`, `#1E293B`, `bg-blue-950`, or `slate-900` bluish backgrounds on dark cards/modals. Always `#0C0C0E` / `#1C1C1E` neutral charcoal.
3. **10% Accent Restraint:** 90% neutral surfaces, max 1 prominent primary CTA per view, focus rings (`:focus-visible`), active tabs, table hover tint, and primary chart series derive from `--tenant-accent`.
4. **Typography & Numbers:** Native Apple system stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text"...`), `tabular-nums` on prices/KPIs/tables, zero external Google Fonts links.
5. **Responsive & Accessibility:**
   - Zero horizontal overflow (`320px–1920px`).
   - Mobile inputs `>= 16px` (`@media (max-width: 767px)`) to stop iOS Safari auto-zoom.
   - `prefers-reduced-transparency` and `prefers-reduced-motion` respected.
   - Every icon-only button has `type="button"` and `aria-label`.
   - Always test `applyTenantTheme()` across 3 extreme colors (`#0F172A`, `#FACC15`, `#E11D48`) in both Light & Dark mode and verify contrast `>= 4.5:1`.
