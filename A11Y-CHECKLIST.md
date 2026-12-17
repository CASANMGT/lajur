# Lavishome — Real-Device Accessibility & Visual Checklist (A11Y-02)

Status: **manual checklist documented; real-device execution still pending** (automated axe covers 22 routes in Playwright with serious/critical = 0 and landmark-unique = 0).

## Devices / browsers to cover
- [ ] iPhone Safari + VoiceOver (latest iOS)
- [ ] Android Chrome + TalkBack
- [ ] Windows desktop Chrome + NVDA (or Firefox + NVDA)
- [ ] macOS Safari + VoiceOver (optional)
- [ ] 360 × 740 and 390 × 844 viewports on real phones

## Flows to verify by hand
1. **Login & PIN**: focus order lands on account radio, PIN field; error alert announced; PIN visibility toggle has accessible name.
2. **Shell navigation**: skip link reaches `#main`; hamburger exposes focus trap, Escape closes; sidebar landmark names unique; active page announced with `aria-current`.
3. **Tabs & menus**: Produk & Varian tablist arrow keys; Pembayaran Masuk/Keluar tabpanel linkage; Kelola/Aksi menus Arrow keys, Home/End, Escape returns focus to trigger; `aria-expanded` mirrors open state.
4. **Tables**: captions present; `scope="col"`; horizontal scroll region keyboard accessible; mobile card stack exposes labels (`data-label` pseudo-content is visual only — verify screen reader still gets sensible column context from cell text/headers; flag if context is lost).
5. **Forms & modals**: focus enters modal, Tab cycles, Escape closes, focus returns to trigger; validation error announced via `role="alert"`; file inputs have labels; passphrase/lock modal explains irreversibility.
6. **Local encryption**: unlock screen keyboard order, error announcement, forgot-passphrase wipe confirm modal; print popup opens, external CSS loads, print/PDF buttons keyboard reachable.
7. **Contrast & motion**: check status badges, warnings, disabled buttons in bright sunlight; `prefers-reduced-motion` removes non-essential transitions (Playwright axe uses reduced motion).

## Visual regression checklist (baseline capture pending)
- [ ] Dashboard (desktop + 360px)
- [ ] Produk & Varian, Stok & Roll, Penjualan, Laporan (stacked mobile cards)
- [ ] Settings → Data privacy/encryption section
- [ ] Print popup (invoice + delivery label) and PDF output
- Capture baselines in Chromium Linux CI container so fonts/layout match CI.

## Known caveats
- CSS `::before { content: attr(data-label) }` stacked-card labels are not reliably read by screen readers; current mitigation is table captions + screen-reader-only column headers in captions? No — check whether each card cell retains header context; if not, add `aria-label` per cell during `stack-mobile` enhancement.
- Backup JSON export remains plaintext; encryption protects only browser storage at rest.
