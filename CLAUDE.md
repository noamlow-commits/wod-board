# CLAUDE.md — WOD Board (CrossFit Gush Etzion)

## Project Overview
CrossFit gym display app. Three surfaces:
- `index.html` — Main board projected on gym TV (1080p)
- `score.html` — Mobile score entry (athletes scan QR code)
- `my.html` — Personal athlete profile
- `coach.html` — Coach management page
- `apps-script-code.js` — Google Apps Script backend (reference file — deployed manually via Google)
- `gym-pin.js` — Shared PIN lock screen component (included in all pages)

## Stack
- Static HTML/JS/CSS — no build step, no bundler, no npm
- Hosted on GitHub Pages (`noamlow-commits.github.io/wod-board/`)
- Backend: Google Apps Script (serverless, deployed on coach's Google Sheet)
- Database: Google Sheets tabs (Results, Lifts, Benchmarks, PRs, Athletes, etc.)

## Production Credentials (do not hardcode — stored in board settings UI)
- Coach's Sheet ID: `1EgwRwRJ6vyPOYAQ5wxtVZ4RB4AH2usr-jalNpPDt8hQ`
- Tab name: "גיליון 1"
- Apps Script URL: stored in localStorage, changes on every new deployment
- GYM PIN: `1986` | Coach password: `cfgush2026`

## Testing

`node test/verify-board.mjs` — parser/timer **detection** regression test (golden
snapshots of the real in-page parser against fixture sheets). Run after any
parser/timer change; `--update` to accept intended changes.

`node test/timer-nav.mjs` — timer **runtime** test (boots the page, drives real
timer state + the docked clock's DOM). Covers what the golden harness structurally
cannot: which clocks a stage change turns off, and the countdown-resurrection
guard. Run after any change to timer state, `navigatePart`, or the docked bar.

`node test/equivalence.mjs` — **same meaning ⇒ same result** (added 2026-10-01).
One meaning written many ways (318 timer variants, 178 display lines) must give
the same clock, display ⇄ detection must agree, and display siblings must share
a category. Today's divergences sit in `test/equivalence-known.mjs`, each with
a reason. That file is a **ratchet**: a new divergence fails the run, and so
does a fixed one still listed ("delete it"). **Never add an entry to make
something pass.** Run it after ANY parser, timer or display change.

See [`test/README.md`](test/README.md).

## Correction → Rule (keep this file learning)

When a mistake recurs — a parser edge case that broke twice, a timer format the
coach used that wasn't handled, a deploy step that was forgotten — **write it
down as a rule** instead of just fixing it again:
- **Parser / layout / timer** rules → [`PARSER.md`](PARSER.md) (the deep spec).
- **Open questions for the coach, known-but-unfixed timer defects, and the
  detection roadmap** → [`TIMER_ROADMAP.md`](TIMER_ROADMAP.md). Read its §1
  before changing timer semantics — those answers are hers, not ours.
- **Architecture / workflow / deploy** rules → this file, below.
- **A parser regression a test would have caught** → also add a fixture to
  `test/verify-board.mjs` and `--update` the golden, so it can't silently return.

A correction made only in chat is lost next session; a rule here (or a fixture
in the test) is permanent. Prefer the smallest durable guard over re-fixing.

## Critical Architecture Rules

### Apps Script URL
**Never hardcode the Apps Script URL.** It changes every time a new version is deployed.
The URL is stored in the board's settings UI and saved to localStorage.

### Sheet Parser — content-based only
The sheet parser must stay **content-based, not position-based.**
Coach freely reorders, adds, and removes columns. Never assume column index.
- Short single-line cells (≤30 chars) without a named header → section label
- Long/multi-line cells or cells under named headers → workout content

### Her spacing is not meaning (added 2026-10-16)
**Four clocks in two weeks were lost to how she types, not to what she means.** Each one showed a wrong clock or none at all:

| date | what she wrote | what the board showed | why |
|---|---|---|---|
| 10-05 | `2:00 min work, 2 min rest x 4 sets` | `0′/2′ ×4` | an M:SS side was read from the `00` after the colon |
| 10-12 | `every2:30 x 5` | no clock | every `every` reader required a space after the word |
| 10-16 | `10 min work,1:30 restx3` over three `Amrap 10` | 3 separate AMRAPs, no rest | a comma glued to a word was refused (guard meant for the decimal `2,5`); an M:SS side required a unit; `restx3` has no word boundary |
| 10-16 | the same, once read | 34:30 (a rest after the last AMRAP) | the line spelling did not end the way `AMRAP / rest / AMRAP` already did |
| 10-26 | `5-5-5 @ 65%` | two lines, `5-5-5` and `65%`, with the @ lost | the `@` splitter's "not before a number" lookahead backtracked over the space: `\s*@\s*(?!\d)` lets `\s*` take zero spaces, then sees a space, not a digit. Now `@(?!\s*\d)` |
| 11-16 | `30 sec work, 10 sec restx3 sets` | no clock (`rest x3 sets` gave one) | the line splits at the x, and the on/off reader's `rest\b` failed on `restx`. `rest`/`off` may now touch the x |
| 12-07 | `12 emom` (number before the word, no unit) | no clock, while `emom 12` gave EMOM 12′ | the before-form demanded a unit. Now optional, as it was after the word |
| 12-07 | `3 min amrap, 1 min rest x4` | a lone `AMRAP 3′` | the work/rest reader knew only `work`. `amrap` may stand there, and it ends on the last AMRAP like `AMRAP / rest / AMRAP` (15:00) |
| 12-17 | `every 2:00 minx 36 (3 sets)` over 1#–6# | no clock | `minXmRe` read the `00` after the colon as "00 min x 36", rejected it, and its `consume()` had already hidden the line; the glued `minx` broke `everyExpRe`. And 36 is minutes: see the next rule |

**Rules:**
- A missing or extra space, a comma with no space after it, an `x` glued to a word, and a number glued to a keyword are **spellings, not meanings**. A reader must accept them or say why not.
- A guard against one shape (a decimal `2,5`, a mid-number match) must be **as narrow as that shape**. Refuse a comma *between digits*, not every comma.
- An M:SS value carries its own unit (the colon). A plain number still needs one.
- Two spellings of one workout must give **the same clock, length included**.
- **A reader consumes only what it accepts.** A rejected match must leave the span for the next reader (`minXmRe`, 12-17).
- **A class is 60 minutes, all units together (Noam 2026-12-17).** A bare `×N` whose literal reading (N intervals) is longer than that is **N minutes**, when N minutes is a whole number of intervals (`every 2:00 x 36` = 18 × 2:00). If not, there is no automatic clock (`every 3:00 x 25`). Short `×N` stays literal (`EVEY 2:00 X3` = 6′, coach 14.7). One helper, `xNAsTotalSec`.

**Process when a clock is wrong on the TV:**
1. Read her cell **verbatim** from the sheet, including stray marks such as the RLM `\u200f`.
2. Reproduce it with the real parser.
3. Add a fixture with the verbatim cell, the shape alone in its cell, and a negative control.
4. **Add her exact spelling to its class in `test/equivalence-classes.mjs`.** That ratchet is what makes the fix permanent: the 15 spellings added on 10-16 fail 11 times on the code from before these fixes (v166).
5. Check that the new tests fail on the old code. A test that never fails proves nothing.

### Never a guessed number (2026-10-30)
A count, a length or a cap on the wall must be one **she wrote**, or one her **written structure** gives (lettered blocks A/B/C, numbered stations 1#/2#, a written total). Never a default, and never "the number of lines". The last guess (`exerciseLines.length || 5`) put an 85-minute clock on a 32-minute workout the day it was finally seen on the real sheet. **If nothing written gives the number, there is no automatic clock.** The manual ⏱＋ timer is the escape hatch, not a guess.

**The mirror rule: a written 0 is a number (2026-12-17).** `restSeconds || 10` turned her ⏱＋ rest of 0:00 into 10″ after every set (18 × 2:00 ran 39′, not 36′). A default fills a value that is **missing** (`== null`), never one that is **zero**. `tabataRestSec()` is the one reader; the phone remote (`coach.html`) follows the same rule.

### Data Source — Apps Script, not gviz
**Do not use the gviz API for workout content.** It returns NULL for some columns (known bug, cause unknown).
Use the `getWorkoutSheet` Apps Script endpoint which reads via `getDataRange().getValues()`.
`getWorkoutSheet` is exempt from PIN check (public data, fetch() doesn't forward PIN).

### JSONP / fetch
- Score writes and auth: use JSONP (form+iframe POST to bypass 302 redirect)
- Workout content fetch: use `fetch()` — JSONP callback didn't fire for this endpoint
- All JSONP calls must include `pin` parameter from `localStorage['wodboard-gym-pin']`

### PIN Handling
PIN must **NOT** be deleted on network timeout or API error.
Only delete PIN on an explicit `{ status: "invalid" }` response from the server.

### Emoji and Hebrew via JSONP
Emoji and Hebrew text corrupt through the JSONP pipeline.
Fix: define data client-side in a JS map (e.g., `BADGE_DATA`) keyed by ID, not returned from API.

### Auto-update — the TV picks up a deploy by itself (added 2026-09-09)

Two things refresh, on different clocks, and they are easy to confuse:

| what | how often | since |
|---|---|---|
| the **workout** (her sheet → the board) | `settings.refreshInterval`, default **30 s** | always |
| the **app** (a pushed parser/timer fix) | polls every **5 min**, reloads when idle | 2026-09-09 |

The app version is read from **`sw.js`'s `CACHE_NAME`** — the one place a deploy
already bumps. **Do not add a build constant to `index.html`**: two places to
bump is the three-parallel-places trap, and the copy that would silently stop
being bumped is the one that makes the board believe it is current forever.

**The gate is `boardIsIdle()`, and it is stricter than "safe" — it is
"invisible".** A self-reload wipes a running clock off the wall in front of a
class, and it *also* throws away the view she parked the board on
(`displayMode`, the section filter, the part focus are all in memory). So the
board updates only when a reload would change nothing anyone can see: clock
`idle`, no overlay open, the view still exactly what a fresh load produces, and
nobody on the remote for 60 s. Otherwise it waits and re-asks every 30 s.
Waiting indefinitely is a fine outcome — key `7` still reloads by hand.

The baseline view is **captured at the end of the first `startApp()`**, not
hardcoded: that moment *is* what a reload reproduces. No baseline ⇒ no reload,
so the gate fails closed.

Both directions are asserted in `node test/timer-nav.mjs` (12 negative states +
the positive + the reload-loop guard).

**2026-10-02: "the changes were not on the board this morning."** Three changes followed.

- **A finished clock no longer blocks forever.** A clock stays `finished` until someone resets it, so after the last class the gate read "busy" all night. Rule: once the clock has been finished for **15 min** (`STALE_FINISH_MS`) **and** nobody has touched the remote for as long, the reload may wipe it. It may also wipe the `timer` display mode a phone start switched to. Every other view difference still blocks (Noam's call).
- **A stale remote command is not replayed on load.** `lastTimerCommandTs` starts empty on every load, so the first poll applied the **last command ever stored** in TimerState. Yesterday's phone "start" switched the fresh board into timer mode and started a clock nobody asked for. After an auto-update reload, that also left the board busy, so it would never update again. Now the first poll applies a command only if it was issued within 2 min (`STALE_COMMAND_MS`). Later commands are applied as before.
- **The gate says WHY.** `idleBlocker()` returns the reason; `boardIsIdle()` is `idleBlocker() === null`. A small dim badge sits bottom-left: `v162`, or `v162 → v163 ⏳ section filter` while an update waits. The last reason is also stored in `localStorage['wodboard-update-state']`. **To check a deploy at the gym, read the badge.** Key `7` still reloads by hand.

All three are asserted in `timer-nav.mjs`:
- 6 stale-finish cases, positive and negative.
- The reason is recorded and the badge is visible.
- 3 cases for the stale command. ⚠️ **A gate that never fires looks
exactly like a gate that works**, which is why the positive case is tested too,
via the `_doReload` indirection.

**2026-10-12: "update automatically in centered mode too, as long as no clock runs" (Noam).** The view no longer blocks the update. It is **carried across the reload** instead:
- `carryViewAcrossReload()` saves `displayMode`, the section, the part and the centring to `sessionStorage['wodboard-carry-view']` right before the auto-update reload.
- `restoreCarriedView()` puts them back at the end of the first `startApp()`, **before** the baseline is captured.
- A part the new sheet no longer has falls back to the whole board. Nothing is invented.
- A note older than 2 min is ignored.
- A stale finish shown in `timer` mode goes back to the board, not to the dead clock.
- 🔄 and key 7 carry nothing: they are a deliberate fresh start.
- What still blocks: any clock, an open overlay, the remote touched in the last 60 s. If `sessionStorage` is unavailable, the old view checks apply again.
- Asserted in `timer-nav.mjs` (the carry and restore cases). Verified once end-to-end with a real `location.reload()`.

## Target Environment

### TV (index.html)
- 1080p display, viewed from across the room
- Font sizes must be large and readable at distance
- `autoFit` binary search (0.4–2.5x scale) runs on every render
- autoFit needs **two retries** (150ms + 400ms) — flex layout takes time to stabilize
- `overflow: hidden` on `.card-body` — never `overflow: auto`
- **Her layout is her blank lines, not our counters (2026-10-26).** "The whole column split in this part isn't logical." A 7-line warm-up was torn across two columns because the column count included the header and the blank lines, so 7 lines read as 9 > 8. Rules:
  - Every layout count (columns, balance, minimum per side) uses **real content lines** only. Never count the header or spacers.
  - A short block after her **last blank line** is "after that". It is never packed beside the block before it. If the part really is split, it goes under the columns (`.flow-span-footer`).
  - Before shipping a layout change, look at a screenshot of **her actual sheet** at 1920×1080, not only at the fixtures.
  - Asserted in verify-board's layout pass ("warm-up", "closing block").
- **Buttons never move (2026-10-11, coach).** No control may change the size of a box that positions other controls. Hide with `visibility`, not `display:none`, and reserve the height of lines that are sometimes empty. The bottom nav slid 63px whenever a clock appeared or was cleared. The clock's ⏹ sat at 3 heights. Both are asserted in `timer-nav.mjs` ("fixed buttons").

- **A whole event evening: `EVENT_SCREENS` in index.html (2026-11-19, community evening).** Keyed by local date, plus a `from` time (HH:MM, until midnight). It replaces the whole board with a full-screen designed page: lights, confetti, balloons, the logo, and a title and card from the entry. Escape hatches:
  - Any remote key or click steps the page aside for 10 min. That press does nothing else.
  - A clock that is not idle always wins, so a timer started from the phone shows.
  - The text is client-side, like the banners.
- **One-day banners: `EVENT_BANNERS` in index.html (2026-11-19).** Keyed by the local date (`'YYYY-MM-DD': [line1, line2]`). The banner shows above the board on that date only, and goes away at midnight with no deploy. It hides while a clock is docked, since the clock sits top-center over it. The text is written in the code, never sent via the sheet/JSONP, where Hebrew and emoji corrupt. To add one: one map entry, then bump `CACHE_NAME`.

### Mobile (score.html, my.html)
- Athletes use on their phones after a WOD
- Touch-friendly, fast, minimal UI

## Layout System (index.html)

→ Full spec moved to [`PARSER.md`](PARSER.md) (Layout System). Keep new layout detail there.

## Keyboard / Remote Shortcuts

| Key | Action |
|-----|--------|
| ←→ | Cycle display modes (WOD/SPLIT/BOARD/PR/TIMER) — always resets section filter |
| 1-4 | Direct mode select — always resets section filter |
| ↑↓ | Cycle section filter |
| 5/6 | WOD/CARDIO filter (double-press = show all) |
| 0 | Show all sections |
| 8 | Refresh |
| 9 | Toggle QR |
| Enter | Fullscreen |
| t | Timer mode |
| Space | Start/pause/resume timer (timer mode only) |
| Backspace | Reset timer (timer mode only) |
| n | Skip to next phase (chained/EMOM clocks) — same as the ⏭ הבא button |
| l | Docked clock **top ⇄ side** — same as the clock's ◧ לצד / ⬒ למעלה button. Side = a left column, the workout keeps the full height (coach 2026-12-17: six stations were unreadable under the top clock). **Automatic by default (Noam 2026-12-17):** when a clock docks, `autoPlaceClock()` fits the workout under both placements in one task (nothing painted between) and keeps the bigger top clock unless the workout under it is >20% smaller (`CLOCK_SIDE_GAIN` 1.25). The coach's flip holds until that clock stops (`clockSideManual`, reset in `hideFloatingTimerBar`). **Nothing is stored** — a remembered choice was Noam's explicit no |
| 7 | Full page reload (loads the latest deployed version) |
| 🔄 button, top right | Same full reload, for the gym's basic remote with no number keys (2026-10-03). With a clock on the wall, the first press only arms it ("🔄 לחצי שוב", 4 s) and the second press reloads |
| PageUp/PageDown, ChannelUp/ChannelDown | ◄ ► part navigation (board views only). **A stage change cancels any active clock** (2026-09-30) |

## Security
- Two-layer auth: Gym PIN (all members) + Coach Password (admin)
- PIN gate at top of `doGet()` — all GET endpoints require PIN except `verifyPin` and `coachLogin`
- Passwords stored in `PropertiesService.getScriptProperties()` server-side

## Google Sheets Tabs
| Tab | Cleanup policy |
|-----|---------------|
| Results | Auto-purge >30 days + manual clear |
| Lifts | Never delete |
| Benchmarks | Never delete |
| PRs | Never delete, only update |
| Athletes, Badges, Challenges, Reactions, WODs, Announcements | Permanent |
| TimerState | Single row, overwritten each command |

## Timer System

→ Full spec moved to [`PARSER.md`](PARSER.md) (Timer System). Keep new timer detail there.

## Open Questions (as of 2026-04-13)
- Remove debug `[WORKOUT-FETCH]` console.log lines when stable
- Test font sizes on actual gym TV
- Deploy updated Apps Script for timer sync
- Ask coach: WOD + CARDIO on one screen, or split into separate tabs?
