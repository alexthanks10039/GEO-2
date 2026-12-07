---
name: malaya-design
description: Design system and workflow for user-visible work on the Малая геодезия site — visual language, theme tokens, where CSS goes among the five layered stylesheets, component patterns, Russian UI copy rules and how to verify. Use before changing any page, component style, copy or screen state, and when asked to "finish/improve the design".
---

# Малая геодезия — design

The site already has a fixed visual direction (AGENTS.md): technical / geospatial, restrained, dark with the acid
accent, high information density, animated geospatial visuals on the homepage, no decorative space imagery.
**Extend it, do not restyle it.** General design skills (e.g. `frontend-design`) apply only inside this direction.

## Where "finish the design" work comes from

1. `docs/ROADMAP.md`, stage 5 (UX-*, A11Y-*, PERF-*, EDIT-*, PUCK-*) and stage 4 items owned by ui-ux.
2. `docs/ux-audit/baymard-inspired-2026-10-22.md` — numbered findings; check each against the code, many are fixed.
3. A sweep with the `ui-audit` skill (`.claude/skills/ui-audit/`): static pages with `run.mjs`, and every
   interaction-only state (calculator steps and success states, mobile menu, errors) with `audit.js` in the browser.

Pick user-facing items first; Studio internals (A11Y-3, DEBT-3) come after.

## Tokens (`components/theme.css`, both themes)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | #eceee7 | #0b0f0c | page |
| `--paper` | #f9faf4 | #121812 | cards, panels, any surface with text |
| `--ink` | #10130f | #f1f5ed | text |
| `--muted` | #5b6359 | #9aa59a | secondary text (passes AA on `--paper` in both themes) |
| `--line` | #d0d4c8 | #2c352d | borders, dividers |
| `--dark` | #0c100d | #070a08 | dark sections, primary button |
| `--acid` | #d9ff52 | #d9ff52 | accent; text on it is always dark (#10130f) |
| `--acid-soft` | #efffbc | #253016 | soft accent surface |
| `--blue` | #b8c5ff | #b8c5ff | secondary state accent |

Rules: surfaces with text use `var(--paper)`/`var(--bg)`, never a literal light `rgba(246,247,242,…)` —
that is how the calculator success details became invisible in the dark theme (contrast 1.03). A state colour
must be backed by words (the success screen uses `--state` + an eyebrow and a notice that say what happened).

Type: Inter (system fallback) for everything; `.eyebrow` = 10px monospace, uppercase via CSS — write eyebrow
text in sentence case in JSX. Headings are large and tight; at ≤650px check long Russian words
("Предварительный" at 41px is wider than a 375px card) — use `clamp()` and `min-width: 0` on grid items.

## CSS layers (load order from `app/layout.tsx`)

`app/globals.css` → `app/product-polish.css` → `components/ui-polish.css` → `components/theme.css` →
`components/design-sprint.css` → Studio sheets; `components/contact-form.css` is imported by its component.

- Search before adding: `npm run ai:search -- "<selector>"`; the same selector often exists in 2–3 layers.
- Prefer editing the existing rule in `globals.css`. When a later layer wins, raise specificity locally
  (`.calculator-success.calculator-success-rich h2`) rather than `!important`.
- Theme-specific overrides live in `components/theme.css` under `html[data-theme="dark"]`.
- Never add a new layer; consolidation is DEBT-4.

## Component patterns

- Buttons: `.button` + `.button-dark` (primary) / `.button-light` / `.button-ghost` (secondary); icon first, 16px, `aria-hidden`.
- Cards: `.info-card`, `.choice` (selectable, `aria-pressed`), `.tag`; two-column pages use `.detail-grid`.
- Page header: `.page-title` with `.eyebrow`, `h1`, one lead paragraph.
- Contact fallback: `ContactForm` (`components/contact-form.tsx`, section `#contact`) on `/` and `/contacts`;
  link to `/contacts#contact` wherever a visitor might be stuck.
- Calculator success screen: three states from `lib/lead-delivery.ts` (`delivered`, `saved`, `unconfirmed`),
  rendered by `components/calculator-success.tsx` (copy and icon per state in its `DELIVERY_COPY`).
- Editable text on public pages carries `data-edit-field` (see AGENTS.md rule 4); keep it when restructuring markup.

## Copy (Russian UI)

- Plain verbs, sentence case, from the visitor's side ("Заказать обратный звонок", not "Отправить форму").
- Say what happened and what to do next; never claim delivery the API did not confirm.
- Never invent phone numbers, addresses, prices, deadlines or guarantees — ask the owner; use the contact form instead.

## Verify before handing off

1. `npm run typecheck && npm run lint && npm run test:unit` (lint warnings may only go down from 22).
2. `ui-audit`: `node .claude/skills/ui-audit/run.mjs --base http://localhost:3000 <changed pages>` = "no findings",
   plus `audit.js` on each interaction state you touched, in both themes, at 375 and 1440.
3. Look at it: screenshots at 375 and 1440 in both themes; reduced motion; keyboard focus visible.
4. E2E for the behaviour (`tests/e2e/*.spec.ts`) — a fixed bug gets a regression test.
5. Update `docs/ROADMAP.md` statuses and `CHANGELOG.md`; run `npm run ai:index` if a route, module or env var was added.
