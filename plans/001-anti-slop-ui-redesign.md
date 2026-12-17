# Plan 001: Redesign Extension Popup and Interstitial UI to Eliminate AI-Slop Aesthetics

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md`.
>
> **Drift check (run first)**: This workspace is not a git repository. Before
> editing any file, open the files listed in "Current state" and confirm the
> excerpts and element IDs below still match the live code; on a mismatch,
> treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: LOW
- **Depends on**: none
- **Category**: tech-debt
- **Planned at**: non-git workspace (no commit SHA), 2026-12-17

## Why this matters

Both the popup (`popup.html` / `popup.css` / `popup.js`) and the block interstitial (`blocked.html` / `blocked.css` / `blocked.js`) currently exhibit classic generated-UI ("AI slop") patterns: five identical bordered cards stacked vertically inside a narrow `380px` popup, navy-slate backgrounds with Tailwind-default blue, translucent glowing pill badges everywhere, warning-to-danger gradient progress bars, radial background spotlights, and a cramped multi-row domain list that renders disabled forms even while settings are locked. Replacing these with a calm, utilitarian zinc surface palette, crisp hairline dividers, unified status/lock controls, a two-tab popup layout (`Domain` | `Opsi`), tabular countdown typography, and proper `:focus-visible` accessibility makes the extension faster to scan and pleasant to use daily without changing any background logic or storage contracts.

## Current state

- `popup.html` (204 lines) — Five stacked `.card` sections:
  - Lines 11–23: `<header class="header">` with `#status-badge`, `#removed-count`.
  - Lines 25–55: `<section class="card protection-card">` with `#cooldown-panel` and `#toggle-protection-btn`.
  - Lines 57–91: `<section id="edit-lock-card" class="card edit-lock-card">` with `#edit-cooldown-panel`, `#unlock-edit-btn`, `#lock-edit-btn`.
  - Lines 93–134: `<section class="card">` containing `#domain-form` (always visible even when locked) and `#domain-list`.
  - Lines 136–164: `<section class="card">` containing `#exceptions-details`.
  - Lines 166–199: `<section class="card">` containing `#clean-now-btn`, `#opt-cooldown-seconds`, `#opt-startup`, `#opt-periodic`, `#last-cleaned`.
- `popup.css` (625 lines) — Generic dark-navy AI palette and heavy card/badge styling:
  ```css
  /* popup.css:1-17 */
  :root {
    --bg: #0f1117;
    --surface: #171b24;
    --surface-2: #1f2532;
    --border: #2a3142;
    --text: #eef2f7;
    --muted: #98a2b3;
    --primary: #3b82f6;
  ```
  - Lines 67–98: `.badge-*` classes using `rgba(..., 0.16)` pill fills.
  - Lines 192–197: `.progress-fill` using `linear-gradient(90deg, var(--warning), var(--danger))`.
  - Lines 338 & 356: `outline: none` on `.input` and `.select` with no `:focus-visible` rule.
- `popup.js` (911 lines) — Binds `els` (lines 23–62), manages `canEditSettings()` (lines 90–92), `renderProtectionSection()` (241–294), `renderEditLockSection()` (296–339), `renderDomainList()` (341–500), `renderExceptionList()` (502–540), `renderAll()` (569–597). Communicates with `background.js` via `chrome.runtime.sendMessage` (`REVOKE_PASS`, `CLEAN_NOW`) and `chrome.storage.local`.
- `blocked.html` (100 lines) — Single `.card` with `#mode-badge`, `.target-meta`, `#block-actions`, `#cooldown-idle-actions`, `#cooldown-counting-panel`, and `#duration-panel`.
- `blocked.css` (361 lines) — Radial gradient backdrop and floating modal card:
  ```css
  /* blocked.css:22-34 */
  body {
    margin: 0;
    min-height: 100vh;
    background: radial-gradient(circle at top, #181e2c 0%, var(--bg) 55%);
  ```
  - Lines 41–50: `.card` with `box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45)`.
  - Lines 168–173: `.progress-fill` with warning-to-danger gradient.
  - Lines 208–227: `.info-banner` and `.breakdown-banner` stacked colored boxes.
- `blocked.js` (412 lines) — Parses query params, validates `isSafeHttpUrl`, evaluates access via `evaluateUrlAccess`, renders `block` / `daily_limit` / `cooldown` stages (`idle`, `counting`, `choose_duration`), sends `GRANT_PASS` and `CLOSE_CURRENT_TAB`.

Repo conventions:
- Pure vanilla ES modules (`type="module"`), zero external dependencies, zero build step.
- Indonesian UI copy throughout (`Aktif`, `Dijeda`, `Blokir`, `Cooldown`, `History`, `Tutup Tab`, etc.).
- All domain/timer/limit rules live in `lib/domains.js` and must be imported rather than re-implemented.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Unit tests | `node --test` | exit 0, 12 tests pass |
| JS syntax check | `node --check background.js popup.js blocked.js lib/domains.js` | exit 0, no output |
| Manifest check | `node -e 'JSON.parse(require("fs").readFileSync("manifest.json", "utf8"))'` | exit 0, no output |

## Scope

**In scope** (the only files you may modify):
- `popup.html`
- `popup.css`
- `popup.js`
- `blocked.html`
- `blocked.css`
- `blocked.js`

**Out of scope** (do NOT touch):
- `background.js` — message handlers (`CLEAN_NOW`, `GRANT_PASS`, `REVOKE_PASS`, `CLOSE_CURRENT_TAB`) and `chrome.storage.local` schema must stay unchanged.
- `lib/domains.js` — pure domain/cooldown/limit logic is already tested and complete.
- `manifest.json` — permissions and entry points do not change.
- `tests/domains.test.mjs` — keep existing unit tests untouched.

## Design Specification (Target Visual System)

Apply this exact visual language across both `popup.css` and `blocked.css`:

1. **Flat Zinc Palette (no navy-blue tint, no radial spotlights, no drop-shadow bloom)**:
   - `--bg: #111113`
   - `--surface: #18181b`
   - `--surface-2: #202024`
   - `--surface-hover: #27272c`
   - `--border: #2a2a30`
   - `--border-strong: #3a3a42`
   - `--text: #f4f4f5`
   - `--muted: #a1a1aa`
   - `--subtle: #71717a`
   - `--accent: #f4f4f5` (primary action ink on dark, with `#111113` text — crisp monochrome primary CTA, or `#3b82f6` avoided completely!)
   - `--accent-soft: rgba(244, 244, 245, 0.08)`
   - `--ok: #22c55e` (used strictly for the `6px` status dot and re-enable button, never as translucent pill fill)
   - `--amber: #f59e0b` (used strictly for cooldown progress bar, active pass timer text, and warning dot)
   - `--danger: #ef4444` (used strictly for block dot, exhausted quota text, and destructive confirmation)
2. **Typography & Numbers**:
   - System sans stack (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`) for UI prose.
   - `font-variant-numeric: tabular-nums;` on every countdown timer, quota counter, and stat readout (`#removed-count`, `#cooldown-timer`, `#edit-cooldown-timer`, `#cooldown-remaining`, `.pass-badge`, `.item-meta`).
   - `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` for `code`, `.domain-pill` / domain names where helpful, and `.target-url`.
3. **Anti-Slop Structural Rules**:
   - **No glowing pill badges**: Replace `.badge-*` translucent pills with compact status rows containing a `6px` colored dot (`.status-dot`) + crisp uppercase/medium micro-label (`11px`, `letter-spacing: 0.04em`).
   - **No gradient progress bars**: Progress bars must be solid `3px` or `4px` tracks (`#27272c`) with a flat solid fill (`var(--amber)` for cooldowns, `var(--danger)` for pause-protection cooldown, `var(--accent)` for normal quota).
   - **No redundant stacked boxes**: Group popup sections using clean `1px solid var(--border)` horizontal dividers inside a flat shell rather than 5 separate floating rounded cards.
   - **Accessibility**: Add `:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }` on all interactive controls (`button`, `input`, `select`, `[role="tab"]`), and disable animations/transitions under `@media (prefers-reduced-motion: reduce)`.

## Steps

### Step 1: Restructure `popup.html` into a compact header, unified status/lock bar, and 2-tab layout

Rewrite `popup.html` keeping every functional control ID intact (or explicitly updated in Step 3) while eliminating the 5-card stack:

1. **Top Header (`header.topbar`)**:
   - Left: Title (`History Remover`) + inline status indicator (`<span class="status-pill-inline"><span id="status-dot" class="status-dot"></span><span id="status-badge">Aktif</span></span>`).
   - Right: Compact numeric counter (`<span id="removed-count" class="stat-num">0</span> <span class="stat-unit">dihapus</span>`).
2. **Unified Guard Strip (`section.guard-strip`)** (replaces both `.protection-card` and `#edit-lock-card`):
   - Top row:
     - Left: Concise 1-line state summary (`#protection-desc`, e.g., `"Proteksi aktif · Pengaturan terkunci"` or `"Proteksi aktif · Mode edit terbuka"` or `"Proteksi nonaktif"`).
     - Right: Two compact inline action buttons:
       - `#unlock-edit-btn` (`Edit (30d)`) / `#lock-edit-btn` (`Kunci Edit`, hidden until unlocked)
       - `#toggle-protection-btn` (`Jeda` when active, `Aktifkan` when paused)
   - Inline collapsible drawers directly below (both `.hidden` by default):
     - `#cooldown-panel` (10s disable-protection countdown with `#cooldown-hint`, `#cooldown-bar`, `#cooldown-timer`, `#cancel-cooldown-btn`).
     - `#edit-cooldown-panel` (30s unlock-edit countdown with `#edit-cooldown-bar`, `#edit-cooldown-timer`, `#cancel-edit-cooldown-btn`).
   - Keep `#edit-lock-card` or `#edit-lock-badge` only if referenced by `popup.js`; update `popup.js` in Step 3 so there are no null-element references.
3. **Segmented Tab Bar (`nav.tabs`, `role="tablist"`)**:
   - Tab 1 (`#tab-domains-btn`, `role="tab"`, `aria-selected="true"`): `Domain` + `<span id="domain-count" class="tab-count">0</span>`
   - Tab 2 (`#tab-options-btn`, `role="tab"`, `aria-selected="false"`): `Opsi & Pengecualian` + `<span id="exception-count" class="tab-count">0</span>`
4. **Tab Panel 1 (`#panel-domains`, `role="tabpanel"`)**:
   - `#domain-form` wrapped in a container `#domain-add-wrap` that is hidden (`class="hidden"`) when settings are locked (`!canEditSettings()`), and shown cleanly when unlocked (`canEditSettings()`), with a subtle 1-line hint `#domain-locked-hint` (`"Klik Edit (30d) di atas untuk menambah atau mengubah domain."`) when locked.
   - Inside `#domain-form`: domain `#domain-input`, `#domain-mode-select`, `#domain-limit-input` (compact inline `mnt/hari`), and `#domain-add-btn`.
   - `#domain-error` and `<ul id="domain-list" class="domain-list"></ul>`.
5. **Tab Panel 2 (`#panel-options`, `role="tabpanel"`, `hidden`)**:
   - **Pembersihan** group: `#clean-now-btn` (`Bersihkan History Lama`), `#clean-feedback`, `#last-cleaned`.
   - **Preferensi** group: `#opt-cooldown-seconds` (`10`, `15`, `20`, `30`, `45`, `60` detik), `#opt-startup`, `#opt-periodic`.
   - **Pengecualian Subdomain** group: description, `#exception-form` (`#exception-input`, `#exception-add-btn`), `#exception-error`, `<ul id="exception-list" class="exception-list"></ul>`.

**Verify**: `node -e 'const fs=require("fs"),h=fs.readFileSync("popup.html","utf8");["status-badge","removed-count","toggle-protection-btn","unlock-edit-btn","lock-edit-btn","domain-form","domain-list","exception-form","exception-list","clean-now-btn","opt-cooldown-seconds","opt-startup","opt-periodic"].forEach(id=>{if(!h.includes("id=\""+id+"\""))throw new Error("Missing "+id)});console.log("popup.html OK")'` → prints `popup.html OK` and exits 0.

### Step 2: Author crisp, anti-slop `popup.css`

Rewrite `popup.css` implementing the flat zinc visual system:

- Width: `380px`, `background: var(--bg)`, `color: var(--text)`.
- Replace `.card` boxes with `.topbar`, `.guard-strip`, `.tabs`, and `.panel` separated by `1px solid var(--border)` hairlines and generous vertical rhythm (`12px`–`14px` horizontal padding).
- Segmented `.tabs` control: dark recessed `#18181b` track with `1px solid var(--border)`, `padding: 3px`, active tab `[aria-selected="true"]` uses `#27272c` surface with `var(--text)` color.
- Domain list rows (`.domain-row`):
  - Clean `border-bottom: 1px solid var(--border)` list items (no box-inside-box clutter), with subtle hover tint (`var(--surface)`).
  - Top line: `.domain-name` (left) + compact `.select-mode` and `.icon-btn` remove button (right).
  - Secondary meta line: `.domain-meta` showing quota (`15 / 60 mnt` or `Tanpa batas`) and inline `.quota-track` (`2px` thin bar when daily limit > 0), plus `.pass-inline` (`Terbuka · sisa Xm Yd` + `[Kunci]` button) when an active pass exists.
  - Inline `.limit-editor` shown cleanly on a single compact row only when `editable === true`.
- Solid `3px` progress tracks for cooldowns (`var(--amber)` for edit lock, `var(--danger)` for pause-protection).
- Add `:focus-visible` styles and `@media (prefers-reduced-motion: reduce)`.

**Verify**: `node -e 'const fs=require("fs"),c=fs.readFileSync("popup.css","utf8");if(c.includes("linear-gradient")||c.includes("#0f1117"))throw new Error("Slop styles remain");if(!c.includes(":focus-visible")||!c.includes("tabular-nums"))throw new Error("Missing polish rules");console.log("popup.css OK")'` → prints `popup.css OK` and exits 0.

### Step 3: Update `popup.js` for the unified guard strip, 2-tab switching, and clean domain rows

Update `popup.js` while keeping all `chrome.storage.local` keys, `lib/domains.js` imports, and `chrome.runtime.sendMessage` calls unchanged:

1. Update `els` to match the restructured `popup.html` (`statusDot`, `tabDomainsBtn`, `tabOptionsBtn`, `panelDomains`, `panelOptions`, `domainAddWrap`, `domainLockedHint`, etc., removing dead `#edit-lock-card` / `#edit-lock-badge` references).
2. Add tab switching (`setActiveTab("domains" | "options")`) toggling `aria-selected` on tab buttons and `.hidden` on `#panel-domains` / `#panel-options`.
3. Update `renderProtectionSection()` and `renderEditLockSection()` (or combine cleanly while preserving independent 10s & 30s timers):
   - Set `#status-dot` class (`is-active` / `is-paused`), `#status-badge` text (`Aktif` / `Dijeda`), and concise 1-line `#protection-desc`.
   - When `cooldownState === "counting"` (disabling protection), hide `#unlock-edit-btn` / disable it so only one drawer is active at a time; when `editLockState === "counting"`, show `#edit-cooldown-panel` cleanly.
   - Update `renderAll()` to toggle `#domain-add-wrap` visibility (`hidden` when `!editable`) and `#domain-locked-hint` (`hidden` when `editable`), and disable `#exception-input`, `#exception-add-btn`, `#opt-cooldown-seconds` when `!editable`.
4. Update `renderDomainList()`:
   - Remove `.item-row` card chrome; render clean `.domain-row` items.
   - When `limitMinutes > 0`, render a tiny `2px` `.quota-track` reflecting `Math.min(100, (usage.usedMinutesToday / limitMinutes) * 100)` alongside `Batas ${limitMinutes} mnt · Terpakai ${usage.usedMinutesToday} mnt`.
   - Keep `data-pass-domain` on the pass countdown span so the existing 1-second `syncPassTicker()` continues updating live remaining time.
   - Keep the compact per-row `.limit-editor` rendered only when `editable === true`.
5. Keep all `unload` cleanup (`cooldownIntervalId`, `stopEditCooldownTimer()`, `stopPassTicker()`).

**Verify**: `node --check popup.js` → exits 0 with no output.

### Step 4: Redesign `blocked.html` and `blocked.css` for a calm, high-craft interstitial

Rewrite `blocked.html` and `blocked.css` with the same flat zinc aesthetic:

1. **Canvas & Container**:
   - `body`: flat `var(--bg)` (`#111113`), no radial spotlight gradient.
   - `.gate-card`: `max-width: 440px`, `background: var(--surface)`, `border: 1px solid var(--border)`, `border-radius: 12px`, `padding: 28px`, **no** heavy `box-shadow` bloom.
2. **Top Meta & Target Header**:
   - `.gate-header`: left `.mode-indicator` (`<span id="mode-dot" class="status-dot"></span><span id="mode-badge" class="mode-label">Blokir Penuh</span>`), right `<span class="brand-tag">History Remover</span>`.
   - `#page-title` (`20px`, `font-weight: 600`, tight tracking).
   - `.target-box`: subtle hairline box (`background: var(--bg)`, `border: 1px solid var(--border)`) displaying `#domain-pill` as clean prominent domain text (`14px`, monospace/semibold, no glowing blue pill) and `#target-url` below in `12px` muted monospace.
3. **Calm Quota & Breakdown Presentation**:
   - Replace `.info-banner` (blue alert box) with `.quota-meter` (`#idle-quota-wrap` / `#duration-quota-wrap` or shared `#quota-meter`): clean label `#quota-text` + thin `4px` `.quota-track` bar (`#quota-fill`).
   - Replace `.breakdown-banner` (yellow alert box) with subtle muted `.breakdown-note` (`12px`, `color: var(--muted)` with `1px` left border `var(--amber)`).
4. **Counting Stage (`#cooldown-counting-panel`)**:
   - Large centered tabular countdown display (`#cooldown-big-number` e.g. `20` at `40px` `tabular-nums` + `detik` unit) above the calm `3px` solid progress bar (`#cooldown-progress`), with `#cooldown-remaining` text and `#paused-note`.
5. **Duration Picker (`#duration-panel`)**:
   - Clean 3-column segmented `.preset-grid` (`5 menit`, `10 menit`, `15 menit`) + `#remainder-preset-btn` when `1 <= remainingDailyMinutes < 5`.
   - Selected state uses crisp `1px solid var(--amber)` border and `var(--surface-2)` background (no translucent yellow glow).
   - Primary confirm button (`#confirm-open-btn`) uses solid high-contrast style; cancel/close buttons use clean secondary/ghost styles.
   - Add `:focus-visible` and `@media (prefers-reduced-motion: reduce)`.

**Verify**: `node -e 'const fs=require("fs"),h=fs.readFileSync("blocked.html","utf8"),c=fs.readFileSync("blocked.css","utf8");["mode-badge","page-title","domain-pill","target-url","page-desc","block-actions","cooldown-idle-actions","cooldown-counting-panel","cooldown-progress","cooldown-remaining","duration-panel","confirm-open-btn"].forEach(id=>{if(!h.includes("id=\""+id+"\""))throw new Error("Missing "+id)});if(c.includes("radial-gradient")||c.includes("linear-gradient")||c.includes("20px 50px"))throw new Error("Slop styles remain");console.log("blocked UI OK")'` → prints `blocked UI OK` and exits 0.

### Step 5: Update `blocked.js` to drive the new quota meter, mode dot, and big countdown readout

Update `blocked.js` keeping all access evaluation, visibility-pause timer logic, and `GRANT_PASS` / `CLOSE_CURRENT_TAB` messaging identical:

1. Add `els` references for `#mode-dot`, `#cooldown-big-number`, `#quota-meter`, `#quota-text`, `#quota-fill` (updating/removing `#idle-quota-info` and `#duration-quota-info` if consolidated into `#quota-meter`, or updating both cleanly).
2. In `render()`:
   - Toggle `#mode-dot` class (`is-danger` for `block` and `daily_limit`, `is-amber` for `cooldown`).
   - When `dailyLimitMinutes > 0 && remainingDailyMinutes !== null` and `activeAction === "cooldown"`, show `#quota-meter` with `Sisa kuota hari ini: ${remainingDailyMinutes} / ${dailyLimitMinutes} menit` and set `#quota-fill` width to `${Math.min(100, (usedMinutesToday / dailyLimitMinutes) * 100)}%`.
   - Hide `#quota-meter` when unlimited (`dailyLimitMinutes <= 0`) or in `block`/`daily_limit` views.
3. In `renderCountingProgress()`:
   - Update `#cooldown-big-number` with `String(remainingSec)` alongside `#cooldown-remaining` (`${remainingSec} detik lagi`) and `#cooldown-progress`.
4. Keep `storage.onChanged`, `visibilitychange`, and `unload` listeners intact.

**Verify**: `node --check blocked.js` → exits 0 with no output.

## Test plan

Since the extension UI (`popup.js`, `blocked.js`) runs against Chrome Extension DOM/APIs and unit tests cover pure domain logic in `lib/domains.js`:

- Run the existing pure-logic test suite (`node --test`) to confirm zero regressions in `lib/domains.js` contracts used by `popup.js` and `blocked.js`.
- Run syntax checks on all 4 JS modules (`node --check background.js popup.js blocked.js lib/domains.js`).
- Run a static DOM-to-JS ID integrity check verifying every `document.getElementById("...")` in `popup.js` and `blocked.js` exists in `popup.html` and `blocked.html` respectively (catches broken selectors after restructuring).

## Done criteria

Machine-checkable. ALL must hold:

- [ ] `node --test` exits 0 (all 12 tests pass)
- [ ] `node --check background.js popup.js blocked.js lib/domains.js` exits 0
- [ ] `node -e 'JSON.parse(require("fs").readFileSync("manifest.json", "utf8"))'` exits 0
- [ ] Every `document.getElementById(...)` in `popup.js` exists in `popup.html`, and every `document.getElementById(...)` in `blocked.js` exists in `blocked.html` (verified by node script exit 0)
- [ ] `grep -rnE "linear-gradient|radial-gradient|#0f1117|#3b82f6" popup.css blocked.css` returns no matches
- [ ] `grep -rn "focus-visible" popup.css blocked.css` returns matches in both files
- [ ] `background.js`, `lib/domains.js`, `manifest.json`, and `tests/domains.test.mjs` were NOT modified
- [ ] `plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- Any file in "Current state" has different IDs or structure than excerpted above.
- Any verification command fails twice after a reasonable fix attempt.
- A UI change appears to require altering `background.js` message types (`CLEAN_NOW`, `GRANT_PASS`, `REVOKE_PASS`, `CLOSE_CURRENT_TAB`), `lib/domains.js` exports, or `chrome.storage.local` keys.
- `popup.js` or `blocked.js` throws a missing-DOM-element error during ID parity verification.

## Maintenance notes

- **Extension rename**: If the user later renames the extension from "History Remover" (e.g., to "FocusGuard" or "MindfulBlock"), update `<title>` and header brand text in `popup.html` and `blocked.html` alongside `manifest.json`.
- **Reviewer focus**: Verify that `popup.js` never relies on `document.getElementById` returning non-null for elements inside hidden tabs, and that switching tabs does not cancel or desync active 10s/30s/1s intervals.
- **Deferred out of scope**: Automated headless browser (Playwright/Puppeteer) screenshot tests for extension pages, as this repo has no `package.json` or browser test runner installed.

