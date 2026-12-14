# WOD Board — Parser & Layout / Timer Spec

Deep specification for the sheet parser, newspaper-column layout, and timer
detection/display. Extracted from CLAUDE.md so that file stays a lean project
overview and this accumulating detail lives here. **Put new parser/layout/
timer detail in THIS file**, not CLAUDE.md.

Regression-tested by `test/verify-board.mjs` (see `test/README.md`).

## Layout System (index.html)

**A starred definition goes under the station it defines (2026-12-14, Noam: "the 5 10 15 belong under station 1").** `footnoteOrder` runs in `orderNotesLast`, so all three render paths get it. A block that opens with `*<number> <exercise>` right after a blank line moves to just below the nearest station above it that names a set (`1# 1 set of cindy`). The station must be in the list directly above, with no blank line in between. This changes display order only: nothing is rewritten and no clock changes. Asserted in verify-board ("starred definition").

**A starred prescription is workout, not a note (2026-12-14).** Her WOD 3: `emom 14:` / `1# 1 set of cindy` / `2# 8/10 cal` · blank · `*5 pull up` / `10 push up` / `15 air squat` · blank · `sceald:` / `5 ring row` / `5 push up`. The star points at Cindy's definition. `isNoteLine` took every `*` line for a note and floated it to the end of the cell, under the scaled block. Now `*` + number + exercise word stays where she wrote it, and gets the amber rep number like its siblings. `*20 sec rest between`, `* scale to ring rows` and `*מתחלפים…` are still notes. Also, a blank line followed by a **header line** (`sceald:`) is now a stronger column break (rank 3.4) than a blank followed by an exercise (3). Before, the two blanks tied and the first won. Asserted in verify-board ("starred prescription", NOTE_NEVER/NOTE_STILL lists).

**`(S sets)` does not move the rest (2026-12-07, Noam; corrected the same day).** `3 min amrap, 1 min rest x4 (2 sets)` over `1#` / `2#` means 3′ work and 1′ rest after **every** station, ×4. The line means what it says. The parenthesis only says how the ×4 splits over the stations, two each. A same-day misreading (the rest only after each set, 13:00) shipped as v189 and was reverted in v190. Asserted in `timer-nav.mjs`: 15:00, ending on the last AMRAP.

**Two clocks in a warm-up: a timed lead, then an `N sets` block (2026-12-07, Noam).** Her cell: `3 min s.ux1` / `2 sets` / `10 cuban press` / `20 sec hollow hold` / `20 sec Planch Step 1`. It had no clock, because the lead's `x1` read as an interval spec. Now a trailing `×1` is "once", so the lead gives `3′ s.u`. An `N sets` (or `N rounds`) line **below a lead clock** gets its own count-up `N sets · For Time`. No cap is written, so none is invented. This happens only when the block under it carries no clock spec of its own (format word, work/rest, ×N, every, t.c), and never without a lead, so a lone `2 sets` list stays clockless. Fixture `warmup_two_clocks_2026_12_07`.

**A bare duration may follow the block's title (2026-11-16, Noam: "part 2 should be 16 minutes, the timer didn't start").** Her cell: `pistol squat` / (blank) / `16 min` / `Skill — 3 rounds` / … The bare-duration rule (a line that is nothing but a duration names its block, giving `TC N′ · For Time`) read only the first content line. Now **one** title line may come first: no digit, ≤4 words, no format word, and not a lettered station. `A. Deadlift Prog` / `8 min` stays clockless (Q6), and a duration further down a list stays a note (`bare_block_duration_must_lead`). The equivalence entry `row / 10 min` (SPEC) was deleted: it now agrees with its class.

**Work/rest with no written count: letters, then stations, never a guess (2026-10-30, Noam).** In order: a written `×N` / `N rounds` / `N sets of`, then a written total ÷ cycle, then **lettered blocks** (`A-`, `B.`, `C)` …, distinct and in order from A; the clock ends on the last block, `skipLastRest`), then **numbered stations** (`1#`, `#2`, `3.`, one interval per station). The old fallbacks (the count of any line starting with a digit, then `5`) are deleted: they turned `15 min work, 2 min rest` over A/B into an 85-minute clock. With none of the four present, the on/off path gives no clock.

**A For Time inside an every window is not a second clock (2026-10-26, Noam).** The cell had `for time: 50 deadlift 50 burpee`, then `Every 2:00 x7 / 8 heavy kbs`, then `Time Cap: 14 minutes`. The board showed two clocks. Rule: when the cell's written cap equals the total of its every/EMOM clock (14 = 2:00 × 7), the single `fortime` is dropped, and the every clock is the one clock. No match, or no cap, means nothing is dropped (TIMER_ROADMAP Q9 stays open). This runs at the end of `extractTimerConfigs`.

**The column COUNT comes from real lines, not items (fixed 2026-10-26, Noam: "the column split in this part isn't logical").** `numCols` was `ceil(colSize / MAX_PER_COL)`, where `colSize` counts the section header and every blank-line spacer. Her 7-line warm-up (2 rounds, 4 exercises, a blank, `spine mobility`) read as 9 > 8, and the round's exercises were torn across two columns. It is now `ceil(segReal / MAX_PER_COL)`. The `minSide` floor had already been fixed for this trap; the count had not. Asserted in verify-board's layout pass ("warm-up").

**An inline load stays on its line with or without a space (fixed 2026-10-26).** `5-5-5 @ 65%` was split into `5-5-5` and `65%`. The splitter `\s*@\s*(?!\d|bw|rpe)` backtracked: `\s*` matched zero spaces, the lookahead saw a space rather than a digit, and the line split. It is now `\s*@(?!\s*(?:\d|bw\b|rpe\b))\s*`, at both sites. Five goldens had recorded the bug (`4 reps` / `75-80%`) and were updated.

**A closing block after a blank line sits under the part (added 2026-10-26).** Her WOD warm-up was `2 rounds`, four exercises, a blank line, then `spine mobility`. The newspaper split packed that last line into column 2, right after the round's exercises, where it read as a fifth exercise of the rounds. The blank line is her "after that". Rule: in a part split into sub-columns, a block of **≤2 real lines** after the **last blank line**, with content before it, is lifted out of the last column into `.flow-span-footer`. The footer runs across the whole part, at the bottom, under a dashed rule. A block of 3+ lines, or one with no blank line before it, stays in the columns. Group and part headers are never lifted. The same rule puts a closing `rest: 2-3 min` or `Time Cap: 14 minutes` along the bottom. Asserted in verify-board's layout pass ("closing block", with 2 negative controls; fails on the old code).

**Column labels are her column numbers. Never renumber them (fixed 2026-10-12).** The coach reported that what she wrote in column 3 showed up in column 2. `renderWorkout` renumbered numeric headers 1,2,3… to close gaps, so in a row with column 2 empty, column 3's work went under "2". Each block now shows the header it was written under, and an empty column is simply absent. Asserted in verify-board's layout pass ("column labels", 4 cases; all fail on the old code).

### Newspaper Flow
Content flows in flex columns. Smart column breaks prefer section headers at top of columns.
Spanning headers: when a section spills into multiple columns, its header spans all those columns.
`part N` headers force a column break — every `part 1/2/3` block starts at the top of its own column (the section header spans them all). **Softening:** a part too small to fill a column on its own (fewer than 3 lines) is merged into the column it follows, so the board never shows a near-empty lonely column.

**Count-split widow guard + balanced fallback:** when a long section is split into newspaper columns by line count, the break is first pulled to the nearest sub-header. If that sub-header sits near the very top/bottom (leaving <3 lines on one side — the "first row alone left, rest right" bug), the break is **not** abandoned: it falls back to the most *balanced* break point that keeps ≥3 lines on both sides, preferring a clean boundary (sub-header / `A.`/`B.` group / `N#` station) so column 2 starts on a fresh line. A section with no balanced break (genuinely short) stays one column. The guard is "no empty gaps," **not** "never split short sections" — a 10-line block becomes two even columns, never one line beside nine.

**Group cohesion — a superset (A1/A2) is ONE atomic column (added 2026-07-08).** A *letter-group* is an `A.`/`B.` header **plus** its `A1`/`A2` sub-stations **plus** their detail lines (sets / reps / `@75%` load / tempo / rest) — and a cosmetic blank line the coach puts between siblings stays inside the group. Every item is tagged with a `groupLetter` in the item-build loop; the group ends only at a real new block (new group letter, `part N`, a format header AMRAP/EMOM/For Time/Tabata/Every, a `N#` station, or a warm-up line). Two consequences in the column splitter:
- **Never force-split a single group.** The wide-TV "divide a structured section into two columns even when it fits" behaviour now fires only when the segment holds **≥2 independent blocks** (distinct group letters + runs of non-group content), not merely "≥1 group header." A part that is one `A.` group with A1/A2 (the classic bench superset) stays one column instead of being torn A1|A2. This was the reported bug: the coach's blank line between A1 and A2 was even ranked as the *best* break point ("start of a new block").
- **Never break inside a group.** In the balanced newspaper split, a candidate break where `groupLetter[i] === groupLetter[i-1]` is rejected, so a column may only start at a group boundary (new letter / independent block), never between two members of the same letter-group. Genuine overflow (a group taller than a column) falls back to one tall column that auto-fit shrinks, rather than a mid-superset tear.

Regression-guarded by the `superset_group_cohesion` fixture **and the LAYOUT assertion pass** in `verify-board.mjs` (the parse/timer goldens don't see column geometry, so a dedicated render-and-inspect pass asserts part "2" is one column with A1+A2 together).

**`d.u` is DOUBLE UNDERS, not group "D" (fixed 2026-09-10, fixture `du_is_not_group_d`).** The group rule is "single letter + separator", which read the coach's `d.u` line as group **D** whose content is `u`: it badged the D — splitting her initials on the TV — *and* opened a group boundary. One shared literal, `DU_ABBR_RE`, now guards **both** owners of that pattern (`parseLine` for the badge, `isGrpLine` for the division), exactly like the `t.c` guard beside each of them; it covers `d.u` / `d.u.` / `du` / `D-U` / `d.u's`. The `\b` after the `u` is the line: `D. Upper body` still reads as a real group D. ⚠️ Fixing only the badge would have left the phantom column boundary in place — the badge and the layout are two consumers of one rule, and the fixture asserts both.

**The ≥3-lines-per-side floor is now actually implemented (2026-09-10).** The rule above ("never one line beside nine") was documented but the 2026-07-02 splitter rewrite shipped a floor of **1**, so a lopsided break was legal. The floor is now `segReal <= MAX_PER_COL ? 3 : 1` — it binds while the split is *optional* (the real content still fits one column, so a lopsided break buys nothing) and relaxes once the content genuinely overflows and we must break somewhere. Measured in **real lines** on purpose: `colSize` counts the section header and blank-line spacers too, and on the coach's CARDIO cell those two items alone (9 real lines, cap 9, `colSize` 11) pushed it over the cap — a spacer spawning the very ghost column the balance rule exists to prevent. With the floor, a 2-line head beside an atomic 7-line group stays **one column**.

**Inline `@load` stays on its line (added 2026-07-08).** `parseAppsScriptData` splits a cell on `@` **only** when the `@` is not introducing a load — the split regex is `/\s*@\s*(?!\d|bw\b|rpe\b)/i`. So `x 6 reps @75%`, `Deadlift @100kg`, `@BW`, `@RPE8` stay intact; a bare `75%` no longer widows onto its own giant line. (Both parse paths — the two `rawLines`/`rawLines2` sites — carry the same regex; keep them in sync.)

**Lead-in anti-widow (never strand a header from its content):** a column must never *end* on a line that introduces the lines beneath it. The pull-back covers all "lead-in" lines, not just single-letter group headers: `A.`/`B.` group headers, **sub-group headers (`B4. 4 sets of:`, `A1.`)**, `N#` stations, instruction sub-headers (AMRAP / `×3 sets`), and `part N`. Each item is flagged (`isGroupHeader` / `isSubGroupHeader` / `isStation` / `isSubHeaderLine` / `isPartHeader`) and `isLeadIn()` pulls the break back until the closing column ends on a real content line — so e.g. `B4` travels to the next column **with its sets**, instead of being stranded at the bottom while its rows flow into the next column. The balanced fallback also prefers landing the break *before* a sub-group header.

### Per-set lift wave — "Set N" headers (added 2026-07-09)
A coach's strength wave written one set per line — `Set 1: 5 Reps` / `70% 1RM` / `Set 2: 3 Reps` / `80% 1RM` … — now renders each `Set N` line as a **workout part divider**, since each set *is* a part. `parseLine` detects `^\s*set\s+(\d+)\s*[:.\-)]?\s*(.*)$` and returns a `sub-header` with `isGroupTitle:true`, emitting the cyan **`SET N` group-badge** + `group-line` styling (the same "this is a PART" language as `A.`/`B.` group headers — see Section Colors). The remainder's leading rep count (`5 Reps`) is bolded via `rep-number`; the `%/1RM` line beneath flows under the header as its content. Because the header is a `sub-header`, the lead-in anti-widow guard keeps `SET N` glued to its load line, and balanced column breaks prefer landing *before* a `SET` header (so a wave splits cleanly, e.g. Sets 1–2 | Sets 3–5). **Prose safety:** the rule requires `set` + whitespace + a digit, so `Set up the rig` / `Settle in` never match. Guarded by the `set_wave_lift` fixture (no false timer on the wave) + three `BADGE_CHECKS` in `verify-board.mjs`.

### CASHOUT is a stage divider, never a second clock (added 2026-08-27)

The coach writes `cashout -` and then the exercises done once the reps are
finished. Until today **the word appeared nowhere** — not in `index.html`, not in
this file, not in `TIMER_ROADMAP.md` — so the line fell through to the generic
exercise path: no badge, no boundary. On the board its exercises read as more
reps of the ladder above them, and the stage boundary the coach wrote was
invisible.

⭐ **Noam's ruling (2026-08-27) settles the semantics:** *"כל התרגיל אמור להיות 13
דקות — בהתחלה החזרות, ואחר כך כשמסיימים את החזרות יש את הקאשאאוט, וה-TC אמור
לכלול את הכל."* The cashout is **inside** the cap. So the clock was never wrong:
`TC 13′ · For Time` correctly covers the whole cell. **The defect was purely that
no line was drawn between the two stages of that one capped block.**

⚠️ **Therefore the rule must never spawn a second timer or split the block.** It
emits a `sub-header` with `isGroupTitle` and the cyan `CASHOUT` group-badge — the
same part language `SET N` and `PARTNER N` already use (Noam 2026-07-09: a thing
that IS a part gets part language). Matcher:
`/^\s*cash[\s\-]?out\b\s*[:.\-–—)]?\s*(.*)$/i` — so `cashout`, `cash out:`,
`cash-out` and `Cash Out: 40 hanging leg raises` all match, while the `\b` keeps
prose like `cash register` out.

Guarded by the `cashout_after_cap` fixture — whose `expectTimers` states the
intent **`["TC 13′ · For Time"]`, exactly one clock** — plus 5 `BADGE_CHECKS`
(4 spellings + the `cash register` prose negative).

⚠️ **The fixture "passed" on its very first run, while enshrining the bug.** A
golden captures what the code *does*, not what the fixture *means* — the same
trap the `activity_interval` note records. Any new fixture for a behaviour you
are trying to FIX must carry `expectTimers`, or it asserts the defect.

### A rep ladder may be written with spaces (added 2026-08-27)

The ladder highlight required every number to **touch** its separator
(`/^((?:\d+[\-.]){2,}\d+)/`), so `22-16-10` bolded and the coach's `30 -20 -10`
did not. What then coloured the `30` was the *generic single-rep* rule further
down — which is why the board showed **one orange number and two white ones**.

⭐ **Not a missing rule — a rule that half-matched.** A half-match is worse than
no match: it produces a plausible-looking line, so nobody reads it as a bug. The
separator now tolerates surrounding whitespace: `/^((?:\d+\s*[\-.]\s*){2,}\d+)(\s|$)/`.

Prose safety is unchanged and verified on 8 cases — `3 sets - 30 min total` and
`5 - 10 min rest` still do **not** match (they hold 2 numbers, and the rule needs
3+ separated numbers).

### A leading station NUMBER keeps its badge and its category (added 2026-08-04)
The coach's CARDIO rotation numbers its stations `1.` `2.` `3.` `4.`. Three of
them rendered as red `time-badge` markers on white exercise lines; **`2. amrap :`
rendered as an all-orange sub-header** — the number never got its badge and the
whole line changed category. Four siblings, three looking one way and one
another: a **within-category** inconsistency, which is the only kind of badge
inconsistency that is ever a bug (the red/orange/cyan split itself is semantic
and must never be flattened — 🔴 times + generic labels, 🟡 rep counts, 🟦 A/B/C
part structure).

Two rules were hijacking the line before it reached the numbered-list badge
(`html.replace(/^(\d+)\s*[\.\)]\s+/, …)`, ~4979): the generic **colon/all-caps
sub-header** rule (`/^.{2,}:$/` — the line ends in `:`) and the **instruction**
rule (it names `AMRAP`). Exactly the shape of the `A1. 4 Sets Of:` bug fixed in
`d656ec4`, and of `feedback_station_label_beats_instruction` — station label
beats instruction keyword.

Fix: one shared predicate in `parseLine`, `isNumberedStation` =
`/^\s*\d+\s*[\.\)]\s+/` — **the same pattern that earns the badge** — now guards
**both** rules, alongside the existing `A1.`/`A2.` guard `^[A-Z]\d+\s*[\.\-\)]`.
Digits + `.`/`)` + whitespace is required, so genuine instruction lines (`3 sets`,
`2 rounds`, `18 min amrap`) are untouched, and `1-`/`2-` dash separators (which
never got the badge either) stay as they were.

Guarded by the **station-number category consistency pass** in
`verify-board.mjs` — it asserts every line of a sibling group resolves to the
same `parseLine` type **and** carries the leading red `N.` badge. A golden
snapshot could not catch this (the goldens hold the parse tree, not the badge
HTML).

⚠️ **Deliberately NOT changed:** a numbered station is still **not** an
`isStation` clean-break point in the item-build loop (~5145) — that predicate
stays `#`-marker-only. Adding numbered lines there would re-rank column breaks
across every numbered warm-up list in the repo, which is a layout change, not a
colour one.

### A set number written TIGHT against its period (added 2026-09-03)

The coach's deadlift wave, column `2` of her 3.9.2026 board:

```
DEADLIFT:
EVERY 2:30X 4 sets
1.5 REPS- 70-75%     ← set 1 · 5 reps
2- 4 REPS- 77-80%
3- 3 REPS- 82-85%
4- MAX REPS 70 %
```

She numbered sets 2-4 with `-` and set 1 with `.`, and left **no space** after
it. `2-`/`3-`/`4-` are picked up by the generic leading-rep rule
(`^(\d+[\-x×]?\d*)\s`) and render **amber**; `1.5` matched *nothing* — the
numbered-list rule needs `.`/`)` **+ whitespace**, the rep rule needs
whitespace right after the digits — so the whole line rendered plain white
between three amber siblings. Reported by Noam: *"הספרה 1 בשורה שאחרי ההוראות
אינה ממורקרת בצהוב, כנראה בגלל שיש אחריה נקודה"*. Same **within-category**
inconsistency as the 2026-08-04 station-number bug above, and the only kind of
badge inconsistency that is ever a bug.

Fix: `SET_NUM_TIGHT_RE` (beside the other station-marker consts) —
`/^\s*(\d+)\.(?=\s*(?:\d+\s*)?reps?\b|\s*max\b)/i` — badges the `1.` and
emits the space the coach omitted, so the line reads `**1.** 5 REPS- 70-75%`,
exactly parallel to `**2-** 4 REPS- 77-80%`.

**Amber, not the red `N.` of a numbered station list.** The colour is chosen by
the siblings the line actually sits with, not by the separator it happens to
use — that is what "within-category consistency" means here. Sibling groups
that carry a different badge colour are declared with `badge: "rep"` in
`STATION_CATEGORY_GROUPS`.

**How the decimal is told apart.** `1.5` is genuinely ambiguous, so the rule
looks at what FOLLOWS the fraction, not at the number: **nobody performs "1.5
reps"**, so a rep/max prescription proves the `1.` is an item number, while a
real decimal is always followed by a **unit** — `1.5 pood`, `1.5 km`,
`0.5 mile` — which never matches and stays plain. (`1.5/1 pood` returns even
earlier, as a 💊 weight prescription.) Widening this rule means widening the
*unit* side of that test; adding a bare `^\d+\.(?=\d)` would mis-badge every
decimal on the board.

`SET_NUM_TIGHT_RE` is also OR-ed into `isNumberedStation`, per the guard rule
the 2026-08-04 section states: **the predicate that protects a line from the
sub-header / instruction rules must be the same pattern that earns its badge.**
A new badge-earning shape left out of that guard re-creates the exact bug the
guard exists for.

Guarded by 6 `BADGE_CHECKS` (3 `setnum` + 3 decimal negatives, plus the
existing `12 Pike Leg Lifts` → `none`, which now also proves the rule does not
over-match a plain rep count), a third `STATION_CATEGORY_GROUPS` sibling group,
and the `set_wave_bare_numbers` fixture (the wave must stay ONE clock: `2:30 ×4`).

### A `#` station ending in `:` is still a station (added 2026-09-30)
The coach's `EMOM 10, alternating:` had `1# Odd: 3-6 HSPU (scale: …)` over `2# Even: 20-30 sec HOLD:`. The first rendered as an amber `1#` badge on a white line. The second **ends in `:`**, so the colon sub-header rule turned the whole line amber and underlined it. It's the third instance of the 2026-08-04 bug. `isNumberedStation` knew `N.`/`N)` and `SET_NUM_TIGHT_RE`, but not the `#` markers, even though `STATION_BODY` is exactly what earns the amber badge (~6568). **Fix:** `STATION_LINE_RE` is OR-ed into `isNumberedStation`, per the rule above: *the predicate that protects a line must be the pattern that earns its badge.* A station line with an instruction keyword (`#2 amrap 2:`) is covered too, since station label beats instruction keyword.
Guarded by two `STATION_CATEGORY_GROUPS` sibling groups (`badge: "station"`: the coach's two lines, and a hash-first `#1`/`#2 max hold:` pair). Both fail on the pre-fix code.

### A duration badge covers the WHOLE number (added 2026-09-03)

`2.5 min rest` painted a red **`5 min`** badge. Not a missing badge — a
**wrong duration on the gym TV**, which is worse, because it looks like it
worked. Every badge site matched the number with `\b(\d+)`, and in `2.5` the
`\b` sits between the `.` and the `5`, so the badge landed on the *fraction*.
Seven sites, seven copies of the same fragment, all wrong the same way:

| line | painted | should be |
|---|---|---|
| `2.5 min rest` | `5 min` | `2.5 min` |
| `30.5 sec rest` | `5 sec` | `30.5 sec` |
| `work: 1.5 min` | `5 min` | `1.5 min` |
| `hold: 0.5 min` | `5 min` | `0.5 min` |
| `part 2: 8.5 min total` | `5 min` | `8.5 min` |
| `t.c 7.5` | `7` | `7.5` |
| `AMRAP 2.5 min` | `5 min` | `2.5 min` |

Fix: the duration number is now **one shared fragment**, `DUR_NUM` =
`\d+(?:\.\d+)?` (body only — each site adds its own capture group), and the
seven regexes are built from it: `MIN_BADGE_TIGHT_RE`, `MIN_BADGE_RE`,
`SEC_BADGE_TIGHT_RE`, `SEC_BADGE_RE`, `TC_NUM_RE`. This is the
3-parallel-places rule applied before the drift instead of after it.

**Only the NUMBER was unified.** Each site keeps the unit alias it has always
used — bare `min`/`sec` in the work/hold path, the fuller
`min(?:ute)?s?`/`sec(?:ond)?s?` elsewhere. That asymmetry is real and
untouched: widening an alias is a second change with its own blast radius, and
nothing in the suite would have caught it (see below).

In `TC_NUM_RE` the `:mm` tail stays **inside** the capture group
(`(${DUR_NUM}(?::\d{2})?)`), or `tc 12:00` badges `12` and leaves `:00`
stranded outside the pill.

Guarded by the **`TIME_BADGE_CHECKS` pass** in `verify-board.mjs` — 16 cases
asserting the badged **text**. This needed a new pass because neither existing
guard can see it: a golden holds the parse tree, and `BADGE_CHECKS` asks which
*class* a line got, never what the badge *says*. Verified by reverting
`DUR_NUM` to `\d+` — 7 of the 16 fail, one per affected site. Negatives are in
the list too: `3000 m run`, `1.5 pood kb swing` and `1.5 REPS- 70-75%` must
badge **nothing** (metres are not minutes, a load is not a duration, and the
set-number fix above stays amber).

The detector was fixed the same day — see the next section.

### ⭐ The cap word is ONE fragment — `TC_WORD` (added 2026-11-19, fixtures `comma_tc_live_cardio`, `comma_tc_number_first_alone`)

Her live CARDIO cell wrote `t,c- 22 min` — a **comma** for the dot. Six readers each carried their own `t\.?\s*c`, so the 22 reached no clock: the For Time ran **uncapped** and the fact channel flagged `22 min` as unexplained. Number-first (`22 min t,c`) was worse: the leading-duration rule's guard had its own copy too, so it grew a ghost `22′ t,c` count-up beside the uncapped For Time.

- `TC_WORD = t[.,]?[ \t]*c` is defined once beside `TC_NUM_RE`. The badge (`TC_NUM_RE`), the canonical `capSecondsFromLine` (both directions — and through it the timeline, the fact channel, `isNoteLine`, `partCapHints`, the header scan), the leading-duration ghost guard and the four group/sub-label guards (`TC_LEAD_RE`) all build from it. **A new cap reader builds from `TC_WORD`, never from a literal.**
- ~~⛔ Still NOT a cap, on purpose (TIMER_ROADMAP Q8, Noam 1.10): `T.C.` with a trailing dot, `time cap`, `cap`.~~ **They ARE caps since 2026-11-22 (Noam answered Q8)** — see "Noam's answers, 2026-11-22".
- Which block a FOOT cap bounds — answered by the coach 2026-11-20 (TIMER_ROADMAP **Q12**): after `emom 15` + a rest, a cap at the foot of the cell belongs to the **for time**, part two. Two clocks, which is what the code does; `comma_tc_live_cardio` asserts both and their order.

### ⭐⭐ Part one has a length, part two does not — the cap belongs to part two (added 2026-11-20, the coach; fixtures `part_two_*`, `part_one_activity_interval_before_for_time`, control `q9_cap_beside_amrap_stays_open`)

Her answer to TIMER_ROADMAP Q12 (`emom 15 / 2-3 min rest / for time / t,c- 22 min`): *"על החלק השני.. חלק ראשון יש 15 דקות אימון- ואז חלק שני פור טיים"*.

**The rule.** A cap bounds the block that has no end of its own. A block that already has a length (EMOM, AMRAP, every, E2MOM, Tabata, an interval) keeps its own clock and is never capped. Each part gets its own clock, in written order. Part two is started by hand, because the rest between the parts is hers to take.

**How the board recognises the shape: `partTwoStart(lines)`, one predicate with three consumers.** It reads only what she wrote: a REST line (`2-3 min rest`, `3 min rest`, `rest 2:00`, a bare `rest`, a Hebrew rest; a range counts) whose next line OPENS a block with no length (`for time`, `N RFT`, `N rounds:`, `chipper`), with at least one work line under it. No rest line or no such header ⇒ `null`, and nothing changes. Adding it changed none of the 88 existing goldens.

| consumer | what was wrong | now |
|---|---|---|
| the cap gate (`detectTimers`) | `3 rounds:` / `chipper:` after an EMOM: the cap vanished, because the standalone-cap push waits for `results.length === 0` (Q9's guard) | `EMOM 15′` + `TC 22′` |
| the single-line interval's early `return` (roadmap §5, "block A") | `30 sec work, 10 sec rest x3` swallowed the whole For Time under it, capped or not | interval + `TC 22′ · For Time` |
| the last-resort fallbacks (`extractTimerConfigs`) | `5 sets / 3 min run / 1 min rest` lost its clock as soon as part two's For Time existed | `3′/1′ ×5` + `TC 22′ · For Time` |

Already correct before, and checked against the same rule: AMRAP / every / E2MOM / Tabata before a for time, the for time first, and the cap at the top, the middle or the foot of the cell. Part two's clock is built by the same `forTimeCfg()` as the main FOR TIME path, so the label rule cannot drift.

⛔ **Not reached by her answer, so deliberately unchanged:**
- Q9: a cap beside an AMRAP with no part two. `q9_cap_beside_amrap_stays_open` is the negative control; if it ever grows a `TC 16′`, the gate has widened past what she said.
- ~~A FIXED rest between the parts (`3 min rest`): still two clocks.~~ **Answered 22.11.2026: ONE continuous clock** — see the next section. A RANGE rest (`2-3 min rest`, her live cell) is still two clocks.
- Two lengthless blocks under one cap, and `Part 1` + `Part 2` both lengthless with a cap at the foot (`TC: 35 min` → part 2 today).
- An interval with a for time under it and NO rest line between them: block A still returns early.

### ⭐⭐ The coach's answers to page 3, 2026-11-22 evening (fixtures `coach_q2/q3/q4_*_2026_11_22`)

Adiel answered four of the five (copy-button text, via Noam). ⏭ (Q2) still unanswered.

| page 3 | her answer | the board |
|---|---|---|
| q1 range rest | "שעון רציף עם 3 דקות, ⏭ אם מוכנים קודם" | **CHANGED.** `2-3 min rest` is scheduled at its upper end (3′) and the parts run as ONE continuous clock; ⏭ הבא ends the rest early. `chainFromTimeline` no longer refuses a range rest. Her live cell (`comma_tc_live_cardio`) and `part_two_rounds_after_emom` / `part_two_chipper_after_every` now open with the chain, their own clocks behind it. |
| q2 no rest line | "שני שעונים, אני מפעילה את השני" | unchanged (partTwoStart needs a written rest line) — locked by `coach_q2_no_rest_line_two_clocks_2026_11_22`. |
| q3 two lengthless parts + one foot cap | "לשני החלקים יחד" | **CHANGED.** `footCapOverAllParts`: when every numbered part is lengthless and the cell's last line is a cap, ONE `TC N′ · For Time` covers the whole cell (was `P2 · TC 35′`, and `P3 · TC 35′` in the 3-part Friday sheet). A part with its own length, or a cap not on the last line, keeps the old reading (negative controls in the fixture). |
| q4 "ואז" | "תמיד אכתוב ואז / and then" + note | unchanged. Her note: a lengthless `amrap:` inside a part that already has an AMRAP length is "as many reps as possible" inside THAT clock — only the top AMRAP counts; `amrap 10 / 2 min rest / amrap 14` = two blocks. Both already true; locked by `coach_q4_inner_amrap_is_the_top_amraps_2026_11_22`. |

**Extended 24.11.2026 (Noam approved; sw v185)** — explanation page with board screenshots: https://claude.ai/artifact/Rd8jfp63trEe9poigJ9ntp.
- **An interval part one joins the continuous clock** (`partOneIntervalChain`, branch `part-one-chain`). A part one written as a work/rest interval (`30 sec work, 10 sec rest x3`, `30 on 10 off x3`, the fallback's `5 sets / 3 min run / 1 min rest`), a written rest, and a part two with a cap written under it = ONE `tabata` with explicit phases: part one's own intervals → the rest (a range at its upper end) → part two counting down from the cap. Label `30″/10″ ×3 · 3′ rest · TC 22′ (27′)`. Part one's clock is read from part one's lines ALONE (`detectTimers(partOne)` / the fallback), so part two's stations never count. The interval's LAST rest is not run — the written rest takes its place (a chain ends a block on work, never two rests back to back). Part two's own clock stays behind the chain in ⏱↻; the interval's own clock goes, as after an EMOM. Refuses: a staged cell, a rest with no number (`rest`), no cap in part two, part one with anything but ONE plain interval clock. `phasesChain` learned `subPhases` (a work phase that brings its own work+rest schedule). Fixtures `noam_interval_part_one_chained_2026_11_24`, `part_two_for_time_after_single_line_interval`, `part_one_activity_interval_before_for_time`.
- **q5 `x N sets` × stations in the work/rest readers** (the single-line reader and the on/off reader; `setsAtEachStation`). Her live warm-up `30 sec work, 10 sec restx3 sets` over three stations now runs `30″/10″ ×9` (6′), was ×3 (2′). A bare `x3` stays literal. Fixtures `coach_q5_sets_each_station_work_rest_2026_11_24`, `restx_sets_glued_2026_11_16`, `comma_tc_live_cardio`.
- **No rest line after an interval = two clocks (fixed 24.11.2026, Noam "תתקן"; sw v186).** The coach's page-3 q2 answer ("שני שעונים, אני מפעילה את השני") held after an EMOM and an on/off interval, but not after a SINGLE-LINE interval: its early return kept part two only after a written rest, so `30 sec work, 10 sec rest x3 / … / for time: / … / t.c 22` lost the for time and its cap. Now a `for time` / `N RFT` written BELOW the interval keeps its `forTimeCfg()` clock (the same clock the EMOM path gives). The mirror case: `5 sets / 3 min run / 1 min rest / for time: …` — partTwoStart took the interval's OWN `1 min rest` as the boundary and part one lost its clock; now, when the lines above the rest have no interval clock and the run/rest interval reads only WITH the rest line, the rest is part one's (`restIsPartOnes`) and nothing is chained. Not reached on purpose: `3 rounds:` + `t.c` under an interval with no rest line — the cap's owner is ambiguous (Q9), same as after an EMOM. Fixture `coach_q2_no_rest_line_after_interval_2026_11_24`.

### ⭐⭐ Noam's answers, 2026-11-22 — five rules (fixtures `noam_*_2026_11_22`)

He answered five questions of the coach page himself ("אני כבר יכול לענות"):

| page | rule | where | fixture |
|---|---|---|---|
| q4 = Q8 | `time cap` / `cap` / `T.C.` (trailing dot) / `N min cap` **are t.c** | `TC_WORD` widened in one place, so the badge, `capSecondsFromLine` (both directions), the leading-duration guard and the group-letter guards all read it; `badgeFormats` badges the number after a TIME CAP badge | `noam_q8_cap_words_2026_11_22` |
| q5 = Q6 | **a length beside a block's name needs no x** — `hip mobility 6 min`, `A. Deadlift Prog-8 min`, `row 10 min` are clocks | the "named" shape of the leading-duration rule, formerly warm-ups only, now any name; `every` / `כל` / a bare `e` joined the interval-spec guard (without it `EVERY 2:30` grew a ghost `2.5′ EVERY`) | `noam_q6_block_name_length_no_x_2026_11_22` |
| q7 = Q11 | **a rest number with no unit is MINUTES** ("usually there is no lone number of seconds of rest") — except beside a work in seconds or bare (`30 sec work, 10 rest`, `40 work / 20 rest`, Tabata), where it keeps the work's seconds | `BARE_REST_RE` + `bareRestIsMinutes`: the timeline reads `2 rest` as a 2′ rest phase (so `AMRAP 10 / 2 rest / AMRAP 10` chains); the display badge says `min` | `noam_bare_rest_is_minutes_2026_11_22` |
| q10 | **`1 -` is a station only in a list**: a `1 -` with a `2 -` below it (counting up in written order) = stations; a `1 - 5-10 …` with no `2 -` stays as it was | `dashStationIdx`: the station badge and `stationCount` (rotation math) | `noam_dash_stations_by_context_2026_11_22` |
| q11 | **`חלק א'` / `חלק ב'` are parts** like `חלק 1` / `חלק 2` (geresh optional) | `HE_PART_LETTER` → `PART_LABEL`, `partNumberOf` | `noam_hebrew_part_letters_2026_11_22` |

**Display needs the cell, `parseLine` sees one line.** The bare-rest unit and the dash stations are decided per CELL, so `renderWorkout` rebuilds `LINE_CTX` (`buildLineContext`) on every render, and `parseLine` looks the line up there. A line string that means two things in two cells keeps the old reading. Not yet threaded through the layout's own station logic (clean break, category): the badge and the clock math only.

Also answered (q9): the clock has not frozen since the 29.9 fix — that issue is closed.

**Found on the way, fixed:** the card layout's body read `isWarmupCard` two lines before its `const` declaration (since v161), so that layout threw `Cannot access 'isWarmupCard' before initialization` and the board rendered nothing. The declaration now comes first.

### ⭐⭐ Parts of different lengths with a FIXED rest: ONE clock that moves on its own (added 2026-11-22, the coach; fixtures `coach_q1_*`)

Her answer to page q1 (a voice note): *"באחד הייתי רוצה, נגיד לדוגמה שזה רץ חמש עשרה דקות ואז זה אוטומטית כאילו ממשיך לשלוש דקות מנוחה, ואחרי שלוש דקות מנוחה יכול לרוץ לבד על הזמן הנותר"*. For `emom 15 / 3 min rest / for time … / t.c- 22 min` that is **one** clock, `EMOM 15′ · 3′ rest · TC 22′ (40′)`: fifteen one-minute beats, the rest, then the for time **counting DOWN from its cap** (her "הזמן הנותר", option B on the page — the competition cap clock; `⏭ הבא` ends a phase early). Her answer to q3 ("כן, תמיד") confirms the cap at the foot is part two's.

**What changed.** `chainFromTimeline` refused any chain whose blocks differ in length — the uniform rule, kept because the flat work/rest cycle cannot express 15 → 3 → 22. The explicit `phases` schedule (`tabataPhaseAt`, 2026-08-11) can, so the uniform rule now guards only the flat chain. Non-uniform → `phasesChain(timeline)`, the expandable branch's builder, now a shared function: an interval block expands into its intervals, an AMRAP / TC block is one phase of its written length, a rest is its own phase. The for time alone stays behind the chain in ⏱↻, exactly as it already did behind a uniform chain. Also chains now: `t.c 14 / 12 rft / 2:00 rest / amrap 12` (14′ → 2′ → 12′) and `EMOM 10 / 2 min rest / EMOM 8` — Q3's "sometimes one clock, sometimes two" is gone for written fixed rests.

**It refuses rather than guesses:**
- a **range** rest (`2-3 min rest`, the `range` flag on the timeline's rest phase): which end is the schedule is her call, still open — so her live cell `comma_tc_live_cardio` keeps its two clocks;
- a **staged** cell (`ואז` / `and then`, `isStageLine`): the athletes decide when the next block starts (the 2026-08-10 rule) — `coach_q1_staged_stays_two_clocks_2026_11_22`;
- a work phase that is neither an interval block that divides evenly nor a NAMED block (AMRAP / TC) — a bare `9 min work` is her summary line (`du_is_not_group_d`).

The fact channel learned that a phases chain runs each block's own length (`configSeconds`: consecutive work phases sharing a label are summed — `emom 15` = 15 × 60″). ⚠️ Cosmetic, not fixed: the round counter counts every work phase, so the EMOM reads `3/16` (the for time is phase 16). The 4.10 `every … → amrap` chain has the same behaviour.

**Not reached (still two clocks):** no rest line between the parts (the page said the same answer would apply; not built — block A, and a lengthless header right under a block cannot be told from a sub-list without a rest); a for time with no cap after the rest (nothing to count down).

### The clock reads decimals too (added 2026-09-03)

The display half above only paints the badge. The DETECTOR had the same bare
`\d+` in every duration lexer, and it failed three different ways:

| cell | clock was | now |
|---|---|---|
| `AMRAP 2.5 min` | `AMRAP 2′` — half silently truncated | `AMRAP 2:30` |
| `5 sets / 3 min run / 2.5 min rest` | `3′ run` — the interval clock lost entirely | `3′/2:30 ×5` |
| `FOR TIME … 7.5 min tc` | no cap at all — an UNCAPPED block | `TC 7:30 · For Time` |

Three shapes, three severities: a wrong value, a lost clock, and a silent
un-capping where nothing on screen looks wrong.

The middle one needed **two** blind spots to line up. `parseDur` could not read
`2.5 min`, *and* `restPairRe` — the guard that tells the leading-block-duration
rule "this cell is the WORK half of an interval, stand down" — could not see a
decimal rest either. So the ghost `3′ run` count-up won the slot that
`detectActivityInterval` should have had. Fixing only the first would have left
the clock missing; this is the "half-applied rule" failure mode again.

Fix: `minsToSec`/`secsToSec` (which also force every duration onto whole
seconds, the only unit the clock counts), `DUR_NUM`/`DUR_NUM_POS` in ~19
lexers, and labels through `fmtDur` instead of `${mins}′` /
`Math.floor(cap/60)`. `fmtDur` is byte-identical for whole minutes
(`fmtDur(720)` → `12′`), which is why all 40 pre-existing goldens passed with
**0 diff** — the change is invisible to every integer workout.

⭐ **The guard, and it is Noam's, not a tidiness rule:** *"רק תשים לב שמדובר
בציון דקות ולא 2 נקודה וסעיף 5"*. A decimal may become a duration **only where
a time unit or a format keyword is bound to it** — min · sec · AMRAP · EMOM ·
t.c · work · rest · on · off · M:SS. That binding is what keeps her SET
NUMBERING out of the clock: `1.5 REPS- 70-75%` is set 1 · 5 reps, and no lexer
can read it as a minute and a half because "REPS" is not a time unit. **Never
widen one of these patterns to accept a bare number.** The fixture
`set_numbering_is_not_a_duration` is the non-vacuous guard: a whole wave, not
one timing word, golden = an EMPTY timer list.

Guarded by `decimal_amrap`, `decimal_interval_rest`, `decimal_time_cap` (each
with `expectTimers` **and** `forbidTimers` naming the exact wrong clock it used
to produce) and `set_numbering_is_not_a_duration`.

⚠️ **Still integer-only, deliberately:** `writtenTotalMin()` — the explicit
`(40 min total)` override. It returns MINUTES to six call sites that each
multiply by 60, so widening it means auditing all six for fractional seconds,
and a coach writing a decimal *total* has never been seen. `isInstruction`'s
`^\d+\s*(rounds?|min|sec…|sets?)` is also still integer-only, so `1.5 min work`
is not classified as a timed line — display and detector agree on missing it,
which is the safe direction (see "UNTIMED work may precede the block duration"
for what the unsafe direction costs).

📌 **A correction worth keeping.** This section first reported the third row as
`TC NaN′` — a visible `NaN` on the gym TV. That was wrong, and it was wrong
because of the PROBE, not the board: the ad-hoc script passed the row's section
label where `extractTimerConfigs` expects `partCapSeconds` (a number), so
`Math.floor("מטקון"/60)` produced the NaN. The real defect was quieter and
worse to ship — a cap that silently vanished. **A throwaway probe has no
argument checking; the harness does. Reproduce in a fixture before believing a
symptom**, especially a dramatic one.

### ⭐ Notes hang BELOW the workout — display only (added 2026-09-26, fixture `notes_below_workout`)

Coach 2026-09-22: *"identify T.C, time cap and RX as part of the notes … the
workout itself one unit, and the weights lower or at the side."* `isNoteLine()`
is the rule; `orderNotesLast()` moves each block's notes to the END of that
block (a block = lines between `part N` headers) and they render as
`.note-line` (smaller, slate, dashed divider on the first = `.notes-start`).

A note is: a bare cap (`TC: 35 min`, `t.c 20`, NOT `for time (tc 20)`), a
**leading** `rx`/`weights`/`scale`, a `*`-line, a goal/`מטרה` line, or a
**mostly-Hebrew** line (she writes exercises in English, explanations in Hebrew).
- **A parenthetical doesn't vote on the language** — her live `row/ run (אפשר לשלב)`
  has more Hebrew letters than Latin and is an exercise.
- **Never a note:** a part header (`Part 2- מחליפים אחרי סיבוב שלם!`), a line
  starting with a digit or `#`, `rx` mid-line (`20 wall ball (rx 9/6)`), a
  Hebrew line inside a warm-up (there Hebrew can BE the exercise).
- A block that is all notes (or has none) renders exactly as written.
- **Detection never sees the reorder.** `extractTimerConfigs` still reads
  `cell.lines` in written order. `partCapHints`' orphan-cap test uses the same
  `isNoteLine` (one rule, two consumers); all 53 goldens were byte-identical.
- A note is never the first line of a column (`boundaryRank` → -1), so the
  splitter can't tear it away from the work it annotates.
- Three render paths were wired separately (flow / spread card / short card).
  The layout pass asserts both the flow path and a single-cell row.

### ⭐ A lead-in never ends a column (added 2026-09-27, fixture `leadin_never_ends_column`)

The anti-widow rule ("never strand a header at a column bottom") was
**documented since 2026-07 and never implemented**. The same thing happened with the ≥3 floor. Her live
CARDIO `1` showed it: 10 real lines against `MAX_PER_COL` 8 is a *genuine*
overflow, so the floor drops to 1. Group A is atomic, so the only legal break
was right after `skill:`, leaving one label beside nine lines. The same cause hit WOD `2`, where a legal
3|3 split tore `Part 1 / 3 rounds:` from its three exercises.

`endsOnLeadIn(i)` rejects a break whose previous column would end (spacers
skipped) on a **lead-in**: a line ending `:`, a part header, a group header
(`A -`), or a bare sub-group label (`A1.`). It is applied in both the balanced
split and the whole-group split. **A lead-in is never worth a break, even under
overflow.** With no legal break the section stays one column and autoFit
shrinks it, and one column is the right answer for a section that is one unit.
The layout pass asserts it on her verbatim sheet, and it fails on the old code.

⚠️ The same fixture surfaced a **timer gap**, left open for the coach: CARDIO `1`
(`2 Rounds Of:` four `1 Min` + `A2. 7 Min`) gets no clock (`ignoreFacts`).

### ⭐ Badge colour legend: one meaning per colour (2026-10-01, audit plan step 3, Noam's decision 1)

| Colour | Class | Means | Examples |
|---|---|---|---|
| 🔴 red | `time-badge` | **what the clock reads**: a duration, a format keyword, an AMRAP/EMOM length, a cap | `40 sec`, `2 דקות`, `2:30`, `AMRAP` `12`, `t.c` `14` |
| 🟠 filled orange | `station-badge` | a **station / item number** | `1.`, `1)`, `1#`, `#1`, `2+3#`, `2 & 3#` |
| 🟣 violet | `count-badge` | a **count** | `×5` (from `5 sets`), `×3` (from `x 3`) |
| 🟡 amber text | `rep-number` | **amount of work**: reps, ladders, distances, wave set numbers | `10` burpees, `21-15-9`, `1.` in `1.5 REPS` |
| 🟦 cyan, filled | `group-badge` | a **block boundary** | `A`, `SET 1`, `PARTNER 2`, `CASHOUT` |
| 🟦 cyan, light | `subgroup-badge` | an **item label inside a block** | `A1`, `B2` |
| 🔵 blue | `rx-badge` / 💊 | Rx / load / scaling | `rx+`, `rx: 22.5/15` |
| 🟢 / 🟠 | `work-badge` / `hold-badge` | WORK / HOLD | |
| ⚪ slate | `.note-line` | a note, floated below its block | `*המטרה…` |

Station numbers and counts took the new colours from the board's own palette families: the WOD orange `#ea580c` and the CARDIO violet `#8b5cf6`. **Decision 1 was explicit: separate counts from station numbers.** Until 2026-10-01 a station `1.` borrowed the duration red, `1#` borrowed the rep amber, and `×5` was red as if it were a duration. The station badge is **filled**, so at TV distance it never reads as an amber rep count, which is text only. ⚠️ Not converted, on purpose: a dash or parenthesised number (`1 -`, `1-`, `(1)`). `10 - 15 burpees` is a rep **range** and `(4)` is a clean-progression complex. These stay amber, and `test/equivalence.mjs` lists them (step 6).

**The other three step-3 rules:**
- **One duration pass, `badgeDurations()`, on every category, before any rep rule.** That covers WORK/HOLD, SET / PARTNER / CASHOUT, group and part-header tails, instructions and exercises. These all used to show the duration as an amber rep count, or showed nothing, while the clock read time: `work: 40 sec`, `1 minute rest`, `2 mins rest`, `rest 2 min`, `30 שניות פלאנק`, `Set 1: 30 sec hold`. The rep rules are anchored at `^`, so once a leading duration is badged they cannot see it. `replaceOutsideSpans()` keeps every pass from touching an existing badge.
- **`badgeFormats()` badges the keywords and the AMRAP/EMOM length.** The length is the same number the shared format-length reader feeds the clock (`AMRAP` `12`, `12'` `AMRAP`). It uses one keyword list, `FORMAT_BADGE_RE`. The generic path's copy had drifted (no TBATA).
- **A structural line is never a note (`isStructuralLine`).** That covers part / group / sub-group / `Set N` / `סט N` / `תחנה N` / station-number lines. Hebrew-dominant headers like `A. סקוואט אחורי` used to be classified as explanations and moved **below their own exercises**. **All three render paths share `warmupZone()`.** The spread and single-card paths used to pass no warm-up zone, so a Hebrew warm-up line rendered after the CASHOUT.

Also fixed on the way: `2 & 3#` never got its station marker. `STATION_BODY` ran on escaped html, where `&` is `&amp;`. Found by `test/equivalence.mjs`.

Measured: the display ⇄ detection mismatches in `test/equivalence.mjs` fell from 37 to 5. The 5 left are `:`-ending headers (step 6), `30 rest` (the display invents `sec`, an open question under decision 7) and `Part 1 - 8 min` (the fact channel reads it as a range, audit F24). All 80 goldens are byte-identical, because display changes do not touch the parse tree.

### Section Colors
- WOD sections: orange gradient `#ea580c → #f97316`
- CARDIO sections: purple gradient (default theme)

### Warm-up Detection
Tracks zone from "warm up" line until next sub-header (AMRAP/EMOM/FOR TIME/EVERY).
Numbered items (`1. 10 Hip 90-90`) do NOT reset `inWarmup` — only sub-headers do.
Warm-up zone gets amber tint + side border (`.warmup-part`).

### TV Navigation Panel
Fixed bottom-center panel: ◄/► cycle parts, section filter (WOD/CARDIO/הכל), 🏠 reset.
- Active section button: red highlight
- Panel hidden in BOARD and PR modes
- **Stable ◄ ► position (option B, 2026-07-09):** the nav is center-anchored (`left:50%; translateX(-50%)`), so anything that changed its width slid ◄ ► sideways. The per-part timer buttons (`#tvTimerBtn`, `#tvTimerCycleBtn`) toggle as the coach navigates parts (some parts have a timer, some don't), which used to resize the nav and force her to re-aim the remote each time. Fix: those buttons now hide via **`visibility:hidden` (reserved box), not `display:none`**, and `#tvTimerBtn` has a **fixed 11rem width + ellipsis** so a longer timer label can't change the width either. Result: nav width is constant → ◄ ► never move. Verified headless (nav width + ◄ x-pos identical across no-timer / short-label / long-label+cycle states). Trade-off: ~11rem of the nav is always reserved even when no timer is present.
- `setTvSection()` triggers autoFit retries
- **`setTvSection()` preserves `partFocusIndex`** across section switches (clamped to the new section's max part count). Re-runs `applyCenterFocus()` so the center overlay retargets the new section's part instead of staying frozen on the previous section. Drops out of focus entirely only if the new section has zero parts. Fixes the "stuck overlay when switching WOD ↔ CARDIO" bug (v24).

### Center Focus Overlay (⊙)
Full-screen overlay for focused part. Starts at `top: 80px` (top bar stays visible).
Font auto-fit: binary search (14 iterations), 8% safety margin.
Close: press ⊙ again or 🏠.

### Docked timer clock position — TOP-CENTER (rewritten 2026-07-27)
The docked timer clock (`#floatingTimerBar.timer-dock`) is a **big fixed box at the TOP-CENTER** of the board (`position:fixed; top:2px; left:50%; translateX(-50%)`, orange border, blurred dark bg). History: it was top-right (2026-07-09), then the coach asked for bigger + top-center. Three `:root` tuning knobs:
- `--timer-clock-size` (12vw→**10vw**) — the digit size.
- `--timer-dock-h` — the TOP space `#wodArea` reserves so the workout sits BELOW the clock, **never covered**. **`syncTimerTopReserve()` measures the clock box's real height every state change (throttled ~4×/sec, change-guarded) and writes it to `--timer-dock-h` (+12px)** — so the reserve always exactly matches the box (any size, any state: countdown vs running, phase line present or not). A reserve change debounces a re-fit (autoFit / applyCenterFocus). The static 30vh is only a first-paint fallback. **Do NOT hard-code the reserve; a static value that's smaller than the box lets the clock override the workout text** (the CARDIO-purple-bar bug, 2026-07-27).
- `--timer-dock-w` — only used by legacy split fallbacks now.
`#ftbRound` (round number, e.g. "R1/9 · tot …") enlarged to **2.3vw bold** (coach: read it "within" the stage). **Center-focus:** the same reserve applies to the `#tvCenterOverlay` via the `.clock-reserve` class (`padding-top: calc(--timer-dock-h - 80px)`, since the overlay sits at `top:80px`) — replaced the old top-right flow-around-corner spacer. **Split mode** resets `left/transform` to keep its in-flow column between `#wodArea` and `#scoreboardArea`.

### QR Code Positioning
`repositionQR()` picks a **bottom corner only** (bottom-right → bottom-left) via `_findBestCorner(w, h, null, /*onlyBottom*/ true)` — the top corners are reserved for the docked timer clock (2026-07-09). `_findBestCorner`'s 4-corner list (top-right → top-left → bottom-right → bottom-left) is still available when `onlyBottom` is falsy.
Overlap detection uses **line-level elements only** (`.exercise-line`, `.flow-section-header`, `.scoreboard-table td`) — NOT large containers (false positives).
Call `repositionQR()` 900ms after render and 350ms after mode switches.

## Timer System (added 2026-03-19, phase-display added 2026-04-13)

5th display mode (`mode-timer`). Timer engine runs client-side via `requestAnimationFrame`. Coach controls via Apps Script.

**6 types:** AMRAP (countdown), For Time (count up + cap), EMOM (interval beeps), Tabata (work/rest), Custom intervals (30/10 etc.), MIX (custom intervals)

**State machine:** `idle → configured → countdown321 → running → paused → finished`

**Audio:** Web Audio API + 25 pre-rendered Harry voice MP3s (ElevenLabs; round calls 2–15) loaded as AudioBuffers for zero-latency playback.

**Sync:** Coach POSTs `timerCommand` to Apps Script. Board polls `getTimerState` every 2s via JSONP. Timer runs locally (no network latency). `getTimerState` is exempt from PIN (like `getWorkoutSheet`).

**Coach panel:** "⏱ טיימר" tab in coach.html. Type selector → config form → START/PAUSE/RESUME/RESET.

### ⭐ Shared vocabulary — one source per thing the coach can write (added 2026-08-08)

The **3-parallel-places rule kept being half-applied** because it relied on
someone remembering to grep. It cost the whole clock three times (`EVEY`,
`e2momx`, `tbata`) and cost the station badge once (`#1` hash-first matched only
some of five regexes). The fix is structural: every alias is now **one const**,
and each site builds its regex from it — a half-applied alias becomes impossible
rather than merely discouraged.

| Const | Covers | Consumers |
|---|---|---|
| `EVERY_WORD` / `everyRe` | `EVERY · EVEY · EVRY · EVREY` | rotation paths, format-header, warm-up reset |
| `STATION_HASH_FIRST` / `STATION_NUM_FIRST` / `STATION_BODY` | `#1` · `1#` · merged `2+3#`/`2-3#`/`2,3#`/`2 & 3#` | `stationCount`, the orange highlight, the clean-break `isStation` |
| `STATION_MERGE_SEP` | splits `2+3` into two stations | `stationCount` |
| `UNIT_STRICT` / `UNIT_LOOSE` / `MIN_WORD` | `min·mins·minute·minutes` / `sec·secs·second·seconds` (+ bare `m`/`s` in LOOSE only) | duration lexing everywhere |
| `PACE_DESCRIPTOR` | `easy · recovery` — a word that makes a nearby duration deliberately clockless | the leading-block-duration exclusion **and** `extractTimingFacts`' ignored list (added 2026-08-13; they were two drifted copies — see below) |
| `isExerciseLine` | "a line that prescribes an exercise" | `rotationRounds`, the custom work/rest fallback |
| `lineSplitRe()` | the concat-repair + mid-line-station split rules | **both** parse paths (was duplicated verbatim as `rawLines`/`rawLines2`) |

**⚠️ `UNIT_STRICT` and `UNIT_LOOSE` must NOT be merged.** Bare `m` is *metres*
(`3000 m run`, `400 m on the rower`), so it is only safe where the pattern is
already anchored by a literal `work`/`rest` keyword. That distinction is
semantic, not accidental — see the on/off note above.

**Two real drifts were found and closed by doing this, both silent until now:**

1. **The unit alias was written two ways** — `min(?:utes?)?` (min · minute ·
   minutes) at **18** sites and `min(?:ute)?s?` (which also accepts the coach's
   **`mins`**) at **11**. So `4 mins on 1 min off` parsed in some paths and not
   others, purely by which spelling that path had been copied from. All
   normalized to the permissive union (same for `sec`). Fixture:
   `plural_mins_alias`.
2. **The exercise-line filter had two copies that disagreed** — `rotationRounds`
   excluded lines leading with `set`/`round`, the custom work/rest fallback's
   copy did **not**. A bare `3 sets` line therefore counted as an *exercise* in
   one path and not the other, inflating the fallback's round count by one per
   such line (`30″/10″ ×4` where the stations say ×3 — a 20-minute clock on a
   15-minute block). Verified counterfactually on both filters, not assumed.
   Fixture: `exercise_line_filter_drift`.

**All 26 pre-existing goldens were byte-for-byte unchanged** by the whole
consolidation — that is what proves it unified without shifting behaviour.

### ⚠️ The last invented value — `rounds = exerciseLines.length || 5`

One guess remains in the pipeline, and it is a live violation of the
no-invented-values rule: with no `×N`, no written total, no same-line
`N sets of` and no countable exercise lines, the custom work/rest fallback
guesses **5 rounds**. Nothing the coach wrote says 5.

**It is deliberately NOT deleted.** Deleting it blind turns every sheet of that
shape from a working clock into **no clock**, and nobody knows how many there
are — which is the same silent-loss failure this whole section exists to
prevent. **Measure first:**

- Every firing is recorded by `recordInventedValue()` to
  `localStorage['wodboard-invented']` on the real board (rolling 40, deduped
  against re-parses, never shown on screen). Read it off the gym TV with
  `JSON.parse(localStorage['wodboard-invented'])`.
- The config carries `roundsInvented: true`, which surfaces in
  `timerParseReport().invented`; the harness prints **which fixtures depend on
  the guess** (today: only `invented_rounds_fallback`, the fixture that exists
  to make the cost of deletion concrete).
- A written total still overrides it, and clears the flag.

**Delete it when** the record shows it unused, or the coach confirms blocks of
that shape should be clockless. Then `invented_rounds_fallback`'s
`expectTimers` becomes `forbidTimers`.

### ⭐ Making SILENCE measurable — timing facts + branch coverage (added 2026-08-08)

Every incident in this file has one shape: the coach writes a workout, **one token doesn't match**, and detection returns `[]` — on the gym TV, in front of a class. `EVEY`, `e2momx`, `min`+`on/off`, the `(40 min)` total, today's `part N:` header. The reason they all shipped is structural, and it is worth stating plainly:

> **`[]` is also the CORRECT answer when she genuinely wrote no timing.** The no-invented-values rule is right — and it makes a parse *failure* indistinguishable from correct behaviour. Nothing in the pipeline could tell the two apart, so these bugs were only ever found by someone noticing a wrong clock in the gym.

Two guards now close that gap. Neither changes a single config — they are pure audit channels.

**1. Timing facts + the unexplained-facts assertion (`extractTimingFacts` / `timerParseReport`).** A **timing fact** is a number that lexes *with timing context bound to it*: a real unit word, an `M:SS` colon form, or a format keyword carrying its own length (`AMRAP 14`). That binding is what keeps rep counts, loads and calories out — `21-15-9`, `10 push up`, `@75%`, `30 cal` carry no unit, so the false-positive problem is solved **at the lexer**, not by thresholds.

- ⚠️ **Bare `m`/`s` are NOT units here** — `3000 m run` is metres. Same reason the on/off parser rejects them.
- Facts are extracted from the **RAW cell text, before `parseAppsScriptData`'s splits**, so the audit covers preprocessing too. This is essential: today's bug destroyed the information *in the part splitter*, downstream of any line-level check.
- Ranges (`40-60 sec Plank`) and pace descriptors (`20 min easy row`) are claimed FIRST and recorded as **intentionally ignored**, so their numbers can't be re-read as durations. Intentional non-detection becomes an assertion instead of an absence.
- Counts (`×N`, `N sets`, `N rft`) are recorded for context but **never asserted** — a count can legitimately be folded into a total the config never stores as its own field. They are also kept out of the `seconds` field: letting `3 sets` land there made a counts-only cell look "dark".
- The harness asserts, per fixture: **every written duration/cap reached some clock, or is listed in `fixture.ignoreFacts` as a deliberate miss.** `fixture.ignoreFacts` is the escape hatch — use it only when the miss is intended, and say why.

**2. Detection-branch coverage (`TIMER_PATHS` / `tpHit`).** A branch no fixture exercises is indistinguishable from a branch that works. The in-cell part-split branch had **zero** coverage for months. The harness now counts hits on each structural branch of `extractTimerConfigs` and **fails** on any at 0 — either write a fixture or delete the dead branch. Deliberately at BRANCH granularity, not per-regex: that is where the structural bugs have actually been.

**These paid for themselves on the first run.** The property test immediately flagged `activity_interval` — a fixture *named after* `detectActivityInterval`, whose golden was an **empty timer list**. The detector was reachable only from inside the part-split loop, so the coach's plain interval style (`5 sets / 3 min run / 1 min rest`, no part headers) produced no timer at all. The fixture had been silently asserting that the detector does nothing, because **a golden captures whatever the code does, not what the fixture means.** Now fixed (`3′/1′ ×5`) and locked with `expectTimers`.

**The lesson for anyone extending this file:** a golden is change-detection, not correctness. Give every fixture an `expectTimers`/`forbidTimers` claim, and let the property test decide whether silence is intent or failure.

> ⚠️ **THE BLIND SPOT IN THIS ASSERTION, found 2026-08-13 — read it before trusting a green property test.** The channel measures only what its own ignore-list does not already excuse, and that list held a **second, drifted copy** of a detector exclusion (`warm up`/`cool down`, alongside `easy`/`recovery`). So the coach's `8 min WARM UP :` — a written duration that reached no clock — was recorded as `ignored: "pace"` and the assertion agreed it was deliberate. **A fixture of that exact cell would have passed with an empty timer list, for months.** Verified by reverting the fix: the new fixture fails on `expectTimers` alone while the property test stays silent.
>
> Stated generally: **every entry in `ignoreFacts`, and every ignore const shared with the detector, is a hole in the property test by construction.** The audit cannot contradict a rule it contains a copy of. Two consequences for anyone extending this: (a) an exclusion lives in **one** const consumed by both sides (`PACE_DESCRIPTOR`), never copied — a drifted copy is worse than a shared one because it silently *widens* the hole; (b) an exclusion needs a fixture asserting its **positive** case (`set_wave_lift`'s "20 min easy row" stays clockless), the same "a suppression needs a surviving positive case" rule that `TIMER_ROADMAP` §2b learned from the compound clock.

### Chained interval detection (`buildWorkoutTimeline`)
Two-layer detection. Layer 1 sequential timeline parser scans lines top→bottom, classifies phases (WORK/REST/TIME_STANDALONE). If 2+ uniform WORK phases + REST found → one chained Tabata-style timer with `skipLastRest: true`. Layer 2 regex fallback (AMRAP N, EMOM N, every X:XX ×N, Tabata 20/10, custom on/off, For Time, t.c N) runs if no chain detected.

Sanity limits for chains: total ≤ 90 min, work ≥ 30s, rest ≤ 10 min. Uniform durations only for the FLAT chain; blocks of different lengths go through the explicit phases schedule since 2026-11-22 (see "Parts of different lengths with a FIXED rest").

Chained timer button label: `${timerName} ×${rounds} · ${workMins}' work / ${restShort} rest` → e.g. `AMRAP ×3 · 10' work / 2' rest`.

**Custom work/rest units — `min` as well as `sec` on BOTH keyword pairs (fixed 2026-08-03, fixture `minutes_on_off_intervals`).** The coach wrote `4 min on 1 min off x 4` and the block produced **no timer at all** on the gym TV. Two work/rest patterns existed and she wrote the gap between them:

| pattern | keywords | units |
|---|---|---|
| timeline single-line (~2620) | `work` / `rest` only | min **and** sec |
| Layer-2 regex fallback (~2944) | `work`/`on` and `rest`/`off` | **sec only** |

`min` + `on/off` matched neither. Nothing else caught it either — no AMRAP/EMOM/`every`/tabata/for-time keyword, no `t.c` cap, and the *leading standalone block duration* fallback requires the **first content line** to lead with `N min` (here it is `Metcon:`), so not even a wrong 4-minute count-up appeared. Same silent-total-loss shape as the `EVEY` typo: one unrecognised token costs the whole clock.

Fix: the fallback's unit group is now `(min(?:ute)?s?|sec(?:ond)?s?)?`, read **independently on each side**, defaulting to **seconds** when omitted (so `30 on / 10 off` still means 30″/10″). The label goes through `fmtDur` → `4′/1′ ×4` instead of the old hardcoded `240″/60″`. A total-duration sanity check (`(work+rest)×rounds ≤ 90 min`) guards the newly-reachable large values; it is unreachable from a seconds-only interval, so no existing behaviour changed (all 19 prior goldens unchanged).

**A `N/M` pair is a blue 💊 load only when what follows is NOT a work amount (fixed 2026-10-12).** `12/10 cal row/bike` (calories, men/women) was painted as a blue 💊 Rx pill beside `rx: 42.5/ 35`. Noam: only the rx is blue, and the row is a regular line. The weight-pair rule now skips `cal`/`calories`/`reps`/`m`/`meters`/`km`, and the leading `12/10` gets the amber rep number like its siblings. Asserted in BADGE_CHECKS (`rx-pill`).

**`every` may touch its number (fixed 2026-10-12, fixture `every_glued_to_number_2026_10_12`).** Her WOD strength block read `every2:30 x 5`, and it got no clock. Every every-reader required whitespace after the word. Now every tail is `\s*`, and the tail must still start with a digit, so `everyone` is not read.

**`N work, M rest ×K` over K written AMRAPs ends on the last AMRAP (2026-10-16, Noam).** When exactly K `AMRAP <work length>` lines sit under the spec, the clock is the same workout as `AMRAP / rest / AMRAP / …`. That spelling already ends on the last AMRAP (`skipLastRest`), so this one does too: 33:00, not 34:30. A plain interval (`2 min work, 2 min rest x 4`) keeps its written last rest. Asserted in `timer-nav.mjs`.

**`10 min work,1:30 restx3`: no space after the comma, an M:SS rest with no unit, and the ×N glued to `rest` (fixed 2026-10-16, fixture `work_rest_glued_comma_and_x_2026_10_16`).** Over three `Amrap 10` blocks this showed three separate AMRAP clocks with no rest. Three fixes: `WR_BEFORE` refuses a comma only between digits (`2,5` stays a decimal); an M:SS side needs no unit (a plain number still does); and `rest` may touch `x3`. Result: one continuous clock `×3 · 10′ work / 1:30 rest`.

**A work/rest side is M:SS whole, or a number + unit — never a number starting mid-number (fixed 2026-10-05, fixture `mss_work_min_rest_2026_10_05`).** Her metcon read `2:00 min work, 2 min rest x 4 sets`. Both work/rest readers (the single-line path and on/off pattern A) took the `00` after the colon as the work length, and the board showed `0′/2′ ×4`. Each side is now `WR_NUM` (`M:SS` or a plain number) behind `WR_BEFORE` (`(?<![\d:.,])`), and is read by `wrSeconds`. With `M:SS`, a unit written after it (`2:00 min`) is redundant.

**A written TOTAL overrides a written `×N` — in the single-line interval path too (fixed 2026-08-04, fixtures `cardio_written_total_beats_xN`, `single_line_interval_no_total`).** The coach's CARDIO cell reads `4 min work, 1 min rest x2 sets of all (40 min)` over 4 numbered stations. The board showed `4′/1′ ×2` — a **10-minute clock on a 40-minute block**. 40 ÷ (4+1) = **8** rounds; `x2 sets of ALL` × 4 stations = 8 as well, so both readings agree and the ×2 was simply wrong.

The rotation paths had implemented "written total beats written ×N" since 2026-07-13, but the **single-line interval block owned its own inline round-count math** and never consulted a total. Fix: `writtenTotalMin()` / `writtenTotalRounds()` / `stationCount()` / `rotationRounds()` are **hoisted to the top of `detectTimers`** (they were declared inside the `if (!chained)` rotation block) and the single-line block calls the **same** `writtenTotalMin()`. The whole point of the helper is that the several shapes the coach writes one workout in can't drift apart — **do not re-derive a total inline.**

- Priority in the single-line path: **written total ÷ (work+rest) → written `×N` → nothing.** Nothing written ⇒ no timer, never a guessed default.
- The **same** sanity guards (`workSec ≥ 5`, `restSec ≥ 1`, `2 ≤ rounds ≤ 30`, total ≤ 90 min) apply to whichever source supplies the count; a derived count outside them **falls back to the written ×N** instead of emitting garbage.
- `writtenTotalMin()` learned the **bare parenthetical `(40 min)`** (it previously required the literal word `total`). The closing `)` is **required immediately after the unit**, so the `4 min` / `1 min` of the work/rest pair itself can never be swallowed. Because the helper is shared, the rotation paths gained the same form — consistent with the already-documented "a written total still wins".
- ⚠️ **`writtenTotalMin()` scans the whole cell, and it must.** `parseAppsScriptData` **splits that very line** into `…rest x` | `2 sets of all (40 min)` (the `(?<=letter)(?=\d+\s+letter)` rule, ~4746), so neither the `×N` nor the total is reliably on the same line as the work/rest pair. That split is also why the wrong `×2` actually came from the *custom work/rest fallback* (~3007, whole-text scan) rather than from the single-line block, which had bailed for want of a `×N`. Reading the interval line alone would have fixed nothing.
- The no-total case is **byte-for-byte unchanged** (`4′/1′ ×2` from the fallback) and locked by `single_line_interval_no_total` + `forbidTimers`.

✅ **Sibling gap CLOSED — the `on`/`off` wording obeys the same rule (2026-08-04, fixtures `on_off_written_total_beats_xN`, `on_off_no_total_unchanged`).** The custom work/rest fallback (~3007) used to read its `×N` inline without ever consulting `writtenTotalMin()`, so the identical workout written `4 min on 1 min off x2 sets of all (40 min)` still resolved to **×2** (a 10-minute clock on a 40-minute block) while the `work`/`rest` wording of the same cell resolved to ×8. **The coach writes one workout in several shapes; the shapes must not drift apart** — that is the whole reason `writtenTotalMin()` is hoisted to the top of `detectTimers`, and it is why the fallback now **calls the shared helper instead of re-deriving a total inline.**

- **The rule, uniform across these three work/rest paths (rotation / single-line interval / on-off fallback):** priority is **written total ÷ (work+rest) → written `×N` → nothing.** A written total is the one number that cannot be mis-derived, so it beats every `×N` form. ⚠️ **"All three" was an undercount** — `mmssXmRe` is a fourth consumer of the same rule and went unwired until 2026-08-20; see the `(N Rounds)` section below. When claiming a rule is uniform, enumerate the callers by grepping the helper, not from memory of the paths you just touched.
- In this path "written `×N`" means the whole existing chain — explicit `×N`/`N rounds` → same-line `N sets of` → exercise-line heuristic → 5 — and that chain is **untouched**. The total override is applied *after* it, so with no total (or an insane one) every existing form resolves **byte-for-byte** as before: `4′/1′ ×2` stays ×2, the coach's real Metcon `4 min on 1 min off x 4` stays ×4 (1200 s), `30 sec on 10 sec off x 8` stays 30″/10″ ×8.
- The **same sanity window** as the single-line path guards the derived count (`work ≥ 5″`, `rest ≥ 1″`, `2 ≤ rounds ≤ 30`, `(work+rest)×rounds ≤ 90 min`). A derived count outside it is discarded and the written `×N` stands — never garbage, and **never an invented value**: no total written ⇒ the derived count is 0 ⇒ it contributes nothing.
- Verified on the resolved config, not on a green suite: `240″ work / 60″ rest × 8 = 2400 s`. `forbidTimers: ["4′/1′ ×2"]` on the positive fixture and `forbidTimers: ["4′/1′ ×8"]` on the negative one lock both directions — the second is what proves the change cannot invent a total where none is written (its golden was captured **before** the code change and still passes after).

⚠️ **Bare `m`/`s` aliases are deliberately NOT accepted here**, though the timeline pattern accepts them. That pattern is anchored by the literal words `work`/`rest`; with `on`/`off` a line like `400 m on the rower` would false-positive.

**The bare `tabata` keyword is now a LAST resort, not a pre-emption (fixed 2026-08-03, same fixture).** The same sheet's warm-up cell reads `warm up tabata` + `3 sets of 30 seconds on 10 seconds off pause squat`. The keyword used to fire **first** with the classic 20/10 ×8, after which the custom-interval block was skipped by its own `!results.some(r => r.type === 'tabata')` guard — so a **guessed** 20/10 ×8 replaced her **written** 30/10 ×3. A live violation of the no-invented-timer-values rule, and the clock on the gym TV was simply wrong.

The keyword push now sits **after** the custom block and fires only when nothing else produced a work/rest clock (custom interval, single-line interval, or a chained timeline) — i.e. only when she named the format but wrote no durations. When she *did* write values the keyword merely **names** them: `Tabata 30″/10″ ×3`. `forbidTimers: ["Tabata"]` in the fixture locks the bare default out.

**Round count from `N sets OF <spec>` — same line only.** To get that ×3, a written count is read from `^\s*(\d+)\s*sets?\s+of\b` **on the line carrying the work/rest spec itself**. Deliberately narrow: a bare `N sets` on its **own** line above a station list stays ROTATION semantics (sets × stations — see the `EVERY`/`E2MOM` section and `feedback_rotation_interval_equals_station`), so `superset_group_cohesion` still resolves `warm up : 2 sets` + `30 sec work, 10 rest` + 3 stations to **×3 from the station count**, not ×2. Precedence: explicit `×N` / `N rounds` → same-line `N sets of` → exercise-line heuristic → 5.

### ⭐⭐ An interval block inside a chain KEEPS its intervals (added 2026-08-31, fixture `interval_blocks_chain_keeps_intervals`)

The coach's `Endurance Day` (WOD column `2`, 2026-08-31, verbatim):

```
every 3:00 x5 sets      ← 5 × 3:00 = 15:00
300 run / 10 pull up/ring row / 12/10 cal
                        ← blank line
3:00 rest
                        ← blank line
every 3:00x5 sets       ← 5 × 3:00 = 15:00
20 wall ball / 10 db snatch
```

One 33-minute piece. The board showed **two separate `3:00 ×5` clocks and no clock at all on the written `3:00 rest`**. Two independent defects, and fixing only the first would have shipped a *different* wrong clock.

**Defect 1 — the chain never fired, because the spec was cut in half.** `lineSplitRe`'s concat repair (`"press4 clean"` → `"press"` | `"4 clean"`) also splits `every 3:00 x5 sets` into `every 3:00 x` | `5 sets`: the multiplier `x` is a letter and `5 sets` is digits-space-letters, exactly the shape the rule targets. `buildWorkoutTimeline` is the **one line-SCOPED consumer** of that spec, so its `every X:XX ×N` matcher never saw a `×N`, the timeline held **zero** work phases, and `chainFromTimeline` returned null. Every whole-cell TEXT scan is immune by construction — `mmssXmRe`'s `\s*` spans the break — which is precisely why the two per-block clocks looked fine and nothing flagged the miss. **The same family as `cardio_written_total_beats_xN`:** a written value lost because one path reads a line and its sibling reads the cell.

- Fix: `stitchSplitSpecs` rejoins a line ending in a **dangling multiplier that already carries a time token** with the next line when that line **leads with the number it lost**. Nothing is invented — the two halves are re-joined verbatim.
- ⭐ **Diagnosed counterfactually, not by reading:** the identical lines fed in UNSPLIT chained immediately. Run the un-split control before touching a matcher — the regex was never wrong.

**Defect 2 — the chain that then fired was still wrong.** The uniform builder flattens each `every 3:00 ×5` into **one 15′ slab**, so ten written interval starts disappear. A block whose text says *every 3:00* would announce **nothing on any third minute** — strictly worse than the two clocks it replaced, which at least beeped. A chain must not silently drop the beat of what it chains.

- A timeline WORK phase now carries `intervalSeconds` when the coach **wrote** an interval (`every X:XX ×N`, `EMOM N`, `E<d>MOM N`). AMRAP/TC phases have no internal beat and carry none, so `chained_amrap` is byte-for-byte unchanged.
- When **every** work phase carries one, the chain emits the explicit `phases` schedule `tabataPhaseAt` already walks (added 2026-08-11 for `12′ → 2′ → 14′`): **11 × 3:00, rest sixth, 33:00, rounds 1..10.**
- **All-or-nothing.** One work phase without a written interval and it falls back to the flat chain rather than have a beat guessed for it (no-invented-timer-values). Bails to flat above 40 phases too — a schedule nobody can follow on a TV is worse than two clocks.
- Label spells the sequence in written order, printing only the multiplier when a block repeats the previous spec: **`Every 3:00 ×5 · 3′ rest · ×5 (33′)`**.
- ⚠️ The cell now yields exactly **one** config: `!chained` still suppresses the per-block clocks (unchanged, long-standing — it is what `chained_amrap` locks). If the coach ever needs block 2 alone, that is a **separate** decision about the `!chained` gate, not a tweak here.

**⭐⭐ The runtime half — a golden cannot see it (roadmap §2c again).** The tick's phase-transition sound keyed on the phase **TYPE**, so two adjacent WORK phases produced **no cue at all**: with detection perfect, nine of the ten starts would have been silent. The test is now the phase **INDEX**. For the legacy uniform cycle the two are the same test — work and rest always alternate, so `phaseIndex` changes iff `phase` does — and every existing clock sounds byte-for-byte as before. A work→work boundary is an **interval** change, so it gets `intervalBeep()` (what an EMOM clock already sounds), not `tabataWork()`: the same workout must not change sound because it gained a rest.

Measured by driving the real `timerTick` across all 33:00 with `TimerAudio` stubbed — 10 boundary cues (4 × `intervalBeep`, `tabataRest`, `tabataWork`, 4 × `intervalBeep`), 9 `work` + 1 `rest`, rounds two…nine. Under the old type test the same walk fires **2**.

### ⭐⭐ The minute map — work assigned to minutes INSIDE a repeating window (added 2026-09-09, fixture `minute_map_window`)

Her WOD cell, verbatim from the sheet:

```
every 5 min x3 sets
3 min amrap:
12 wall ball
12 alt db snatch
min 4:max burpee over db
min 5: rest
```

The header declares a repeating **five-minute window ×3**; the body then assigns the minutes **inside** that window to different work — 1-3 an AMRAP of two movements, 4 a single movement, 5 rest. The board read the two halves independently and **neither described the workout**:

| what the TV offered | what it actually does |
|---|---|
| `AMRAP 3′` — index 0, i.e. the ⏱↻ **default** | ends at 3:00 of a 15:00 piece |
| `5′ ×3 (15′ total)` | right length, beeps **once every five minutes** |

So whichever clock she started was wrong, and the two transitions the class actually needs called — **3:00 and 4:00 of every window** — were silent in both. This is the `parallel_parsers_complementary_gaps` shape again, one level up: each detector was individually correct about its own line and the workout fell through the gap between them.

**The rule.** A cell that writes both (a) a window with a multiplier and (b) at least one `min N:` marker resolves to **one** `tabata` config carrying an explicit `phases` schedule — here 9 phases, `3′ work · 1′ work · 1′ rest` ×3 = **15:00** — on the same engine the compound clock runs. Every boundary then gets its cue, its five-second ticks and `⏭ הבא`.

**Why this is safe under no-invented-timer-values: every boundary is WRITTEN.** `min 4:` *states* that the fourth minute begins — that is a boundary at 3:00. `min 5:` is one at 4:00. The window closes the last. Nothing is derived from the number of exercise lines, which is the guess that put `Every 4:00 ×4` on a 35-minute For Time.

Guards, each with a fixture:
- **A separator after the number is required** (`:` `.` `-` `)`). Her column *2* on the same board heads a back-squat block with a bare `min 12`, meaning **twelve minutes** — not minute 12 of anything (`minute_map_needs_a_separator`).
- **The opening's own written length must AGREE with the first marker.** `4 min amrap:` above a `min 4:` is a contradiction; the minute map declines and the cell falls back to the old detectors rather than pick a side (`minute_map_contradiction_left_alone`). A written range (`min 1-3:`) is checked the same way against the next marker (`minute_map_written_range`).
- **The multiplier is read from the NEXT line when it is not on this one.** `parseAppsScriptData` really does split her line into `every 5 min x` | `3 sets` (the `(?<=letter)(?=\d+\s+letter)` rule), so the count genuinely lives one line down — but the next line must also *say* sets/rounds, so an exercise line (`12 wall ball`) can never supply it. Widening a `\s*` across the newline instead would be the `tc\n800` bug again.
- **The window line is excluded from the opening cross-check.** Written without `every` (`5 min x3 sets`), it leads with a duration that is the *window*, not the opening, and would fail its own check.
- Sanity: window 2-30 min, sets 1-15, total ≤ 90 min, ≥2 segments (one segment per window is just an EMOM).

⚠️ **The trailing rest is NOT popped** the way `chainFromTimeline` pops its own. There the last rest is an artefact of chaining; here it is a **written minute of a written 5:00 window**, and dropping it would contradict her `every 5 min x3` = 15:00.

**The round is the SET, not the work phase.** A minute map puts several work phases in one set, so `tabataPhaseAt`'s "how many work phases have started" would read `ROUND 5/6` while the class is in set 3. A phase may now declare its `round` and the schedule's own numbering wins; with none, the work-phase count is unchanged byte-for-byte, so every chained clock is untouched. The voice call also fires on a round **change** rather than on every work phase — without that, the clock said "round three" again at 13:00, mid-set.

### ⭐ A line that is nothing but a duration (added 2026-09-09, fixture `bare_block_duration_then_rest`)

Her column `2`, the same board as the minute map:

```
 min 12
BACK SQUAT: 1 and half
4 reps @ 75-80%
לשמור על איכות- לא להגיע לכשל
(גרג)

rest 2:00 min
```

Twelve minutes for the squat block, then two minutes rest — and the board put **no clock on any of it**.

**Why every existing rule missed it.** They all want the number next to *something*: an activity (`8 min leg and lat activation`), a format keyword (AMRAP/EMOM), a multiplier (`WARM UP x 6 min`), the word `work`, a `t.c`. A line that is **only** a duration matched none of them. And the unit-first order (`min 12`, not `12 min`) put it out of reach of the leading-duration rule even in principle.

**Why claiming it is safe, where Q6's `WARM UP 6 min` is not.** Q6 is unanswerable by pattern because the number there might be how long she *expects* the block to take — a note, not a clock. A line that is nothing but a duration has **no second meaning available to it**. Both word orders count; the order is hers.

**The rest beneath it belongs to it.** Noam, 2026-09-09: *"את ה-12 מעל הבק סקווט בחלק השני צריך לעשות כ-for time"* + *"ואז 2 דקות מנוחה"* — and, asked directly, he chose **one button with an automatic transition** over a literal count-up plus a second clock:

| written | clock | why |
|---|---|---|
| bare duration **+** one written rest | `TC 12′ · 2′ rest (14′)` — 12:00 → beep → 2:00 | one button, auto transition |
| bare duration **alone** | `TC 12′ · For Time` — count-up, stops at the cap | no sequence, nothing to trade |

⚠️ **The compound form counts the 12 DOWN, and that is the engine's constraint, not a decision about what a block duration means.** `fortime` is the only count-up type and a sequence cannot mix directions (roadmap §5 — a queue engine, not a patch). Noam took that trade knowingly. `bare_block_duration_alone` is the fixture that records what the compound form *should* be if a queue engine ever lands.

Guards:
- **Last resort by construction** — `results.length === 0`. If any other detector produced a clock for the cell, it owns the block and this would be a ghost beside it (`bare_block_duration_is_last_resort`).
- **It must LEAD the block** — the first content line, pure label lines skipped. A bare duration further down a list is a note about one movement; claiming it would put clocks all over her sheet (`bare_block_duration_must_lead`).
- The rest is read through **`buildWorkoutTimeline`**, not a second rest matcher, so `rest 2:00 min` / `2:00 rest` / `rest 3 min` are the one thing they are. Exactly one rest and no work phase of its own, or the rule declines.
- `isLabelOnly` / `hasTiming` were **hoisted** out of the leading-duration block rather than copied, so "what counts as a label" cannot drift between the two rules.

### Rotation blocks — `E2MOM` and `every X:XX` (rewritten 2026-07-13)
**ONE INTERVAL = ONE STATION.** The block cycles through the `1#/2#/3#` stations for the written number of sets. This is the rule the parser kept getting wrong, in both of its rotation paths, and each time it put a wrong clock on the gym TV:
- `e2momx / 3 sets (18 min total) / 1# 2# 3#` → **9** intervals of 2:00, not 3.
- `EVERY 2:30 / 1#..4# / 3 sets - 30 min total` → **12** intervals of 2:30, not 3. (The old `every` path read `N sets` straight off as the interval count and otherwise fell back to a hard-coded 5 — it displayed `Every 2:30 ×3`, a 7:30 clock, on a 30-minute WOD.)

Both paths now go through **one shared helper**, `rotationRounds(iv)` / `writtenTotalMin()` — the two ways the coach writes the same thing must not drift apart. Interval count, from written values only: written total (`(30 min total)`, `total: 30 min`) ÷ interval → `N sets` × stations → `N sets` → exercise-line count → **0 = no timer**. Labels carry the total: `Every 2:30 ×12 (30′)`.

**The rule does NOT extend to an explicit `×N` — and that asymmetry is deliberate (settled with the coach, 2026-07-14).** How she writes it *is* the distinction:

| Written | Means | Example |
|---|---|---|
| `×N` **in the header itself** | N intervals, **literally**. Not multiplied by the stations — each interval covers the whole rotation. | `EVEY 2:00 X3` + `1#`/`2#` → `Every 2:00 ×3` = **6 min** |
| `× N sets` **in the header** (the word SETS after the ×N) — **since 22.11.2026, the coach** | N sets **at each** station → × the stations. | `every 2:30 x 4 sets (10 min each)` + `1#`..`3#` → `2:30 ×12` = **30 min** |
| `N sets` **on its own line** | N sets **of** the rotation → × the stations. | `EVERY 2:30` + `1#`..`4#` + `3 sets` → `×12` = **30 min** |

A written total (`(30 min total)`) still overrides both.

**Bare `e` — "every", abbreviated (widened 2026-08-13, fixture `emom_bare_e_shorthand`).** She wrote `e 1:30 x 7` above a snatch complex and the block got **no clock**: the shorthand regex demanded the literal `mom` (`e 1:30 mom x 8`), and `mmssXmRe` could not take it either because that path requires a trailing `sets`/`rounds` to keep `5:00 x 3 burpees` out. One absent token, the whole 10:30 lost — the same silent-total-loss shape as the `EVEY` typo, and again the display layer had painted the `1:30` with its red time badge, so the board *looked* like it understood. The `mom` is now optional: `e M:SS [mom] ×N` → `EMOM M:SS ×N`.

> ⚠️ **The bare `e` deliberately does NOT join `EVERY_WORD`, even though it is the same word** — the one place the "single shared alias const" rule is knowingly not applied, so don't "fix" it. `EVERY_WORD` has a consumer *outside* detection: the layout layer's `isFormatHeader` (~5900) splices it into `\b(amrap|emom|…|EVERY_WORD|…)\b`, where an `e` alternative matches any stray letter (`e.g.`, a lone `e`) and would turn it into a block boundary — tearing a superset across columns. A bare `e` is only her *every* when a clock time **and** a round count follow it; that anchor is part of the token, which is exactly what the position-free `EVERY_WORD` cannot express. Horizontal-whitespace classes only, since `text` is `lines.join('\n')` and a `\s*` would let a line ending in `e` bind to a time on the next line.

**AMRAP `×N` (added 2026-07-16).** A trailing multiplier on an AMRAP header is a back-to-back rotation of AMRAP intervals — same literal-`×N` rule as above (N intervals, one per station, **not** × stations). Modeled as an EMOM-style timer (interval = the AMRAP length) so each station change beeps. Before this, the AMRAP regex captured only `AMRAP 10` and **silently dropped the `×3`**, putting a 10′ clock on a 30′ WOD.

| Written | Means | Timer |
|---|---|---|
| `every 10 amrap ×3` (or `amrapx3`) + `1#`/`2#`/`3#` | 3 × 10′ AMRAPs, one per station | `AMRAP ×3 · 10′ (30′)`, EMOM 10′ interval |
| `AMRAP 12` (no multiplier) | single AMRAP, unchanged | `AMRAP 12′` |

I unified the two paths first — making `×N` multiply by the stations as well — and it was **wrong**: it turned her 6-minute block into a 12-minute clock. The asymmetry looks like a bug and reads like a bug. It isn't. **Don't "fix" it again without asking her.**

**`EVERY` is matched through one shared fragment, `EVERY_WORD` = `ev(?:er|re|e|r)y`** — `EVERY · EVEY · EVRY · EVREY`. The coach typed **`EVEY`** (dropped `r`) and `\bevery\b` matched nothing, so the block produced **no timer at all** on the gym TV. Same failure shape as the dangling-`x` `e2momx` bug: a one-character slip silently costs the whole clock.

The middle group is **mandatory**, not `?`. Each spelling keeps exactly one of `er`/`re`/`e`/`r` between the `ev` and the `y`. Making it optional (`ev(?:er|re|r)?y`) matches `EVY`, which nobody types, while still missing `EVEY`, which is what the coach actually typed — the fix looks right, passes review, and changes nothing. The `evey_typo_explicit_rounds` golden is what caught it: the timer list came back `[]` on the first attempt. **Assert on the resolved timer, never on "the test went green".**

**Station markers come in BOTH orders — `1#` AND `#1` (added 2026-07-19).** The coach writes a rotation station either number-first (`1#`, `2#`, merged `2+3#`) or **hash-first** (`#1`, `#2`). Every station regex historically matched only the number-first order, so a `#1`/`#2` sheet got **no orange station badge**, wasn't a clean column-break point, and counted **0 stations** for rotation math. All five sites now accept both orders — keep them in sync (the 3-parallel-places rule applies here too):
- `stationCount()` — `/^\s*(?:#\s*(\d+)|(\d+(?:\s*[+\-,&]\s*\d+)*)\s*#)/`
- the orange highlight (`parseLine`, ~4650) — `/^(#\s*\d+|\d+(?:\s*[+\-,&]\s*\d+)*#)/`
- the clean-break `isStation` (~4785) — `/^\s*(?:#\s*\d+|\d+(?:\s*[+\-,&]\s*\d+)*\s*#)/`
- the two line-split regexes (~4366, ~6258) — `(?=[1-9]#|#[1-9])`

Guarded by the `hashfirst_stations_rounds` fixture + `#1`/`#2`/`1#`/`2+3#` BADGE_CHECKS (a station badge is a `rep-number` span containing `#` — that `#` is what distinguishes it from a plain leading rep count like `12 reps`).

**An explicit `(N Rounds)` is a written total that overrides the derived count (added 2026-07-19).** The coach's `Every 1:30 x 3 sets (6 Rounds)` over `#1`/`#2` put a `1:30 ×3` (4:30) clock on the TV — the header `×N` is the literal count, and `mmssXmRe` read the `3` straight off. But she *also* spelled out `(6 Rounds)` = 3 sets × 2 stations. A **parenthetical `(N Rounds)` or `N rounds total`** is now a written value (like `(N min total)`) that wins over both the header `×N` and the sets×stations math → `1:30 ×6` (9′). `writtenTotalRounds()` sits beside `writtenTotalMin()` and feeds `rotationRounds()` + the two literal paths (`mmssXmRe`, `everyExpRe`). **This does NOT touch the ×N/stations asymmetry** the `evey_typo_explicit_rounds` fixture locks — it's a new, more-explicit tier above it. Deliberately **parenthetical/`…total` only**: a bare `6 rounds` line stays "N sets OF the rotation" (× stations), so the two concepts don't collide. Guarded by `hashfirst_stations_rounds`.

⚠️ **…and `writtenTotalMin()` was NOT wired here, for another thirteen months (fixed 2026-08-20, fixture `xsets_written_total_beats_xN`, sw v141).** Read the sentence above closely: `writtenTotalRounds()` fed `mmssXmRe`, so `(6 Rounds)` won there — but the *minutes* helper sitting one line beside it did not, so `every 2:30 x 4 sets (30 min total)` resolved to `2:30 ×4`, **a ten-minute clock on a thirty-minute block**. The two tiers were one line apart in the same expression and only one of them was complete.

The reason it hid is **matcher order, not the regex**. `mmssXmRe` runs *before* both `every` matchers and calls `consume()` on the span, so the moment the coach writes the `x`, `everyExpRe` — which has honoured a written total since the day it was written — never sees the line at all. `mmssXmRe` is therefore a **fourth** consumer of the written-total rule, and the "uniform across all three paths" claim above (rotation / single-line interval / on-off fallback) never counted it. Priority here now mirrors `everyExpRe` exactly: **written total ÷ interval → `(N Rounds)` → header `×N`**, with the path's existing `2 ≤ rounds ≤ 20` window unchanged.

> **A shared helper prevents drift only in the paths that call it.** Hoisting a rule into one function (2026-08-04) is half the job; the other half is checking that every path reaching the same decision consults it. Three separate incidents — the single-line interval, the on/off fallback, and now `mmssXmRe` — are the same omission, and each was found only when a coach's real cell hit it.

🔴 **And `mmssXmRe` was not the last one.** Acting on the grep-don't-remember rule immediately after writing it turned up **three more emit sites that never consult `writtenTotalMin()`**, all confirmed by measurement (same cell with and without a written total → byte-identical output):

| Path | Written | Clock | Should be |
|---|---|---|---|
| `amrapRe` (`AMRAP N ×M`, ~3154) | `AMRAP 10 x3 (20 min total)` | `AMRAP ×3 · 10′` = **30′** | 20′ |
| `emomShortRe` (`e M:SS ×N`, ~3269) | `e 1:30 x 7 (15 min total)` | `EMOM 1:30 ×7` = **10.5′** | 15′ |
| `minXmRe` (`N min x M`, ~3284) | `4 Min x2 (12 min total)` | `4′ ×2` = **8′** | 12′ |

`minXmRe` is the sharpest of the three: **its own comment gives `"4 Min x2 (8 total)"` as the worked example** — a written total the code has never read. It went unnoticed because in that example the arithmetic coincides (4 × 2 = 8), so the wrong path and the right one print the same number. `emomShortRe` is newer than the rule itself (shipped 2026-08-13, sw v140) and was written without it.

These are **documented, not fixed** — Noam's call on 2026-08-20 was the one confirmed defect only, and each of these changes a live clock and needs its own fixture + counterfactual. Tracked in TIMER_ROADMAP §5.

**✅ ANSWERED 22.11.2026 by the coach (page q5): `x N sets` over stations is N sets at EACH station.** `every 2:30 x 4 sets (10 min each)` over three stations is `2:30 ×12` (30′); `(10 min each)` is the per-station length (`stationSeconds` on the config explains it to the fact channel). It agrees with her two earlier written totals (`x 3 sets (6 Rounds)` over two stations, `x 4 sets (30 min total)` over four). One helper, `setsAtEachStation`, in the three spellings that carry a ×N (`mmssXmRe`, `minXmRe`, `eXmomRe`); a bare `X3` and `x N rounds` stay literal. Fixtures `coach_q5_sets_at_each_station_2026_11_22`, `station_amrap_nested_in_rotation` (×4 → ×12). The paragraph below is the record of the question:

~~**This deliberately does not decide what `x N sets` MEANS with no total written.**~~ That still resolves to the literal `×N`, byte-for-byte — the live cell `every 2:30 x 4 sets (10 min each)` over three stations still yields `2:30 ×4` (10′), even though her own note in the cell reads *"נשארים בכל תחנה ארבע סטים ואז עוברים"*. Whether that should be 30′ is a **semantics question for the coach** (TIMER_ROADMAP §1 / §2e), not a code-consistency one — the `evey_typo_explicit_rounds` asymmetry stands until she answers. Note also that **`(10 min each)` has no pattern anywhere in the parser** — "each" is unparseable — so the board currently cannot express "N minutes per station" at all.

Fixtures: `e2mom_rotation`, `every_rotation_stations`, `evey_typo_explicit_rounds`, `hashfirst_stations_rounds`, `xsets_written_total_beats_xN`.

- The coach writes a **dangling `x`** (`e2momx`). That trailing letter kills the `\b` in `\bE\d*MOM\b`, so before this fix the line matched *nothing*: no timer, no time-badge, not a format header. All four sites now accept an optional `[x×]` tail (`E\d*MOM[x×]?`) — `extractTimerConfigs`, `parseLine.isInstruction`, the two time-badge replacements, and `isFormatHeader` (see the 3-parallel-places rule).
- The 3-parallel-places rule keeps getting **half-applied**. `tbata` was in `isInstruction` and the time-badge list but **not** in `isFormatHeader`, so a `TBATA` line got a timer and a badge yet could still be torn from its own exercises across a column break. Fixed 2026-07-14 alongside `EVERY_WORD`, which is now threaded through every site from one source fragment rather than copied. **When adding a keyword alias, grep the bare keyword repo-wide and fix every hit — a partially-recognised format is worse than an unrecognised one, because it looks like it worked.**
- ⭐ **`E2MOM N` with a bare whole N is ROUNDS (the coach, 22.11.2026, page q6): `E2MOM 6` = 6 × 2′ = 12′.** Her words: *"זה 12 דקות — לרוב אכתוב x"*. A unit (`E2MOM 12 min`, `12′`) or a fraction keeps it total minutes. One function, `eXmomTotalSeconds`, for the three readers (timeline, `eXmomRe`, the fact channel). `E2MOM 6:` (trailing colon, her page spelling) used to lose the 6 and count the exercise lines — ×2. Fixture `coach_q6_e2mom_bare_number_is_rounds_2026_11_22`.
- The **total is never guessed** (no-invented-timer-values). Resolution order, all from written values: explicit `×N` → same-line total minutes (`E2MOM 18 min`; a bare `E2MOM 18` is 18 rounds since 22.11) → an explicit total anywhere in the block (`(18 min total)` / `(6 Rounds)`) → `N sets` × the number of `1#/2#/3#` stations. Nothing written → **no timer** (the old code fell back to a 10-min default).
- Every optional tail in `eXmomRe` owns its own leading `[^\S\r\n]*`. A shared one right after `MOM` swallows the space and then silently skips the total-minutes group — an optional group never forces a backtrack. That bug ate `E2MOM 18`; `e2mom_rotation` + the existing goldens guard it.
- Horizontal-whitespace classes keep every part on the header's own line, so `E2MOM\n3 sets` can't read the `3` as minutes.

### On-board timer setup + control — TV remote (added 2026-06-15)
The board itself can configure/start/stop the timer via the TV remote (previously only `coach.html` could). All client-side, **local start only** (no backend POST).
- **Setup overlay** `#timerSetupOverlay` — the **always-available manual timer**, and the escape hatch for any block the parser doesn't recognise (it seeds AMRAP 12:00 when nothing is detected). Three ways in: **`⏱＋ טיימר`** (`#tvTimerSetupBtn`, orange, in the TV nav bar) · **`⏱＋ הגדר טיימר ידנית`** (top of the Settings modal) · key `g` / `↑` in timer mode. Until 2026-07-13 the nav button was a bare **⚙** — the same glyph as the main settings gear — so the coach never found it and reported that a timer *couldn't* be set. It always could. **Never label an action button with the same glyph as a different, better-known control.** `TimerSetup` object (items-based focus model). Edits all 5 types (amrap/fortime/emom/tabata/mix); MIX builds arbitrary work/rest sequences via add/remove "מקטע" rows. Remote-operable with arrows+OK; digits type MM:SS (shift-in); a focusable `▶ התחל` row starts and a `✖ יציאה` row exits. **Every row is also pointer-clickable** (`clickItem`) so the form works the same with a D-pad remote or a pointer — not keyboard-only.
- **Switching timer type** (`TimerSetup.type`): with the remote, focus the top **"סוג"** row and press **Left/Right** (`nudge()` cycles `TSU_TYPES = amrap → fortime → emom → tabata → mix`, reseeding that type's defaults). For pointer/touch — where there's no Left/Right — the סוג row shows explicit **`‹` `›` arrow buttons** (`.tsu-step-type`, amber, larger glyph) that call `cycleType(±1)` (which just focuses row 0 and reuses `nudge`). Clicking the סוג row itself only focuses it (does **not** cycle) — the arrows are the switch. Added 2026-07-09 because clicking the type row on the TV did nothing visible. Exit: `✖ יציאה` row / `Esc` / remote Back (`Backspace` erases a digit mid-entry else exits, `BrowserBack`/`GoBack`). Every key is captured while open (guard at the top of the keydown listener: `if (TimerSetup.open) {...return;}`).
- **Key diagnostic (hidden, debug the remote)**: `KeyDiag` silently logs every keydown (key/code/keyCode) to a rolling buffer + `localStorage['wodboard-keylog']`, even with nothing open (capture-phase, never intercepts). Hidden viewer (bottom-left) toggled by `Ctrl+Shift+K` or the "🔑 אבחון מקשים" Settings checkbox (`settings.keyDiag`). `KeyDiag.dump()` returns readable text. Use it to map which codes a specific TV remote emits before assigning keys.
- **Seed priority** (`openFromDetected`): (1) the **live floating-bar clock** if one is docked (so edits are a quick correction of the deployed clock), (2) the part's auto-detected timer (`getSelectedPartTimer`), (3) amrap defaults.
- **Start docks, doesn't take over the screen**: `TimerSetup.start()` shows the floating bar over the board (does NOT force full timer mode). The existing coach-driven `processTimerCommand('start')` path is unchanged (still goes full-screen).
- **Stop = one red `⏹ עצור` button** on the floating bar (`#ftbStopBtn`); while a timer runs, `OK/Enter` / `g` / `Backspace` all stop too (`stopActiveTimer()`). No pause menu (Space still pauses as a low-key shortcut).
- **Segment-transition cues are simple sine beeps** (`tabataWork` = `beep(900,0.15,×2)`, `tabataRest` = `beep(500,0.3,×1)`). These were briefly a loud ascending/descending **sawtooth fanfare**, but the coach disliked the rising "whoosh" — reverted 2026-07-09 to the original non-rising beeps (Noam: "bring back the previous sound"). The Harry `say('work')`/`say('rest')` voice still plays alongside. The 3-2-1 countdown ticks were left unchanged.
- **`intervalBeep` (round/interval change) = `beep(1046, 0.5, ×2, gap .05, 'square', vol 0.9)`** — two firm SQUARE-wave hits (2026-07-25, coach: "sharper + stronger"; was one soft 880Hz sine, was two weak blips before that). Square = rich harmonics that cut through gym music; still deliberately NON-RISING. `beep()` takes an optional `vol` (sustain, default **0.28**); peak = 1.4×sustain, clamped to 0.92. **To make a cue carry further, raise `vol`/`duration` — never the pitch across the tone.**
- **Spoken announcements — "the clock should talk more" (2026-07-27).** `EMOM/intervals` was the poorest set (only the interval beep + `last_round`). Now it **voices the round every interval** (`round_two`…`round_fifteen`, delayed ~1.2s after the beep) + `last_round` on the final + `halfway` (halfway was amrap/fortime-only before). See `feedback_timer_audio.md` for the full per-type policy. **Round-call voice files now cover 2–15** (25 MP3s in `sounds/voice/`, up from 18/round≤8) — regenerate/extend via `generate_timer_voices.js` (idempotent: skips existing unless `--force`; needs `node --use-system-ca`), then add the key to the preload list (~2261) AND both `roundKeys` arrays.

### ⭐ Hebrew part headers, whole-set intervals, and ONE clock through the parts (added 2026-10-01, Adiel; fixtures `adiel_parts_*`, `sets_seconds_*`, `seamless_amrap_parts_no_rest`)

Adiel's strength block of the day: `חלק 1: 5 סטים, 30 שניות` · `חלק 2: 5 סטים, 45 שניות` · `חלק 3: EMOM 5` — **one 11:15 clock, back to back**. His two answers are the rules:

- **"5 סטים, 30 שניות" = a 30″ interval ×5.** Each set's 30″ covers the work AND the change-over; there is no separate rest.
- **One clock straight through the parts, no rest between them unless one is written.**

What had to change, and the rule behind each piece:

1. **`חלק N` is a part header.** `PART_HEADER_RE` was English-only, so the cell was scanned whole and only `EMOM 5′` came out. Now one fragment, `PART_LABEL`, covers `part N`, `חלק N` and the ordinals `חלק ראשון/שני/שלישי/רביעי/חמישי`. It feeds `PART_HEADER_RE`, `PART_HEADER_PREFIX_RE` and `partNumberOf()`, and those three cover every consumer: the **line parser** (`parseLine`, the part divider), the **layout** (`isNoteLine`, `orderNotesLast`, the warm-up reset, the column break) and the **timer splitter** (`extractTimerConfigs`). ⚠️ The splitter used to read the part number with its own `/part\s*(\d+)/` literal. That was a fourth copy, and it would have tagged a Hebrew part `P1, P2, …` by position. It now calls `partNumberOf`. Hebrew letters are not `\w`, so a `\b` never fires after one. Every Hebrew token ends with `HE_END` instead, so `חלק שנייה` is not part 2. Column-header parts (`multipart_parts`, `cellHeader.match(/^part\s*(\d+)/)`) are still English-only. That is a different path, and nobody has asked for Hebrew there yet.
2. **`detectSetsInterval`, the whole-set interval.** It reads three anchored shapes, and each line must hold nothing else: `5 סטים, 30 שניות` / `5 sets of 30 sec`, `5x30 שניות` / `5 x 30 sec`, and `5 סטים` over `30 שניות` on two lines. It emits `emom` at interval × N, labelled `30″ ×5 (2:30)`. Units are `sec`/`min`, `שניות`/`שנייה`/`שנ׳`, `דקות`/`דקה`/`דק׳`, or M:SS. It is the **last** fallback, after station blocks and `detectActivityInterval`. ⛔ When a REST line sits directly beneath the spec (`5 sets / 30 sec / 1 min rest`), the cell is a work/rest interval, not this shape, so it is skipped. `sets_seconds_rest_beneath_not_ours` locks that (it stays clockless, with `ignoreFacts`).
3. **`lineSplitRe` no longer cuts a line that OPENS with `Nx`.** The concat repair split `5x30 שניות` into `5x` | `30 שניות`, which printed the spec on two lines. The guard is anchored to the start of the line, so `every 3:00x5 sets` keeps its split byte-for-byte (`stitchSplitSpecs` still owns that case).
4. **`seamlessFromParts`, the rest-free chain.** Both existing whole-cell builders (`compoundFromParts`, `chainFromTimeline`) need a written rest, so a rest-free cell never chained. This runs **only when both return null**. It lays the parts' OWN detected clocks end to end, and interval parts expand into their intervals, so every 30″ gets its beep. Label is time-first: `11:15 · 30″ ×5 → 45″ ×5 → EMOM 5′`. It comes first in the ⏱↻ cycle, with P1/P2/P3 behind it. ⛔ It refuses, so only the per-part clocks stand, when:
   - any numbered part lacks **exactly one fixed-length clock**. That covers an unwritten length, two clocks, and For Time (which ends when the athletes finish, so there is no fixed hand-off).
   - the part's rounds are invented.
   - any part carries a sequence marker (`ואז` / `and then`). The upstream staged-part rule still applies as before.
   - it would exceed 40 phases or 90′.
   - ⛔ **any part is an AMRAP** (Noam, 2026-10-01). Two separate AMRAPs back to back with no rest written stay **two clocks** (`amrap_parts_no_rest_two_clocks`). Do not confuse this with two parts **under one AMRAP** (`AMRAP 20:` above `חלק 1` / `חלק 2`). That is one AMRAP with no rest inside it, and the preamble's single `AMRAP 20′` is the clock (`one_amrap_over_parts_one_clock`).

   A rest written inside a part becomes a rest phase **after** that part, with several rests summed (the `partBudget` convention): `adiel_parts_written_rest_in_chain` gives 12:15. With no rest written, the hand-off is instant.
5. **Hebrew REST — `heRestSeconds`, one Hebrew reader shared by the sites below** (same day, Noam). ⚠️ The first version of this note said "ONE reader for every rest consumer". The same-day audit disproved that: about 10 English-only rest matchers remain (single-line interval, on/off, station blocks, `isExerciseLine` and more). A single `readRest` is step 4 of the audit plan. Every rest matcher was English-only, so `2 דקות מנוחה` reached no clock, and on the board it rendered as an exercise with an amber **rep** badge on the 2. The line must be nothing but a rest, in either order: `2 דקות מנוחה` · `מנוחה 2 דקות` · `מנוחה של דקה` · `1:30 מנוחה` · `מנוחה: 90 שניות` · `דקתיים מנוחה` · `דקה וחצי מנוחה`, optionally behind `ואז` / `אחר כך` / `לאחר מכן`. The words are exact numbers, not guesses (דקה = 1′, דקתיים = 2′, חצי דקה = 30″). A bare `מנוחה` with no length returns 0 and never becomes a default rest. Consumers:
   - `buildWorkoutTimeline`, which feeds chains, part budgets and the continuous parts clock
   - `detectActivityInterval`, which also learned the `סטים`/`סבבים` multiplier
   - the leading-duration rule's work-half-of-an-interval guard. This was a **second** English-only rest check, found only because `hebrew_rest_activity_interval` emitted a ghost `3′ run`.
   - `isNoteLine` (a Hebrew-dominant rest is not a note)
   - `parseLine`, where the line is an instruction with its duration badged, exactly like `2 min rest`
   - the staged-part predicate. `isStageLine` means: a marker that introduces nothing but a written rest is not staging.

   Fixtures: `hebrew_rest_in_parts_chain` (14:15), `hebrew_rest_chained_amrap`, `hebrew_rest_activity_interval`, plus 5 `TIME_BADGE_CHECKS`.
6. **The fact channel reads Hebrew durations.** It has its own rule, because `FACT_UNIT`'s `\b` can never close on a Hebrew letter. So `30 שניות` that reaches no clock now fails the unexplained-facts assertion, the same as `30 sec`.

✅ **AMRAP parts: decided (Noam, 2026-10-01).** The first version of rule 4 also chained AMRAP parts (`18′ · AMRAP 10′ → AMRAP 8′`). Noam: two separate AMRAPs with no rest written between them stay two clocks. Rule 4 now chains interval parts only (TIMER_ROADMAP Q7, answered).

7. **Hebrew WORK/REST specs** (same day). These are read by `detectActivityInterval`, which already owns multi-line work/rest/×N, and **never** by the English on/off block. That block's last-resort round count is the invented `|| 5`, and a Hebrew spec must not inherit that guess. Shapes:
   - `8 סבבים: 30 שניות עבודה, 10 שניות מנוחה` (count first, one line)
   - `דקה עבודה דקה מנוחה x5` (trailing multiplier)
   - `30 שניות עבודה` / `10 שניות מנוחה` / `x8` (separate lines)
   - `עבודה 40 שניות` / `מנוחה 20 שניות` / `6 סבבים` (word first)

   ⚠️ **Regression caught the same day (audit T16):** a one-line spec ALONE in its cell (`דקה עבודה דקה מנוחה x5`) got no clock. `detectActivityInterval` opened with `lines.length < 2 → null`, and every fixture above passed only because it carried an extra exercise line. Fix: one line is enough when it is a complete Hebrew spec (`heWorkRest`); the English multi-line shape is unchanged. Locked by `hebrew_work_rest_alone_in_cell`. **Rule (test/README.md): a new shape is also tested ALONE in its cell.**

   Readers: `heWorkRest` and `heWorkOnlySeconds`. Duration tokens are shared with the rest reader. ⛔ **No count written → no clock** (`hebrew_work_rest_no_count_no_clock`). On the board these lines are instructions with their durations badged. They are not exercises, and not notes, even though they are mostly Hebrew (`isHeIntervalSpec`).

**Not recognised (yet):** ~~`חלק א׳/ב׳` (Hebrew letter numerals)~~ (recognised since 2026-11-22), `החלק הראשון`, a Hebrew work/rest spec with a written TOTAL instead of a count (`30 שניות עבודה 10 שניות מנוחה, 4 דקות`), `30 שניות x 5` (duration first), and the Hebrew units anywhere outside the sets-interval shape and the fact channel (e.g. `AMRAP 10 דקות` works only because AMRAP reads its own number). Outside a rest line, the time **badge** does not paint Hebrew durations either.

### ⭐ ONE reader for a format keyword's length (2026-10-01, audit plan step 2a; fixtures `format_length_one_reader`, `decimal_durations_read_whole`)

The number an AMRAP or EMOM carries was read by **three** regexes: the timeline (`buildWorkoutTimeline`), `detectTimers` (`amrapRe` / `emomRe`) and the fact channel. All three had the same blind spots. So these wrong clocks were **silent**: the property test could not contradict a misread it repeated (TIMER_ROADMAP §4 cause #8).

| Written | Clock before |
|---|---|
| `EMOM 1:30 x7` | 1′ |
| `AMRAP 150 sec` | 150′ |
| `12:30 AMRAP` | 30′ |
| `AMRAP 12:30` | 12′ |
| `#1 amrap 2` | 1′ (the **station number**) |
| `12' AMRAP` over `10 burpees` | 10′ (a `\s` crossed the line break) |

All three readers now build from one set of fragments: `LEN_HSP`, `LEN_UNIT`, `LEN_NUM`, `LEN_BEFORE_GUARD`, `lenSeconds`, `amrapLenRe` / `amrapLenSeconds`, and `emomLenRe` / `emomLen`. The rules:

- **One line only.** Horizontal whitespace, never `\s`.
- **M:SS is minutes:seconds.** A unit decides min vs sec: English, Hebrew, or prime `′` / `'`. No unit keeps the old meaning: minutes.
- **A number after `#`, `:`, `.`, `,` or a digit is never a length.**
- **A comma decimal (`2,5`) counts only before a unit.** `AMRAP 2,5` alone is not read.
- **A separator is required after the keyword** (space, `:` or `-`). Glued `AMRAP12` stays unread, as before.
- **EMOM is an acronym: Every Minute On the Minute.** The 1′ interval is written by the word itself, so a written count is a complete clock: `10 rounds EMOM` / `EMOM x10` / `12 סבבים EMOM` → 10′ / 10′ / 12′ (Noam 1.10, `emom_acronym_is_the_interval`). ⚠️ The first version of this reader left `10 rounds EMOM` clockless as "no length written". That was wrong: **expand the acronym before deciding nothing is written.**
- **The acronym rule applies ONLY where the acronym names a time.** EMOM / E2MOM / EMOTM / OTM do: "every minute", "every 2 minutes", "on the minute". **AMRAP does not:** As Many Rounds/Reps As Possible names a goal, not a length, so a bare `AMRAP` or `10 rounds AMRAP` stays clockless. Its length must be written (`AMRAP 12`). The same goes for RFT (Rounds For Time) and For Time, which are bounded by the athletes or by a written cap. `EMOTM` / `OTM` are not read yet (step 2b, recorded in the equivalence classes).
- **`EMOM M:SS ×N` is an interval × N.** `EMOM M:SS` with no count has no written total, so it gets **no clock** (decision 7). It is not read as 1′ either.
- **Number-first EMOM needs a unit.** `10 min EMOM` is read; a bare `10 EMOM` is not.

The same day, four readers that dropped the fraction were fixed (audit F5). Each now reads the whole number:

| Site | Example |
|---|---|
| single-line work/rest | `2.5 min work` |
| `minXmRe` | `every 1.5 min x7` |
| `eXmomRe` total | `E2MOM 7.5 min` |
| `writtenTotalMin` | `(7.5 min total)` read **5** |

Whole-minute labels stay byte-identical: the label goes through `fmtDur`, and every golden confirmed it. **Not in this step:** the label of a fractional total still rounds (`(7.5 min total)` → `×8 (8′)`). One label format is step 7.

**Results:**
- `test/equivalence.mjs`: timer divergences 102 → 84; silent ones 38 → 26.
- `10 rounds EMOM` over `5 pull ups` used to read **EMOM 5′**. It is now clockless: nothing is written to run.

**Step 2b, done 2026-10-01 (fixtures `every_with_units_and_hebrew_kol`, `block_length_minute_spellings`).** These are missing clocks: a written value that reached no clock at all. Each shape is read narrowly, and each has a negative control in the same fixture.

- **`every` with a unit, and Hebrew `כל`.** The every matchers read the interval only as M:SS. These are now read:
  - `every 90 sec x7` / `every 60 sec x10` / `every minute x 10` / `every minute for 10`
  - `כל 1:30 x7` / `כל דקה x10` / `כל דקה וחצי x7` / `כל דקה במשך 10 דקות`

  A count (`×N` / `N rounds`) or a total (`for N` / `במשך N דקות`) **must** be written. `every 90 sec` and `כל 2 דקות` alone get no clock (decision 7). `every M:SS` stays with the original matchers, so their labels are byte-identical. The new matcher runs inside the same consumed ranges, so no line is claimed twice.
- **The EMOM acronym's other spellings:** `EMOTM`, `OTM`, `every minute on the minute`. They share `EMOM_WORD` in the shared reader, and the display badges them too.
- **A leading block length in minute spellings:** `10' row`, `10:00 row`, `10 דקות חתירה`, `2,5 min row`, `6 דקות חימום`. The unit (or the M:SS colon) is **required**. A bare `12 min` with no activity, or `10 burpees`, never leads. **Minutes only:** a seconds lead (`30 sec plank`, `150 sec row`) is usually a hold inside a block, so it stays clockless. The trailing form without an x (`row 10 min`) stays clockless too (Q6).
- **The fact channel reads a comma decimal whole.** It used to record `2,5 min` as `5 min`: an audit misread the detector did not share.

Not in this step:
- **Cap spellings** (`14' tc`, `14 דקות tc`, `T.C. 14`). The cap reader is shared with `partCapHints`, so it needs a separate review.
- **`every 1:00 for 10 min`.** An M:SS interval followed by a written total: the M:SS matchers would have to learn "for N", and they have their own established labels.
- **`AMRAP של 12 דקות` / `AMRAP (12 min)`.

### Per-part timer detection (added 2026-05-21)
`extractTimerConfigs` is a **part-aware wrapper** around the core `detectTimers`. When a cell holds a multi-part workout (≥2 `part 1:` / `part 2:` / `part 3:` lines), each part is scanned independently and yields **its own timer button** — a series of timers.

`detectActivityInterval` recognizes the coach's interval style: a work line written as `<duration> <activity>` (`3 min run`, `45 sec sprint`) instead of the literal word "work", paired with a `<duration> rest` line and a separate `×N` / `N sets` multiplier. A time unit is **required** on the work line so a bare rep line (`20 ring row`) is never read as a duration.

`part N` recognition is one shared literal — `PART_HEADER_RE` — reused by the line parser, the warm-up reset, the column-break logic, and the timer splitter (keep them in sync — see the 3-place-pattern note above).

**Timer detection surfaces only explicitly-written values.** Work, rest, and round counts must all be parsed from the coach's text; a block missing a value (e.g. no `×N`) yields **no timer**, never a guessed default. Do not invent times or offer timing variants.

**The part header line carries the part's own timing — feed it to the detectors (fixed 2026-08-08, fixture `inline_part_header_timing`).** The coach writes each part's clock **inline on the `part N:` line itself**: `part 1: t.c 14` / `part 2: amrap 14`. The splitter built each segment as `lines.slice(start + 1, end)` — **the header line was excluded from its own segment** — so both written 14s were discarded before `detectTimers` ever ran. The gym TV showed a bare `For Time` + `P1 · 12 RFT`, and **part 2 had no clock at all** on a 14-minute AMRAP. `capSecondsFromLine('part 1: t.c 14')` returns 840 perfectly well; nothing ever asked it.

This is the no-invented-timer-values rule **in its mirror form**: as bad as inventing a value the coach didn't write is dropping one she did. The two halves are the same rule — *the clock is exactly what she wrote.*

- Fix: the remainder after the `part N:` prefix (`PART_HEADER_PREFIX_RE`) is **prepended to its own segment's lines**. The literal `part N` words are **stripped, not passed through**, so no regex can read the part NUMBER as minutes or rounds — `part 2: amrap 14` resolves to `AMRAP 14′`, never `AMRAP 2′`. `forbidTimers` locks that out.
- ⚠️ **The in-cell part-split path had NO fixture at all** — which is why this survived every prior timer session. `multipart_parts` uses part-named **columns** (a different path); `evey_typo_explicit_rounds` has a single `PART1:` line and takes the `partIdx.length < 2` whole-cell branch. A path with zero coverage looks exactly like a path that works.
- ✅ **Preamble suppression (added same day, on Noam's call; trigger widened 2026-08-10).** A preamble format line above the parts (`for time:` on line 1) is the umbrella header for those parts, not a block of its own. Its capless `For Time` is dropped when the preamble carries **no written value of its own** AND either the compound clock exists **or ≥2 numbered parts produced their own clocks**. (It was compound-clock-only until the staged-part suppression made a chainless multi-part cell reachable — see the ⛔ note in the compound-clock section.) A preamble with a real cap/total stays a legitimate separate clock, so a wrongly-dropped clock is still impossible.

**The COMPOUND clock — one start for the whole session (added 2026-08-08, same fixture).** The parts of one cell are usually one continuous workout: `t.c 14` → `2:00 rest` → `amrap 14` is a 30-minute session the coach had to start as three separate clocks. `detectTimers` can never see it — the part splitter hands it one part at a time, so **no segment ever holds two work phases plus the rest**, and the `tlWork.length >= 2 && tlRest.length >= 1` gate can never pass.

Fix: `extractTimerConfigs` runs the SAME chain check over the **whole cell** and offers the result **first**, with the per-part clocks kept behind it in the ⏱↻ cycle so a single part can still be run alone.

- **Vehicle: the existing chained-`tabata` engine, NOT `mix`.** `mix` has no `displayMs` branch in `getTimerDisplayData`, so its big clock is one 30:00 total countdown instead of a per-phase clock; it gets no `halfway`/`ten_seconds` voices; and its editor clamped a segment to 600 s. The chain path already has the switching per-phase clock, WORK/REST colour, `Round 1/2`, and the full voice suite. **The change was detection-only** — the layer the harness actually guards.
- **`chainFromTimeline(lines)` is the shared helper** (extracted from `detectTimers`, whose behaviour is byte-for-byte unchanged — `chained_amrap` is the canary). Copying the block instead would have been exactly the drift the shared-helper rule exists to prevent.
- **`buildWorkoutTimeline` now classifies a cap via `capSecondsFromLine`**, so BOTH written directions become work phases — `16 min tc` (number-first, the only one it used to accept) and `t.c 14` / `part 1: t.c 14` (TC-first). Without this the two parts could never chain.
- **Heterogeneous label.** Naming a chain after its first phase (`TC ×2 · 14′ work / 2′ rest`) would hide that phase 2 is an AMRAP. When the work formats differ the label spells the sequence — `TC 14′ → AMRAP 14′ · 2′ rest`. When they match, the established `AMRAP ×3 · 10′ work / 2′ rest` wording stands byte-for-byte.
- **Partial values → no compound clock, per no-invented-values.** The chain needs two written work durations AND a written rest. No rest written → per-part buttons only (auto-advancing through an unwritten rest would invent a 0:00 phase). No cap on part 1 → part 1 is unbounded and the chain cannot know when to advance. ~~Non-uniform parts (14′ vs 12′) → the uniform-durations sanity rule already refuses; **don't "fix" that** — the tabata runtime's arithmetic is built on a fixed `work+rest` cycle.~~ **← SUPERSEDED 2026-08-11** (see *The part BUDGET reading* below): the runtime now walks an explicit `phases` schedule when one is present, so non-uniform chains are expressible. `chainFromTimeline`'s own uniformity rule is unchanged — it is the *fallback*, and the fixed-cycle warning still applies to anything built on `workSeconds`/`restSeconds`. Verified end-to-end on the resolved config of the day: `840 work / 120 rest / ×2 / skipLastRest` = **30:00**, phases `WORK 14:00 → REST 2:00 → WORK 14:00` (that total is itself superseded — it is **28:00** under the budget reading).

**⛔ A STAGED part gets NO compound clock — the schedule is not the running order (added 2026-08-10, coach-reported).** Two days after the compound clock shipped, the coach flagged it as wrong for the very cell it was built on, and the reason is inside part 2:

> ״ההוראות הם 1000 מטר ללא זמן ואז AMRAP ולכן עדיף שזה יהיה שני שעונים ולא שעון אחד רציף״

```
part 2: amrap 14
1000 m run          ← untimed
and then: amrap:    ← the declared AMRAP starts HERE
20 squat jump …
```

Part 2 is **internally staged**: the 1000 m run carries no clock, so the AMRAP the header declares does **not** begin when part 2 begins — the athletes decide that moment. The compound chain's whole premise is that *the written schedule IS the running order* (cap → rest → AMRAP, back to back, auto-advancing at fixed offsets). Here that premise is simply false, and the chain would start the AMRAP while people are still running. **Per-part clocks, each started by hand, are the correct answer for this shape.**

- **THE PREDICATE (`STAGE_MARKER_RE`), stated exactly:** a written **sequence-transition marker** — `and then` · `then:` · `after that` · `ואז` · `לאחר מכן` — on any line inside a **numbered** part's own body (the preamble segment is excluded; it introduces the parts, it isn't one). Nothing is inferred: the marker is the coach's own word for *"and only after that"*. One marker anywhere in one part suppresses the whole-cell chain.
- **A bare leading `then` is deliberately excluded.** She writes `Then Max Handstand Hold in the remaining time` *inside* an interval (the `hashfirst_stations_rounds` sheet), where it sequences reps, not clocks.
- **The wider predicate was considered and rejected:** "an untimed work line sitting between the part header and the format line" requires guessing which lines are work and which are notes, *and* it fires on `part 1: t.c 14 / 12 rft:` — where a cap and its rep scheme describe **one** block, not two stages — which would kill the continuous case this narrowing must leave alone. Narrowest predicate that suppresses the staged cell and leaves the continuous one byte-for-byte.
- ⚠️ **This is a narrowing, NOT a revert and NOT a blanket disable.** `continuous_parts_compound_chain` — the same sheet with exactly the two staged lines removed — still produces `TC 14′ → AMRAP 14′ · 2′ rest`. The pair is a strict A/B: the only textual difference between the two fixtures is those two lines, which is what proves the suppression keys on the staging and not on the part count, the preamble, or the `t.c`/`amrap` pairing.
- **The per-part clocks are the thing being protected — losing a clock is worse than a wrong one.** `P1 · 12 RFT (TC 14′)` and `P2 · AMRAP 14′` are untouched and still ⏱↻-cyclable; `expectTimers` names both so no future `--update` can quietly drop one.
- ✅ **The `2:00 rest` becomes a deliberate non-detection, and that is the honest outcome.** Un-chained, nothing auto-advances through it, so no config carries a 120 s phase and the unexplained-facts assertion fires — correctly. It is silenced with `ignoreFacts: ["2:00"]` **in the staged fixture only**; the continuous sibling consumes the same `2:00` through the chain's `restSeconds` and needs no escape hatch. Emitting a standalone 2′ rest clock to quiet the assertion would be an invented control surface.
- **Branch coverage forced the control fixture into existence.** Suppressing the staged cell dropped `compound-chain` to **zero** hits, which the coverage assertion fails on — correctly, because *a suppression with no surviving positive case is indistinguishable from a revert*. The suppression itself is its own branch id (`staged-part`), so it can never go dark either.

**↳ Preamble suppression had to widen with it (same day).** The capless `For Time` preamble was dropped **only when the compound clock exists**. Kill the chain and that useless value-less clock returns as the ⏱↻ *default* — the exact annoyance the suppression was added to remove. Trigger is now **"the compound clock exists **OR** ≥2 numbered parts produced their own clocks"** (Noam's call). Everything else about it is unchanged: still only for a preamble with **no written value of its own** (no cap, no total), so a preamble carrying real timing remains a legitimate separate clock and a wrongly-dropped clock is still impossible. **Verified counterfactually, not assumed** — `detectTimers(['for time:'])` really does return `{fortime, capSeconds: 0, label: 'For Time'}`, so without the widening it would be back at the head of the cycle. Locked by `forbidTimers: ["For Time"]` on both fixtures.

**⭐ The part BUDGET reading — a written part duration is its TOTAL (2026-08-11, Noam).** Third reading of the same cell in four days, and the first that nothing contradicts. The three readings, in order:

| Date | Reading | Session |
|---|---|---|
| 08-08 | additive — `t.c 14` + `2:00` + `amrap 14` back to back | 30′, one chain |
| 08-10 | staged — part 2's AMRAP starts when the athletes decide | no chain, 2 hand-started clocks |
| **08-11** | **budget — each part header states that part's TOTAL length** | **28′, one chain: 12′ → 2′ → 14′** |

Part 1's written 14 **contains** the `2:00 rest` written inside it → 12′ work + 2′ rest. Part 2's written 14 covers the 1000 m run **and** the AMRAP that follows → the AMRAP is simply what is left of the 14 once the run is done.

- **It RESOLVES the coach's 08-10 objection instead of reverting it.** Her complaint was that a chain would start the AMRAP while people were still running. Under this reading the AMRAP is not a phase at all, so nothing auto-starts mid-part. Her ״1000 מטר ללא זמן״ means the run has no cap *of its own*, not that it sits outside the clock. ⚠️ The *reason* she gave still differs from this reading — worth confirming with her directly.
- **The 12 is DERIVED (14 − 2), and that is allowed.** Both operands are written; this is the same family as the long-standing "written total ÷ (work+rest)". A part with **no** written duration gets no budget treatment at all (`partBudget` returns null) — nothing is invented.
- **Several rests inside one part are SUMMED into one trailing rest.** The part contributes a single work phase (its budget), so there is no way to know where a second rest would sit. One trailing rest is the only coherent reading.
- **Applies to the per-part clock too** (Noam's call): running part 1 alone is `TC 12′ · 12 RFT`, not 14′. Keyed **exactly** — only the config whose duration *equals* the part's written budget is adjusted, so a second clock in the same part is never touched.

**The runtime needed an explicit schedule — `tabataPhaseAt` (same day).** 12′ → 2′ → 14′ cannot be expressed as `totalElapsed % (work + rest)`, which is why the compound clock could previously only chain parts of equal length. A config may now carry `phases: [{type,seconds,label}, …]`; `getTimerTotalMs` sums it and the runtime walks it cumulatively.

- ⚠️ **Three sites owned that cycle arithmetic independently** — the tick (phase sounds + per-phase voice cues), `getTimerDisplayData` (the switching clock) and `skipTimerPhase` (⏭ הבא). Adding `phases` to each separately is precisely the drift this file documents over and over, so all three now call **one resolver**. Without `phases` it returns the original modulo results byte-for-byte (locked by `chained_amrap` and re-verified on a live `600/120 ×3` config: phases 1/5…5/5, 34:00).
- Verified on the resolved config, not on a green suite: `WORK 12:00 → REST 2:00 → WORK 14:00`, total **28:00**, ⏭ הבא landing on 720 / 840 / 1680.
- **`mix` is still not the vehicle** — the reasons from 08-08 stand (no per-phase `displayMs`, no `halfway`/`ten_seconds` voices). The chain path keeps the switching clock, WORK/REST colour, round line and full voice suite.

**⛔→⚠️ The staged-part suppression NARROWED, not reverted.** It now fires only when a staged part's **own length is unwritten**. When the header carries the duration (`part 2: amrap 14`) that number bounds the whole part, run included, so the chain still knows exactly when the part starts and ends; what floats is only the internal run→AMRAP handoff, which the chain never modelled. `staged_unbounded_part_no_chain` is the surviving positive case and the **only** holder of the `staged-part` branch — and the suppression is genuinely load-bearing there, not incidentally null: without it `chainFromTimeline` finds a perfectly well-formed uniform `TC 14′ → AMRAP 14′ · 2′ rest`, which `forbidTimers` locks out.

**↳ `ignoreFacts: ["2:00"]` is GONE from the coach's cell, and its absence is the point.** The rest is a real phase again, so the unexplained-facts assertion passes on its own. Every written number in that cell now reaches a clock.

**↳ TIME-FIRST labels (same day, Noam).** `#tvTimerBtn` is a fixed 11rem box with an ellipsis (so ◄ ► never shift — 2026-07-09), and `12 RFT (TC 14′)` truncated on the gym TV to **`12 RFT (T…`** — hiding the one number that says how long the block runs and leaving a rep COUNT looking like the clock. It misread as a 12-minute cap. The cap now **leads**: `TC 14′ · 12 RFT`, `TC 35′ · For Time`. ⚠️ When a label format changes, **re-check every `forbidTimers` string that encodes it** — a forbid entry the code can no longer emit passes vacuously, so `cap_no_leak_two_work_blocks`'s leak guard would have gone dead while still reading like it guards.

**↳ The setup overlay had to learn `phases` (same day).** `seedFromConfig` copies only non-object fields, so a `phases` config kept the seeded **20″/10″ tabata defaults** — opening ⏱＋ over the docked 28-minute session and pressing ▶ started a 20″/10″ ×2 clock. Same failure class as the 300/600 clamp below: a wrong clock with no error. A `phases` config now seeds as **`mix`**, one segment per phase, every duration exact (verified round-trip: 720/120/840 = 1680). ⚠️ Known and **visible** trade-off: a manually re-started schedule shows one total countdown instead of the switching clock, because `mix` still has no per-phase `displayMs`. Durations correct, display downgraded — not a silent corruption.

**⏭ הבא — skip to the next phase (added 2026-08-08).** The compound clock advances on the WRITTEN schedule: the rest starts at the cap even when the whole class finished at 12:00 of a 14:00 cap. Every running-timer key STOPS (`OK`/`Enter`/`g`/`Backspace`), so without a skip the coach's only options were an idle room or losing the rest of the sequence — the compound clock would have been **worse** than three manual starts on exactly the day it matters.

- Pure arithmetic on the existing cycle math: `skipTimerPhase()` jumps `timerElapsed` to the current phase's end boundary. The phases and their lengths are still exactly what she wrote; only the moment of transition moves, and only when she asks.
- **Primary control is the amber `⏭ הבא` button** on the docked clock, beside `⏹ עצור` — pointer-and-remote reachable, the same parity rule the setup overlay follows. Key `n` is a secondary shortcut, deliberately **not** one of the remote's big buttons: a mis-press that skips a phase mid-WOD is nearly as bad as one that stops it.
- Shown only for phase-based types (`tabata`/`emom`); a single-phase AMRAP/For Time has nothing to advance to. Resets the per-phase one-shot flags, or the new phase inherits "already announced" and runs silent. Skipping the last phase lands on the total, so the tick finishes normally (finish sound + "time") instead of inventing a state.

**⚠️ A clamp tighter than its own field's max silently rewrites the coach's number (fixed 2026-08-08).** `TimerSetup.buildConfig` clamped `tabata` work/rest to **300 s** and `mix` segments to **600 s**. Seeding the overlay from a live clock and pressing ▶ therefore **crushed a chained AMRAP 10 (600 s) to 5:00** — `seedFromConfig` copies the real value in, `buildConfig` cut it on start, no error anywhere. Today's compound clock (840 s) made it a live path. Both ceilings are now **5999** (99:59), matching the amrap/emom fields, in `tsuFieldsFor` **and** `buildConfig` — **keep the two in sync; a ceiling below what detection legitimately produces is a wrong clock with no error.**

**Three-column multi-block sheet (added 2026-07-26, fixture `three_column_block_timers`).** The coach's "Strength: 8 min leg and lat activation | 16 min tc + front squat | B Accsesories: E2MOM X 9" sheet surfaced only the E2MOM; she wants each time-defined block as its own ⏱↻-cyclable timer (8′ → TC 16′ → E2MOM 18′). Two additions:
- **Leading standalone block duration** — a block whose **leading content line** leads with `N min <activity>` (no AMRAP/EMOM/"work" keyword) is a count-up (amrap-style) N-minute timer. Requires the explicit `min` unit at line start, and excludes caps (`N min tc`), rest lines, and **pace** descriptors (`PACE_DESCRIPTOR` = `easy`/`recovery` — "20 min easy row" stays timer-less, locked by the `set_wave_lift` golden; same over-fire class as the `min_standalone` Pass-3 guard). A duration **range** ("40-60 sec Plank") deliberately yields no timer — picking an end would be an invented value.

  **Rewritten 2026-08-03 (fixture `minutes_on_off_intervals`, col 1).** It used to read the *literal* first line and to live inside the `!chained && results.length === 0` last-resort block. Both were positional accidents that cost the coach a clock: her warm-up cell reads `warm up tabata` / `warmup:` / `6 min leg mobility` / `3 sets of 30 sec on 10 sec off…`, so (a) the "first line" was a zone label and (b) the pause-squat interval had already filled `results`. Yet `8 min leg and lat activation` — the identical shape, merely written on line 1 of its own cell — always got its clock. Same intent, opposite outcome.
  - **Label-only lines are skipped** when locating the leading line: anything ending in `:` or starting with `warm up` — **provided it carries no timing of its own** (`!hasTiming`, added 2026-08-13; see the warm-up-header entry below).
  - **The rule now sits OUTSIDE the last-resort guard** (only `!chained` remains), because a stage may legitimately carry this clock *alongside* another — ⏱↻ now cycles `6′ leg mobility` → `Tabata 30″/10″ ×3` on that one stage.
  - ⚠️ **Its replacement anti-double-count is the load-bearing part.** A block duration is followed by *prose*; if the remainder reads like an interval **spec** — a format word, `on`/`off`/`work`/`rest`, a `×N`, or a **second duration** — another detector already owns that line. Without the second-duration test the Metcon line `4 min on 1 min off x 4` (which also leads with `N min`) produced a **ghost 4′ count-up** beside its correct `4′/1′ ×4`. Locked by `forbidTimers: ["4′ on 1 min off x 4"]`. The harness caught this; nothing else would have.

  **Widened 2026-08-10 — UNTIMED work may precede the block duration (fixture `untimed_lead_then_block_duration`).** The coach's warm-up read `warmup -` / `600 run x 1` / `7 min lat and quad mobilit for front squat` and produced **no clock**. The 7 min was not missed by the duration lexer — the board **painted it**, red time-badge and all, because `parseLine`'s `isInstruction` (~5343) owns the *same* `^\d+\s*(min|sec|rounds|sets)` pattern. The detector simply never looked at that line: the untimed `600 run x 1` had taken the "first content line" slot.

  > **Two layers own one pattern and disagree only about POSITION.** The display layer says "there is a time here" while the detection layer never examines the line. This is a distinct failure shape from the alias drifts above — nothing is misspelled, nothing is unrecognised, and the board *looks* like it understood. Whenever a new positional guard is added to one layer, ask what the other layer does with the same line.

  **Fixed 2026-08-13 — a header line may carry BOTH the label and the duration (fixture `warmup_header_carries_its_duration`).** The coach's part 1 opens with `8 min WARM UP :` and produced **no clock**. Two independent guards had to be crossed, and each is a lesson of its own:

  1. **`isLabelOnly` tested the two shapes independently.** The trailing `:` is a *proxy* for "this line has no content of its own" — the guard exists so the scan can walk past `warmup:` and reach `6 min leg mobility` beneath it. But "is a label" and "carries a duration" were never checked *together*, so a line that is **both** was skipped as if it were empty. A line that carries timing is now never label-only (`!hasTiming(l) && (…)`). Same family as the positional bug above: a guard written for one shape silently swallowing a different one.
  2. **`warm up`/`cool down` were in the pace-descriptor blacklist.** A block **name** is not a pace descriptor: `easy` modifies *how* the work is done, `WARM UP` says *which block this is*. They are out; `easy`/`recovery` stay, and `set_wave_lift`'s "20 min easy row" is still timer-less by them — the surviving positive case that makes this a narrowing rather than a deletion.

  > ⚠️ **THE PART WORTH REMEMBERING: the exclusion was also inside its own audit channel.** The same blacklist existed a second time — drifted (`warm[\s-]?up` vs `warm\s*up|warmup`) — inside `extractTimingFacts`, the shadow channel whose entire purpose is the unexplained-facts assertion, i.e. *proving* no written duration was dropped. It recorded `8 min WARM UP` as `ignored: "pace"`. So a fixture of this exact cell, written any time in the preceding months, **would have passed with an empty timer list**: the measurement carried the very exclusion it was meant to audit and could not contradict it. Verified, not assumed — with the fix reverted, the new fixture fails on `expectTimers` alone, and the property test stays silent.
  >
  > Generalised: **§"Making SILENCE measurable" only measures what the ignore-list does not already excuse.** Any entry added to `ignoreFacts`, or to a shared ignore const, is a hole in the property test by construction. Both sites now build from `PACE_DESCRIPTOR`, so rule and audit cannot disagree again — but the structural point stands for every future exclusion: *put the exclusion in one place, and give it a fixture that asserts the positive case.*

  - **The slot now goes to the first content line that CARRIES a duration**, provided every content line before it carries no timing at all. The original intent — "a leading duration NAMES the block; a mid-list `3 min bike` does not" — survives in its honest form, **"nothing timed came first"**: a block that opens with untimed work is still a block that this duration names.
  - Scanning **stops at the first timed line even when that line yields no config** (a rest line, an interval spec). Once timing has appeared, another detector owns the block and a count-up here would be a ghost.
  - ⚠️ **A second anti-double-count was forced by the widening, and the harness found it on the first run.** With untimed lines no longer consuming the slot, `5 sets` / `3 min run` / `1 min rest` reached this rule for the first time and emitted a ghost `3′ run` count-up **instead of** `detectActivityInterval`'s correct `3′/1′ ×5` (the `activity-fallback` branch dropped to **zero** hits) — strictly worse than the missing clock the widening set out to fix. Rule: **a standalone `rest` line carrying its own duration means this line is the WORK half of an interval**, not a block duration. Deliberately narrow — an on/off spec carrying its OWN durations (`3 sets of 30 sec on 10 sec off`) does not claim the line, so `leading_duration_behind_labels` keeps its 6′ clock. `activity_interval` is the negative control and is not decorative.
  - Same family as the **staged-part** narrowing shipped the same day (untimed work preceding timed work). There it removed a wrong clock; here it restores a missing one.

  **Widened 2026-08-21 — the duration may TRAIL the block name (fixture `warmup_trailing_x_duration`).** The coach's warm-up column read `WARM UP x 6 min` and produced **no clock**. This is the *same block, same coach, same column of the same sheet* as `warmup_header_carries_its_duration` (`8 min WARM UP :`), which works — the only difference is that she put the number **after** the name. The rule's anchor (`^(\d+)\s*min\s+…`) was chosen to keep `20 ring rows`, `rest 3 min` and numbered items `1. 10 Hip 90-90` out; **word order was never the thing it meant to test**, and it became a load-bearing accident.
  - The block duration now has **two accepted shapes sharing ONE set of guards** — leading (`8 min leg and lat activation`) and trailing behind an explicit multiplier (`WARM UP x 6 min`). Both *name* the block and carry its length; only word order differs, and word order is hers to choose. A second shape must never arrive with a second, weaker set of guards, so `actIsIntervalSpec`, the rest-pair test, and the cap/pace exclusions are shared verbatim.
  - The trailing form is deliberately **narrower**: the `x` is **required** and must be preceded by whitespace, and the activity must end in a **non-digit**. Drop the `x` and `A. Deadlift Prog-8 min` claims a clock — that 8 is how long she expects a progression to *take* (`station_labels_with_keywords`, `ignoreFacts`). Drop the non-digit and the sets×duration spec `3 x 6 min`, a line the interval detectors own, claims one too. Verified counterfactually against the built page, not assumed: `A. Deadlift Prog-8 min` → `[]`, `3 x 6 min` → `[]`, `4 sets x 6 min` → `[]`, `20 min easy row` → `[]`, `Row x 6 min` → `6′ Row`.

  > **The recurring shape: a guard's ANCHOR outliving its reason.** Three of the last four misses in this rule were anchors — first line (positional), trailing `:` (label proxy), now line-start (word order) — each written to exclude something real, each later excluding a legitimate case it was never aimed at. When adding a positional anchor here, write down *what it excludes*; the next coach shape that breaks is the one the anchor catches by accident.
  > **Note (cosmetic, unfixed):** the display layer disagrees in the opposite direction now. `parseLine`'s `isInstruction` still owns only `^\d+\s*(min|…)`, so `WARM UP x 6 min` gets its clock but **no red time-badge**. Harmless — the reverse of the 2026-08-10 case, where the board painted a time nothing detected.
- **Header time-cap** — the coach sometimes writes the cap as the column HEADER itself ("16 min tc"), which `extractTimerConfigs(cell.lines)` never saw. `extractTimerConfigs(lines, header)` now takes the cell header and scans it for the cap only (never AMRAP/EMOM/etc.), with the **same two cap regexes** `detectTimers` uses on content lines (keep the three sites in sync). A header cap is **always** offered as its own fortime config — even when the cell has other timers — deduped against a fortime already carrying the same `capSeconds`. Both callers pass the header: `renderWorkout` (~4880) and the harness. Content-line caps keep their existing `results.length === 0` guard.

**Part-level cross-cell time cap + no-invented `×N` for a bare "every X:XX" (added 2026-07-27, fixtures `fortime_pacing_cap_columns`, `cap_no_leak_two_work_blocks`, `cap_local_fortime_plus_amrap`).** The coach writes the `t.c N` of a workout unit at its **END** — sometimes in the same column as the work, sometimes in a **separate column** of the same part. Her "for time: | 3000 m run / every 4:00 / 5 burpee / 8 push up / 20 d.u | rx+ 4000 m run / t.c 35" sheet parsed as `Every 4:00 ×4 (16′)` — the ×4 was **invented** by the exercise-line fallback reading the for-time list (including the 3000 m run) as 4 stations — while the `TC 35′` sat disconnected in the other column. Three rules:
- **Canonical cap matcher** — the two cap regexes now live ONCE in `capSecondsFromLine(line)`; `detectTimers` (content lines), `extractTimerConfigs` (cell header) and `partCapHints` (whole part) all call it, so the 3-parallel-places rule is enforced by construction.
- **Per-cell cap hints — a cap binds to its OWN block, never leaks (refined SAME DAY 2026-07-27 after a coach flag).** The first version threaded one part-wide cap into **every** cell (`scanPartCapSeconds` → all cells), so "Strength: front squat / 10 min tc / 4 sets…" next to a separate "B Accessories: for time" leaked → Accessories wrongly read `For Time (TC 10′)`. Replaced by **`partCapHints(row.cells)`**, which returns a **PER-CELL array** (indexed by `row.cells`): a cap propagates to a *sibling* cell ONLY when BOTH hold — (1) the cap sits alone in a **pure-notes cell** (after dropping the cap line and annotation lines — `rx`/`rx+` scaling markers, `*`-prefixed notes, `goal`/`מטרה` lines — nothing substantive remains → an "orphan cap"), and (2) **exactly one** capless work block (`for time` keyword or a bare `every X:XX`) is in the part to receive it. Otherwise the cap stays **local to its own block** (via that cell's own written cap). The result is threaded per cell: `renderWorkout` uses `capHints[row.cells.indexOf(cell)]`, the harness uses `capHints[i]` (goldens match production). Guarded by `forbidTimers` in the two new fixtures.
- **Effective cap** — inside `detectTimers`, `effCapSeconds = local cap || part cap`. It applies where a cap is meaningful: the For Time config/label (`For Time (TC 35′)` even when the `t.c` is in another cell) and the bare-every pacing path below. It must **NOT** clone a standalone `TC N′` timer into every capless sibling cell — that push stays local-cap-only.
- **Bare `every X:XX` never counts exercise lines** — `rotationRounds(iv, writtenOnly=true)`: with no written count, no `(N Rounds)`/total, no `N sets` and **no `1#`/`#1` stations**, the line-count fallback is OFF (it mis-reads an all-exercises-per-interval EMOM or a for-time list as a station rotation). Nothing written + a part cap → the "every" is **pacing under the cap**: one `emom` config with `totalSeconds = cap` and the written interval kept for the beeps (`Every 4:00 (TC 35′)`, final partial interval expected). Nothing written + no cap → **no timer**. Anything WRITTEN resolves exactly as before — the header-`×N`-vs-`N sets`×stations asymmetry (`evey_typo_explicit_rounds` / `hashfirst_stations_rounds`) and the E#MOM line fallback are untouched.

**Inline Rx/Rx+ scaling badge (added 2026-07-27).** `rx+ 4000 m run` rendered as plain text — only the colon/paren whole-line forms (`rx: 22.5/15`) had the 💊 badge. `parseLine` now wraps a **standalone** `rx`/`rx+` word in a blue `.rx-badge` span: `\brx\b\+?` (both `\b`s around `rx`, the `+` tacked on outside), so `prx`/`rxy` can never match mid-word. Highlight-only — no timer/layout logic reads the marker — so the 3-parallel-places rule doesn't apply. Guarded by the `rx`-expectation rows in BADGE_CHECKS.

### ⭐ A station's clock is NESTED inside the block's — ORDER is part of the contract (added 2026-08-21)
`blockClocksFirst`, fixture `station_amrap_nested_in_rotation`. The coach's CARDIO cell reads `every 2:30 x4 sets (10 min each)` over three stations, one of which is `2# amrap 2`. Both clocks were detected, both correctly labelled, both correctly timed — **and the board still gave the wrong instruction**, because the AMRAP came first: ⏱↻ opened on `AMRAP 2′ (1/2)` and the docked bar offered the nested station clock as the block's default. The 2:30 is what starts; the AMRAP begins only when the athletes reach station 2.

- **Cause: source order, nothing else.** The AMRAP scan is written *above* the rotation scan inside `detectTimers`, so a clock declared on a station line always outran the block's. Index 0 of the config array is the board's default clock, which made a scan-order accident into a coaching instruction.
- **Rule:** a clock declared on a **station line** (`STATION_LINE_RE` — `1#`, `#2`, built from the shared station bodies) is *nested inside* the block that cycles those stations, so the **block-scoped clock leads the cycle**. Implemented as a **stable partition** at `detectTimers`' single exit, which is also where the internal `_stationScoped` marker is stripped so it can never reach a caller or a golden.
- **A REORDER, never a drop** — losing a clock is worse than a wrong one (the standing rule); the AMRAP is still one ⏱↻ press away. The partition is a **no-op unless the cell holds both kinds**, so a cell of purely station clocks keeps its written order. Same family as the preamble suppression above: *what leads the cycle is a semantic decision and must not be a scan-order accident.*

> ⚠️ **This bug is invisible to presence assertions BY CONSTRUCTION**, which is why `expectTimerOrder` had to be added to the harness. `expectTimers` passed on the broken code and `forbidTimers` had nothing to forbid — every label was right. Order lived only in the golden, where `--update` would have baked the wrong order in without a word. **When a contract has a privileged position (index 0 = the default clock), assert the position, not just the membership.**

**⏱↻ timer SELECTION is PER-STAGE (`getPartTimerConfigs`, rewritten 2026-07-27).** Each stage (part-block/column) carries an array of timer configs in `data-timer-configs`; a stage can hold MULTIPLE clocks (e.g. two AMRAPs, or EMOM+AMRAP — verified: they're all detected, attached, and cycled). Selection scopes by **`partFocusIndex`** (the authoritative stage index, set by `navigatePart`, which resets `partTimerCycleIdx=0`): a focused stage returns ONLY its own configs → navigating to a stage in center-focus **auto-shows its clock with no manual cycling**, and a multi-clock stage cycles just its own. `partFocusIndex === null` (all-parts) aggregates every stage's timers, deduped, and does NOT skip `display:none` part-blocks (in the spread/merged layout a part-block can be display:none while its column's content is fully visible). **Scope keys on `partFocusIndex`, NEVER on `centerFocus`/overlay `.open`** — those linger stuck (proven via the gym-TV console; keying on them silently hid a clock). Known gaps left as-is (coach's call): a clock in the single column-HEADER position is only detected as a TC (not AMRAP/EMOM); bare durations ("1 min single leg") aren't clocks; a single-column workout makes no part-blocks (all-parts fallback still surfaces them).

### Switching clock display (phase-based, not total-based)
For `timerType === 'tabata'` (real Tabata AND chained AMRAPs), the big clock shows the **current phase's remaining time**, not a single long countdown. A chained `AMRAP 10 × 3 + 2:00 rest` displays 10:00 → 0:00 → 2:00 → 0:00 → 10:00... matching real CrossFit interval timers.

Set in `getTimerDisplayData()`:
```js
if (timerType === 'tabata' && timerState !== 'finished') {
  displayMs = tabataPhaseRemaining;  // ← phase time, not total
} else if (timerType === 'emom' && timerState !== 'finished') {
  displayMs = emomIntervalRemaining;  // ← same concept for EMOM
}
```

Additional fields returned for tabata: `tabataPhaseIndex`, `tabataTotalPhases` (= `skipLast ? rounds*2-1 : rounds*2`), `tabataWorkRound`, `tabataNextWorkRound`, `phaseProgress`, `overallRemainingMs`, `isChainedIntervals`.

Additional fields returned for EMOM: `emomIntervalRemaining`, `emomIntervalTotal`, `emomCurrentRound`, `emomTotalRoundsDisplay`. `phaseProgress` is computed from whichever type applies (tabata phase or emom interval).

Helper: `fmtMMSS(ms)` formats a duration as `mm:ss`.

**EMOM vs tabata visual differences:**
- EMOM uses a single orange tint `rgba(249,115,22,0.15)` — no WORK/REST split (intervals are continuous)
- EMOM has no big phase label above the clock (unlike tabata's `WORK`/`REST`)
- Progress bar is orange gradient `#f97316 → #ea580c` (vs green/red for tabata)
- Secondary line reads `INTERVAL N/M · TOTAL mm:ss` (vs `PHASE N/M · TOTAL mm:ss`)
- Floating bar: orange border/shadow + `R1/4 · tot 05:57`

### Display layout (fullscreen timer mode)
- Type badge: `INTERVALS` when `skipLastRest === true` (chained AMRAPs), otherwise `TABATA` or raw type
- Big phase label (6vw): `WORK` green `#22c55e` / `REST` red `#ef4444`, with text-shadow glow
- Main clock (22vw): phase-remaining time
- Round line (3vw): `Round 1/3` in WORK, `→ Round 2/3` in REST (what's coming up next)
- Subline (1.6vw): `PHASE N/5 · TOTAL 33:54` — gives the overall context without stealing focus
- Progress bar (10px): **per-phase**, green in WORK / red in REST
- Background tint (alpha 0.18): green WORK / red REST
- Paused overlay: `box-shadow: inset 0 0 0 2000px rgba(0,0,0,0.35)`; tint drops to alpha 0.08

### Floating timer bar (over WOD content)
Same logic adapted for compact horizontal bar. `borderColor` and `boxShadow` flip green/red by phase. Background uses a vertical gradient tinted by phase color (or solid dark `rgba(0,0,0,0.95)` when paused). Round line: `R1/3 · tot 33:54` or `→R2/3 · tot 23:54`.

### ⭐ A stage change turns the clock off — closed vs. open clocks (added 2026-08-11)

**The bug:** a finished clock (🏁 TIME!) survived ◄ ► in center-focus mode and had to be stopped by hand. `updateFloatingTimerBar` only auto-hides on `timerState === 'idle'` (`'finished'` renders the banner forever), and `navigatePart` never touched timer state at all.

**The rule since 2026-09-30 (Noam): a stage change cancels every clock on the board.**

| Clock | On ◄ ► / ChannelUp-Down / WOD↔CARDIO buttons / 🏠 | Why |
|---|---|---|
| `running` / `paused` / `countdown321` — any type | **cleared** | the clock she moves away from is the clock of the stage she has left; a bounded clock that kept running under the next stage beeped and talked over it ("noise") |
| `finished` | **cleared** | nothing left to measure |
| `idle` / `configured` | untouched | `configured` (armed, never started) makes no sound and only persists via the remote `configure` command |
| any clock, **outside the board views** (full timer mode, scoreboard, PR) | untouched | `navigatePart` early-returns unless `displayMode` is `wod`/`split` — the ◄ ► panel is not even shown there, and full timer mode is where a phone-started clock lands. A ChannelDown on the remote must not tear that one down through a stage change nobody can see |

*History:* from 2026-08-11 to 09-30 only a `finished` or an **open** (uncapped For Time) clock was cleared and a bounded AMRAP/EMOM/Tabata/capped-FT survived ► — Noam's distinction at the time, so that a stray remote press could never cost a live WOD clock. Withdrawn 09-30 for the reason in the table; the trade-off is real (a stray ► now silently ends a live clock) and was taken knowingly. The predicate is `navClearsTimer()`; the teardown is `navClearTimer()`, both just above `navigatePart`. No clock-driven part advance exists anywhere (nothing in the timer calls `navigatePart`), so a clock can never cancel itself. The section-filter **keys** (5/6/0, ↑↓) do not route through `navClearTimer` — unchanged, and worth deciding one day.

- **Keyed on timer state only.** Never on `centerFocus` / overlay `.open` — they linger stuck (same reason `getPartTimerConfigs` scopes by `partFocusIndex`).
- **`resetTimer() + hideFloatingTimerBar()`, never `coachStopTimer()`.** The "Time!" call-out belongs to a deliberate ⏹/Backspace stop; navigation is a view change and must be **silent**. Both calls are required and neither is sufficient: `resetTimer` alone strands a visible bar (the `idle → hide` path at ~7118 only runs when something *calls* `updateFloatingTimerBar`, and the RAF is already dead); `hideFloatingTimerBar` alone leaves state `'finished'`, where Space → `toggleTimerPause()` → `startTimer()` restarts a dead clock.
- **⊙ מרכוז is deliberately NOT in the list** — it zooms the current stage, it doesn't change it.
- **The 350ms timeout in `navigatePart`** re-asserts `overlay-mode` + `display:flex`. It is disarmed by the teardown removing `.timer-docked` (which its own precondition tests), plus a `timerState !== 'idle'` term. No cancel-token — that would add mutable state for nothing. ⚠️ **Until 2026-09-30 it also set `overlay.style.right = '14vw'`** — the pre-2026-07-26 right-column geometry, which `applyCenterFocus` had long replaced with `right: 0` + `.clock-reserve` (top band). So 350 ms after every ► with a running clock the centred stage was squeezed by 14vw with no re-fit: content fitted to full width clipped on the right, and the raw board column showed through the gap — until the next clock-height change (`syncTimerTopReserve` → `applyCenterFocus`) happened to put it back, which is why it looked intermittent (coach 29.9: the centred stage "loses" its text). The timeout now mirrors `applyCenterFocus` (`right: 0` + `clock-reserve`); a window resize re-fits an open overlay too.
- ⚠️ **Countdown landmine, fixed here because this rule made it reachable:** `startTimer`'s `cdInterval` had no state guard. Resetting during the 10s lead-in left the closure alive; it decremented past 0, fell into the else branch and **resurrected `timerState='running'` with `timerType` null** — an invisible ghost clock that barks GO! and never finishes (`getTimerTotalMs()` → 0). Pre-existing on ⏹/Backspace-during-countdown; **measured** both ways (`test/timer-nav.mjs` reports `state:"running"` with the guard removed). The guard is the first line of the interval callback.
- Covered by **`node test/timer-nav.mjs`** — `verify-board.mjs` is parser-only and cannot see timer state or the docked DOM.

**±5″ — the secondary step on every time field (added 2026-10-01, Adiel; revised same day, Noam).** Every time field in `TimerSetup` gets ±5″. That is AMRAP, the For Time cap, EMOM total + interval, Tabata work + rest, and each MIX segment; round counts do not. The button sits at the **outer edge** of the stepper (`−5″ −30″ −10″ VALUE +10″ +30″ +5″`) and is secondary by **style only**: dashed outline, transparent and muted (`.tsu-step-fine`). ⚠️ **It is NOT smaller.** The first version shrank it, and Noam rejected that: the TV is huge and the coach must hit the button easily, so a smaller target is a worse button, not a quieter one. It is the same height and font, and at least as wide as the widest step. The remote's ←→ (`field.step`) is unchanged.

⭐ **The 5″ lattice is structural, not patched at click time.** The first version "snapped" each ±5″ press (37 → 40). That answered a question nobody asks: her workouts are 35″, 45″, 50″, never 37″. The real defect was the floors. Work and MIX had `min: 1`, so stepping down then up walked 1 → 6 → 11. Now every time field's min, max, default and step is a multiple of 5: floors 1 → 5, ceilings 5999 → 5995 (99:55, still above any detectable 90′ phase). A value that starts on the lattice and only moves in multiples of 5 can never leave it. `buildConfig` mirrors the same bounds, and the For Time cap, which had no ceiling at all, now has one. Asserted in `test/timer-nav.mjs`: same size, every min/max/default on the lattice, every multiple of 5 reachable, nothing off-lattice ever shown, the ←→ step unchanged.

### Per-phase voice cues (chained timers only)
`_tabataPhaseOneMinDone` resets on every phase transition (not just timer start). Triggers only during WORK phase:
- `halfway` — see the ONE halfway rule below (was: WORK phases ≥ 4 min only, until 2026-09-30)
- `one_minute_remaining` at T-60 of a WORK phase ≥ 3 min (e.g. 9:00 into each AMRAP 10)
- `ten_seconds` — see the ONE countdown rule below (was: WORK phases ≥ 45s only, until 2026-09-27)

**IMPORTANT:** The total-time-based mid-workout cue block (line ~2320) is gated with `timerType !== 'tabata'` to prevent double-firing. Final 5-4-3-2-1 tick beeps still run off total remaining (no voice, just beeps).

### ⭐ ONE halfway rule — the midpoint of EVERY work interval (2026-09-30, coach)
Her words (voice note, 30.9): *"If I set 45 seconds, halfway is half of 45; if I set a minute, half of a minute"*. The clock **must not decide by itself** which intervals deserve the call.
- `sayIntervalHalf(intervalMs, elapsedMs, id)` beside `sayIntervalTen`, called by **EMOM, work/rest (tabata) and MIX**. No length threshold, one-shot per interval via `_cueHalfId`.
- **WORK intervals only, never a rest.** A MIX interval counts as rest when its name starts with `rest`/`recovery`/`מנוחה`.
- **Interval clocks get no whole-workout halfway any more.** EMOM had one at total 50% (07-27). That's two meanings for one word, and in a 1-min EMOM ×3 both fired at 1:30. AMRAP / capped For Time keep the total-based halfway, because there the whole workout *is* the interval.
- Replaces "work phase ≥ 4 min" (chained AMRAPs still get 5:00 of each AMRAP 10, now by the general rule). `one_minute_remaining` keeps its ≥ 3 min gate: a T-60 call in a 1-min interval would land at its start.
- Guarded by seven `halfCases` in `timer-nav.mjs` (45/15 ×6, 1- and 2-min EMOM, 20/10, MIX, adjacent work phases, AMRAP 10). Six fail on the pre-rule code.

### Other audio cues (preserved from earlier)
- Phase transition: `tabataWork()` high beep + `say('work')` at WORK start, `tabataRest()` low beep + `say('rest')` at REST start
- Round announcements: `round_two`..`round_eight` spoken 0.6s after WORK start (to avoid overlap)
- 3-2-1 warning ticks (660Hz) before every phase transition
- **Start countdown + GO (`TimerAudio.countdown`)** — 3/2/1 ticks lengthened to 0.30s (660Hz) each; **GO** is the original bright 990Hz sine `beep`, lengthened 0.5s → **1.3s** so it carries across the gym (plus the Harry `say('go')` voice). (A sawtooth-fanfare `goSound()` was tried 2026-07-09 and reverted — Noam preferred the original tone, just longer.)
- EMOM interval warning ticks (added 2026-04-13)
- ⭐ **ONE countdown rule for every interval clock (2026-09-27, Noam; supersedes the two EMOM-only entries of 26-27.9; "ten" restored for short intervals 2026-09-30 after the coach's answer).** `sayIntervalCount` / `sayIntervalTen`, called by EMOM, work/rest (tabata) AND MIX, before **every** change, rest→work included:
  - interval **≥ 30″** (`TEN_CALL_MIN_MS`) → **one** "Ten seconds!" at T-10.
  - interval **≤ 1 min** (`SHORT_INTERVAL_MS`) → Harry also **counts** "five…one" on the 5-4-3-2-1 beeps. So a 1:00 set hears "Ten seconds! … five, four, three, two, one"; a 2:00 set hears "Ten seconds!" + beeps; a 20/10 tabata phase hears the count only (a T-10 call at 20″ is mid-interval noise).
  - Why one rule: before it, `1:00 on / 1:00 off` said "ten" on work phases only, while a 1-min EMOM counted from five. The same length of interval sounded different depending on how she wrote it.
  - **History of the "ten" for ≤ 1 min:** the 27.9 rule dropped it (count only; Noam: "one call + beeps is enough in a loud room — will ask the coach"). The coach's answer came 29.9 as a bug report: "ten seconds before the set ends the clock doesn't say ten seconds" — her 1:00 sets had said "ten" until 27.9 (tabata WORK ≥ 45″). Restored 30.9; the count stays.
  - The last interval's end is the workout end. For EMOM/MIX the total-remaining block makes the "ten" call there (per-interval call skipped). Tabata is excluded from that block, so its last phase is called per-phase.
  - `five.mp3`/`four.mp3` via `generate_timer_voices.js` (idempotent).
  - Guarded by six cases in `timer-nav.mjs` (1-min / 2-min EMOM, 1:00 on/off, 2:00/0:30, 20/10, MIX 1:30+0:30).
- ⚠️ **Cue windows are one-shot flags, not 0.5 s slots (2026-09-30).** "ten seconds" (total) fired only while `9500 < remaining ≤ 10000`, "one minute" while `59000 < remaining ≤ 60000`, the per-interval "ten" while `9000 < remaining ≤ 10000`. One tick gap across the slot — `autoFitFontSize()` on the 30 s refresh is ~150–280 ms on a PC and far more on the TV, and it ran **three times per refresh even when the sheet had not changed**; a throttled rAF (the 29.9 watchdog ticks every 500–750 ms) does the same — and the call was skipped for the rest of the clock. Coach: "it doesn't call all the times". Now every window is 3 s wide — a tick up to `CUE_LATE_MS` (3 s) late still makes the call, at T-10 and at T-60 alike — the one-shot flag still guarantees a single call, and the refresh re-fits only when `renderWorkout` actually changed the DOM (`fitAfterRender`). Simulated in a 700 ms-stall harness: before, plain AMRAP/For Time lost "ten seconds" outright; after, every cue lands (≤ 0.5 s late).
- **Voice files retry; the context resumes (2026-09-30).** `loadVoices()` set `voicesLoaded` after the first attempt however many MP3s had arrived, so one failed fetch on gym Wi-Fi left that cue ("ten seconds", say) silent all day. It now retries what is missing on every call (first key press / every clock start), bytes are prefetched 2.5 s after boot (`prefetchVoices`), and a `suspended` AudioContext (created by a phone-started clock, no gesture on the TV) is `resume()`d on the next key/pointer.

### SW Cache Versioning
**Critical:** bump `CACHE_NAME` in `sw.js` on every code change (`sw.js` is the source of truth — currently **v139**; this number drifts, always read `sw.js`). **The SW is NETWORK-FIRST for the app shell** (navigations + `.html`/`.js`) since 2026-07-26 — a deploy shows up on the next normal F5, no cache-clearing needed. (It was cache-first, which served the STALE app for a load after every push and cost hours of "my fix isn't showing" debugging.) Static assets (images/MP3s) stay stale-while-revalidate. To break a client already stuck on the OLD cache-first SW, run once in its console: `navigator.serviceWorker.getRegistrations().then(rs=>Promise.all(rs.map(r=>r.unregister()))).then(()=>caches.keys()).then(ks=>Promise.all(ks.map(k=>caches.delete(k)))).then(()=>location.reload())`.

**Status:** Chained interval display and per-phase voice cues implemented. **Apps Script must be redeployed** to coach's sheet for timer sync to work (console `_timerCb_` / `_scoreCb_` errors until deployed).
