---
name: ui-audit
description: Measure contrast, clipped text and horizontal overflow on Малая геодезия pages in both themes and at 375/768/1440 px. Use after any user-visible change, before UI/UX approval, or when a screen only appears after an interaction (calculator success, menus, dialogs) that axe in E2E never reaches.
---

# UI audit

Two scripts in this folder:

- `audit.js` — one JS expression that audits the page **as it is right now**: computed contrast of every
  visible text element (background layers composited, WCAG AA: 4.5:1, large text 3:1), text cut by an
  ancestor with `overflow: hidden/clip`, and page-level horizontal scroll.
- `run.mjs` — Playwright runner over pages × themes (light, dark) × widths (375, 768, 1440).

## When to use which

| Situation | Use |
|---|---|
| Static pages after a CSS change | `node .claude/skills/ui-audit/run.mjs --base http://localhost:3000 /calculator /contacts` (no paths = all public pages) |
| A state behind an interaction (calculator success, open mobile menu, error states) | Drive the page to that state in the browser tool, then evaluate `audit.js`; switch theme with `document.documentElement.dataset.theme = "dark"` and evaluate again |

Start the app first (`npm run dev` via the `malaya-dev` launch config, or `npm run build && npx next start -p 3100`).
`run.mjs` exits with code 1 when anything is found.

## Never send real leads while auditing

`npm run dev` loads `.env.local`, which may hold the real `DATABASE_URL` and Telegram token. To reach the
calculator success screen, stub the request in the page instead of submitting:

```js
window.fetch = ((real) => async (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  if (!url.endsWith("/api/leads")) return real(input, init);
  return new Response(JSON.stringify({ ok: true, leadId: "GEO-261123-AB12CD", persisted: false,
    telegram: { ok: false, configured: true, queued: false, delivered: false } }),
    { status: 200, headers: { "content-type": "application/json" } });
})(window.fetch.bind(window));
```

`persisted` / `telegram.delivered` select the screen state (`delivered`, `saved`, `unconfirmed`, see `lib/lead-delivery.ts`).

## Reading the result

- `contrast[]` — element, text, measured ratio, required ratio. Fix with theme tokens from `components/theme.css`
  (`--ink`, `--muted`, `--paper`, `--line`), never a new hard-coded grey. A hard-coded light `rgba(...)`
  background is the usual cause of unreadable text in the dark theme.
- `clipped[]` — text sticking out of a clipping container by `overBy` px. Typical cause: a grid/flex item grows to
  the min-content width of a long word (Russian headings at large sizes) → add `min-width: 0` on the items and a
  smaller `clamp()` size on narrow screens.
- `overflowX: true` — page scrolls sideways.

Limits: backgrounds from images/gradients are not seen (the solid colour under them is used); text inside `svg`
and `[data-ui-audit-skip]` is skipped; it does not replace axe (`tests/e2e/accessibility.spec.ts`) or keyboard checks.
