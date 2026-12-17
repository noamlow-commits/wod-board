// WOD Board — parser & timer regression harness (golden snapshots).
//
// WHAT IT DOES
//   Feeds fixture "coach sheets" to the REAL in-page parser (parseAppsScriptData)
//   and timer detector (extractTimerConfigs) by loading index.html in headless
//   Chromium and calling the actual page functions — no code extraction, no
//   drift from production. It snapshots the output as golden baselines; any
//   future change that alters the parsed structure or a detected timer is
//   flagged as a DIFF. Golden = current behaviour baseline (not a hand-written
//   "correct answer"); the point is to catch SILENT regressions in the fragile
//   parser/timer logic documented in PARSER.md (widow guards, part detection,
//   chained-interval detection, activity-interval detection, etc.).
//
//   Fully OFFLINE and DETERMINISTIC: all network is aborted (no live sheet, no
//   Apps Script, no PIN) and fixtures are fixed, so a run is reproducible.
//
// RUN
//   node test/verify-board.mjs            # compare against golden (exit 1 on any DIFF)
//   node test/verify-board.mjs --update   # (re)write golden baselines after an intended change
//
// Playwright is resolved from claude-office-skills (the board itself has no npm).
//
// SCREENSHOTS — known limitation (see test/README.md):
//   A screenshot pass was prototyped but headless Chromium does not paint the
//   #wodArea workout content on this page (the content renders in the DOM with
//   correct geometry — verified — but the gradient-clipped text layer stays
//   blank in headless capture). Until that's resolved, this harness verifies the
//   PARSER/TIMER logic only; visual layout is still checked on the real gym TV.

import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const require = createRequire(import.meta.url);
const { chromium } = require(path.join(os.homedir(), "claude-office-skills/node_modules/playwright"));
const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe",
                "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
                "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(p => fs.existsSync(p));

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const INDEX = pathToFileURL(path.join(ROOT, "index.html")).href;
const GOLDEN_DIR = path.join(ROOT, "test", "golden");
const UPDATE = process.argv.includes("--update");
fs.mkdirSync(GOLDEN_DIR, { recursive: true });

// ─────────────────────────────────────────────────────────────────────────
// Fixtures — each is a 2-D "sheet": row[0] = headers, rest = data rows.
// Crafted to exercise the fragile paths in PARSER.md. A `\n` inside a cell is a
// line break exactly as the coach types multi-line cells in the Google Sheet.
// To add a case: append here and run with --update to capture its baseline.
// ─────────────────────────────────────────────────────────────────────────
const FIXTURES = [
  { name: "wod_emom_number_first_and_amrap_work_2026_12_07",
    note: "Noam 2026-12-07: 'in the WOD — the time settings are quite clear'. WOD 2: 'skill- 6 min' … '12 emom' over 3 stations showed only the 6′ clock — '12 emom' (number BEFORE the word, no unit) was not read, while 'emom 12' and '12 min emom' were. WOD 3: '3 min amrap, 1 min rest x4 (2 sets)' showed only a lone AMRAP 3′ — the work/rest reader knew only the word 'work'. Now 'amrap' stands for the work side, and like AMRAP / rest / AMRAP… it ends on the last AMRAP: ×4 · AMRAP 3′ / 1′ rest = 15:00. Columns 2 and 3 are verbatim; 4 is the negative control: a plain '3 min work, 1 min rest x4' keeps its label and its last rest.",
    expectTimers: ["6′ skill", "EMOM 12′", "×4 · AMRAP 3′ / 1′ rest", "×4 · 3′ work / 1′ rest"],
    // ⭐ same day, Noam (after a misreading was briefly shipped as v189): WOD 3 is 3′ work · 1′ rest · 3′ work · 1′ rest, all ×2 — the rest follows EVERY station; "(2 sets)" does not move it.
    expectTimerOrder: [["6′ skill", "EMOM 12′"]],
    forbidTimers: ["AMRAP 3′", "2 sets · 2×AMRAP 3′ + 1′ rest (13′)"],
    ignoreFacts: ["30-50 sec", "20 sec", "50 sec"],
    rows: [["", "2", "3", "4"],
           ["WOD", "skill- 6 min\nkick up\nhead stand\n\n12 emom \n1# 30-50 sec Hand Stand On Wall- facing\n2# 16-20 Shoulder taps on wall or box/ walking 10-5 m\n3# 20 sec hollow hold 20 sec hollow rock 20 sec single v-ups",
            "3 min amrap, 1 min rest x4 (2 sets)\n1# 20/15 cal machine\nmax double hang DB snatch\n\n2# 20/15 T2B/ 20 V UPS\n15 squat jump\nmax wall walk/ push up\n\n",
            "3 min work, 1 min rest x4\n1# a\n2# b"]] },
  { name: "warmup_two_clocks_2026_12_07",
    note: "Noam 2026-12-07: 'build two clocks in today's warm-up'. Her WOD 1: '3 min s.ux1' / '2 sets' / '10 cuban press' / '20 sec hollow hold' / '20 sec Planch Step 1'. Was NO clock: the lead '3 min s.ux1' was refused because 'x1' read as an interval spec. Now a trailing ×1 is 'once' → '3′ s.u'; and the '2 sets' block under a lead clock gets ONE count-up For Time over the sets (Noam's choice; no cap written, none invented). Column 2 is the verbatim cell; 3 is the negative control: '2 sets' alone stays clockless; 4: '3 min run x10' is still a spec, not a lead.",
    expectTimers: ["3′ s.u", "2 sets · For Time"],
    expectTimerOrder: [["3′ s.u", "2 sets · For Time"]],
    forbidTimers: ["3′ run x10"],
    ignoreFacts: ["20 sec", "3 min"],
    rows: [["", "1", "2", "3"],
           ["WOD", "3 min s.ux1\n2 sets\n10 cuban press\n20 sec hollow hold\n20 sec Planch Step 1\n", "2 sets\n10 cuban press\n20 sec hollow hold", "3 min run x10"]] },
  // ⚠️ The coach's board, 27.8.2026. A capped For Time followed by a CASHOUT.
  // Three complaints in one screenshot: the ladder "30 -20 -10" bolds only the 30,
  // the cashout carries no badge at all, and the clock covers only the capped part.
  { name: "cashout_after_cap",
    note: "capped For Time + CASHOUT. Noam 2026-08-27: the TC covers the WHOLE piece — ladder first, then the cashout — so this must stay exactly ONE clock. The CASHOUT badge is a stage divider inside that one capped block, never a second timer. (See BADGE_CHECKS for the badge itself.)",
    expectTimers: ["TC 13′ · For Time"],
    rows: [["", "part 3"], ["מטקון", "FOR TIME:\n30 -20 -10\ns2oh\nbox jump\nrx : 40 /30\nRX+ 50/35\n13 min tc\ncashout -\n40 hanging leg raises\n20 biceps curl"]] },
  // ⚠️ The coach's board, 3.9.2026, column "2" (her WOD categories are numbered
  // 1/2/3 — "לוח 2"). A deadlift wave numbered with BARE numbers: set 1 written
  // "1.5 REPS" (period, NO space) and sets 2-4 with "-". The tight period made
  // "1.5" read as a decimal, so the line got NO leading highlight while its three
  // siblings were amber. The wave must also stay ONE clock (the EVERY 2:30 ×4).
  { name: "set_wave_bare_numbers",
    expectTimers: ["2:30 ×4"],
    note: "bare-numbered deadlift wave, set 1 written tight ('1.5 REPS-'). Badge fix guarded by BADGE_CHECKS 'setnum' + the sibling-consistency group; here the guard is that the wave text spawns no extra clock.",
    rows: [["", "2"], ["כוח", "DEADLIFT:\nEVERY 2:30X 4 sets\n1.5 REPS- 70-75%\n2- 4 REPS- 77-80%\n3- 3 REPS- 82-85%\n4- MAX REPS 70 %"]] },
  // ── Decimal durations (2026-09-03). The coach writes halves; every lexer
  // read the number with a bare \d+, so the fraction was dropped or the line
  // was missed outright. Each fixture below FAILED before the fix, differently.
  { name: "decimal_amrap",
    note: "'AMRAP 2.5 min' measured AMRAP 2′ — the half was silently truncated, so the class got 30 seconds less than the coach wrote. A wrong VALUE, the hardest kind to notice: the clock looks perfectly normal.",
    expectTimers: ["AMRAP 2:30"],
    forbidTimers: ["AMRAP 2′", "AMRAP 5′"],
    rows: [["", "WOD"], ["מטקון", "AMRAP 2.5 min\n10 burpees\n10 wall balls"]] },
  { name: "decimal_interval_rest",
    note: "'3 min run / 2.5 min rest ×5' lost its interval clock ENTIRELY and fell back to a ghost '3′ run' count-up. Two separate blind spots had to line up: parseDur could not read '2.5 min', and restPairRe — the guard that tells the block-duration rule 'this cell is the WORK half of an interval, stand down' — could not see a decimal rest either, so the ghost won the slot. Locked with the integer sibling in activity_interval.",
    expectTimers: ["3′/2:30 ×5"],
    forbidTimers: ["3′ run", "3′/5′ ×5"],
    rows: [["", "CARDIO"], ["ריצה", "5 sets\n3 min run\n2.5 min rest"]] },
  { name: "decimal_time_cap",
    note: "'7.5 min tc' produced NO CAP AT ALL — capSecondsFromLine's number-first pattern needed the digits to run straight into 'min', and the '.' broke it. The block ran as an UNCAPPED For Time: nothing on screen looked wrong, which is exactly the silent-miss shape PARSER.md's fact channel exists for.",
    expectTimers: ["TC 7:30 · For Time"],
    forbidTimers: ["For Time", "TC 7′ · For Time"],
    rows: [["", "WOD"], ["מטקון", "FOR TIME:\n21-15-9\nthrusters\npull ups\n7.5 min tc"]] },
  // ── …and the guard on the other side of the same coin (Noam 2026-09-03):
  // "רק תשים לב שמדובר בציון דקות ולא 2 נקודה וסעיף 5".
  { name: "set_numbering_is_not_a_duration",
    note: "Noam's guard, the counterpart of SET_NUM_TIGHT_RE: '1.5 REPS' is SET 1 · 5 REPS — never a minute and a half. This cell writes a whole wave and NOT ONE timing word, so the only correct answer is an EMPTY timer list; the golden is what asserts it. A decimal may become a duration ONLY where a time unit or a format keyword is bound to it (min · sec · AMRAP · EMOM · t.c · work · rest · on · off · M:SS). If a future widening ever accepts a bare number, this fixture is the one that fails.",
    expectTimers: [],
    rows: [["", "2"], ["כוח", "DEADLIFT:\n1.5 REPS- 70-75%\n2- 4 REPS- 77-80%\n3- 3 REPS- 82-85%\n4- MAX REPS 70 %"]] },
  { name: "amrap_simple", note: "single AMRAP → one countdown timer",
    rows: [["", "אימון"], ["מטקון", "AMRAP 12\n10 Cal Row\n10 Burpees\n15 Wall Balls"]] },
  { name: "emom_fortime_columns", note: "two columns (WOD/CARDIO), each its own timer",
    rows: [["", "WOD", "CARDIO"], ["גוף", "EMOM 10\n15 KB Swings", "For Time\n21-15-9\nThrusters\nPull-ups"]] },
  { name: "multipart_parts", note: "part-column layout → per-part timer buttons",
    rows: [["", "part 1", "part 2", "part 3"], ["סבב", "3 sets\n10 Deadlift\n10 Box Jump", "AMRAP 8\n5 Pull-ups\n10 Push-ups", "Tabata\n20/10 ×8\nHollow Hold"]] },
  { name: "chained_amrap", note: "chained AMRAPs+rest → interval/tabata chained timer",
    rows: [["", "WOD"], ["מטקון", "AMRAP 10\n10 Wall Balls\n10 T2B\nrest 2:00\nAMRAP 10\n10 Wall Balls\n10 T2B\nrest 2:00\nAMRAP 10\n10 Wall Balls\n10 T2B"]] },
  { name: "activity_interval", note: "coach interval style '3 min run / 1 min rest ×5'. ⚠️ Until 2026-08-08 this fixture's golden was an EMPTY timer list — detectActivityInterval was reachable only from inside extractTimerConfigs' part-split loop, so a plain cell with no 'part N' headers never reached it. The fixture named after the detector was silently asserting that the detector does nothing, because a golden captures whatever the code does, not what the fixture MEANS. The unexplained-facts property test flagged it on its first run ('3 min, 1 min written, no timer'). expectTimers now states the intent directly so a golden can never quietly re-empty it.",
    expectTimers: ["3′/1′ ×5"],
    rows: [["", "CARDIO"], ["ריצה", "5 sets\n3 min run\n1 min rest"]] },
  { name: "long_section_widows", note: "long single section → newspaper column split + widow guards",
    rows: [["", "WOD"], ["חימום", "Warm up\n1. 10 Hip 90-90\n2. 10 Arm Circles\n3. 10 Air Squats\n4. 10 Inchworm\n5. 10 Scap Pull-ups\nA. 3 sets of:\n10 Goblet Squat\n10 Ring Row\n10 Push-up\nB. 3 sets of:\n8 Deadlift\n8 Strict Press\nAMRAP 15\n5 Pull-ups\n10 Push-ups\n15 Air Squats"]] },
  { name: "station_labels_with_keywords", note: "A. group + A1/A2. stations keep teal badge even when the line mentions Metcon/For Time. ── 2026-11-22, Noam (roadmap Q6, page q5: 'פה לא צריך X'): 'A. Deadlift Prog-8 min' IS a clock — a length beside a block name needs no x. Until then the 8 was read as an estimate and kept clockless (ignoreFacts).",
    expectTimers: ["8′ A. Deadlift Prog"],
    rows: [["", "WOD"], ["כוח", "A. Deadlift Prog-8 min\n2 sets of 4 reps\nA1 Lift Drop Reset (For Strength)\n80%\nA2. T&GO (For Metcon)\n85%\ntempo deadlift\n(31x1)\n2 sets of 5 reps\n70%"]] },
  { name: "superset_group_cohesion", note: "A. group + A1/A2 superset + inline @load: '@75%' stays on its line (not split), and the group is not torn across columns (see LAYOUT pass)",
    rows: [[" b", "", "1", "2", "3", "בטיחות/דגשים"],
           ["", "WOD", "warm up : 2 sets\n30 sec work, 10 rest\n1# pull apart\n2# push up to down dog\n3# מקל", "A. Bench press\nA1 - Teach Bar Movment\n\nA2 Benchpress -\n4 sets\nx 6 reps @75%\nrest 1:30-2 min", "", ""]] },
  { name: "set_wave_lift", note: "per-set lift wave ('Set 1: 5 Reps' + '70% 1RM' …) → each Set gets the cyan SET badge (see BADGE_CHECKS); the wave text must NOT trigger a false timer",
    rows: [["", "כוח", "CARDIO"],
           ["", "Back squat:\nSet 1: 5 Reps\n70% 1RM\nSet 2: 3 Reps\n80% 1RM\nSet 3: 1 Rep\n90%+ 1RM (Heavy single for the day)\nSet 4: 3 Reps\n75% 1RM (Back-off set)\nSet 5: 5 Reps\n85% 1RM (Back-off set)", "20 min easy row"]] },
  { name: "partner_team_wod", note: "team-WOD partner stations written mixed ('1 partner: …' number-first + 'partner 2:/3:' word-first) → all get the cyan PARTNER badge (see BADGE_CHECKS); must NOT trigger a false timer",
    rows: [["", "CARDIO", "כוח"],
           ["", "Warm up- skill row:\nand then teams of 3:\n1 partner: 12 cal\npartner 2: max reps:\n10 push up\n20 air squat\n30 bicycel crunch\npartner 3: plank hold", "rest as needed"]] },
  { name: "e2mom_rotation", note: "coach's 'e2momx' (dangling x) + '3 sets (18 min total)' over 3 stations → E2MOM ×9 (18′): 2-min interval, total from the written 18, NOT the 10-min default",
    rows: [["", "WOD"],
           ["", "e2momx\n3 sets (18 min total)\n1# 24 db's Alternating Lunges in Place\n2# 15 db's push press\n3# 18/14 Calorie Row"]] },
  { name: "every_rotation_stations", note: "'EVERY 2:30' + '3 sets - 30 min total' over 4 stations → Every 2:30 ×12 (30′). One interval = ONE STATION, so 3 sets × 4 stations = 12 intervals — NOT the 3 the old code read straight off '3 sets'",
    rows: [["", "CARDIO"],
           ["", "EVERY 2:30:\n1# 400 run\n2# amrap:\n2-4-6-8-10.....\nhalf burpee\npush up\n3# 400-500 row\n4# 2-4-6-8-10.....\njumping lunge\nburpee box jump\n3 sets - 30 min total"]] },
  { name: "evey_typo_explicit_rounds", note: "the coach's real sheet (2026-07-14, verbatim): 'PART1: EVEY 2:00 X3' — 'EVEY' is a typo for EVERY (missing r) and used to match nothing at all → NO timer button on the TV. Also locks the deliberate asymmetry the coach confirmed: an explicit ×N in the header is the LITERAL interval count and is NOT multiplied by the 1#/2# stations → Every 2:00 ×3 (6′). (Only a separate 'N sets' line multiplies by stations — see every_rotation_stations.) Unifying the two paths made this a 12′ clock and was wrong.",
    rows: [["", "כוח", "WOD"],
           ["", "Strength:\nskill- 6-7 min", "PART1: EVEY 2:00 X3\n1# 10-8 strict pull up- Can Use band /Ring Rows\n2#. 10-8 St Dips / ring dips"]] },
  { name: "every_xN_is_total_minutes_2026_12_17", note: "the coach's real CARDIO cell (2026-12-17, verbatim): 'every 2:00 minx 36 (3 sets)' over six stations 1#–6#. NO clock on the TV: minXmRe read '00 min x 36' (the 00 after the colon), rejected it, and its consume() hid the line from the every readers; the glued 'minx' also broke everyExpRe. And 36 is the block's MINUTES (6 stations × 3 sets × 2′ = 36′), not 36 intervals: Noam (17.12): a class is 60′ with every unit together, so a 72′ unit cannot be. Rule (xNAsTotalSec): a bare ×N whose literal reading runs past a class becomes N minutes when that is a whole number of intervals; otherwise no automatic clock. Short ×N stays literal — evey_typo_explicit_rounds (6′) is untouched.",
    expectTimers: ["Every 2:00 ×18 (36′)"],
    forbidTimers: ["Every 2:00 ×36 (72′)"],
    rows: [["", "1", "2"],
           ["CARDIO", "amrap: 5\n1 min s.u\n8 s. run", "every 2:00 minx 36 (3 sets)\n1# run 300 m\n2# max burpee to plate\n3# 300 m row\n4# max wallball\n5# 200 s.u/100 d.u\n6# max lunges with ball"]] },
  { name: "every_xN_past_a_class_no_whole_total", note: "negative control for every_xN_is_total_minutes_2026_12_17: 'every 3:00 x 25' is 75′ read literally (longer than a 60′ class) and 25′ is not a whole number of 3′ intervals, so neither reading is possible: no automatic clock (never a guess; ⏱＋ is the way out).",
    forbidTimers: ["Every 3:00 ×25 (75′)"],
    ignoreFacts: ["3:00"],
    rows: [["", "WOD"],
           ["", "every 3:00 x 25\n10 cal row\n10 burpee"]] },
  { name: "emom_merged_station", note: "coach merges two stations into one line — 'E2MOM\\n3 sets' over stations 1#, 2+3#, 4#. A merged '2+3#' is TWO stations, so 3 sets × 4 stations = 12 intervals (E2MOM ×12, 24′), NOT the ×6 the old line-counting read (it missed '2+3#' entirely). Guards: stationCount() counts digit-groups not lines (~2567) + the merged label gets the orange rep highlight (~4628) + counts as a clean-break station (~4764). Bug from the 2026-07-15 EMOM 25 board where '2+3# 200-150 M RUN' stayed white.",
    rows: [["", "WOD"],
           ["", "E2MOM\n3 sets\n1# 24 db's Alternating Lunges in Place\n2+3# 15 db's push press\n4# 18/14 Calorie Row"]] },
  { name: "hashfirst_stations_rounds", note: "coach's real sheet (2026-07-19, verbatim): 'Every 1:30 x 3 sets (6 Rounds)' over HASH-FIRST stations '#1'/'#2'. Two bugs: (1) '#1'/'#2' (hash-first) were invisible to every station regex — only number-first '1#'/'2#' matched — so they got no orange badge and weren't clean break points (see BADGE_CHECKS '#1'/'#2'). (2) The header ×3 is a literal EMOM count, but the coach also spelled out '(6 Rounds)' = 3 sets × 2 stations, so the clock must be 1:30 ×6 (9′), not the 4:30 the literal ×3 gave. Fix: an explicit parenthetical '(N Rounds)' is a written total that overrides the derived count (like '(N min total)' already did), WITHOUT touching the ×N/stations asymmetry the evey_typo fixture locks.",
    rows: [["", "WOD"],
           ["", "Every 1:30 x 3 sets (6 Rounds)\n#1\n5-7 Strict HSPU\nThen Max Handstand Hold in the remaining time\n#2\n12 Pike Leg Lifts\nThen Max Tuck Hold / L-Hold in the remaining time"]] },
  { name: "xsets_written_total_beats_xN", note: "2026-08-20 (Noam, from the gym TV). The SISTER of cardio_written_total_beats_xN, on the other interval path. 'every M:SS x N sets' is claimed by mmssXmRe, which runs BEFORE the every-matchers and consume()s the span — so everyExpRe, the path that has always honoured a written total, never sees the line. mmssXmRe had only two precedence tiers ('(N Rounds)' then the header ×N) and no writtenTotalMin() at all, so a coach writing '(30 min total)' got a clock of ONE THIRD her block and nothing anywhere said so. The hashfirst_stations_rounds note above already asserted this equivalence — '(N Rounds) … (like (N min total) already did)' — while it was false on this exact path; that claim is now true. Numbers chosen so the written total is the ONLY source that can produce them: 20 min ÷ 2:00 = 10 intervals, which is neither the literal ×3 nor the 3 sets × 2 stations = 6 the rotation math would give. Both wrong readings are locked out by forbidTimers. ⚠️ This fixture deliberately says NOTHING about what 'x N sets' means when NO total is written — that is the coach's call (TIMER_ROADMAP §1), and evey_typo_explicit_rounds still locks the literal reading byte-for-byte.",
    expectTimers: ["2:00 ×10"],
    forbidTimers: ["2:00 ×3", "2:00 ×6", "Every 2:00 ×3 (6′)"],
    rows: [["", "WOD"],
           ["", "every 2:00 x 3 sets (20 min total)\n1# 12 cal row\n2# 10 push up"]] },
  { name: "three_column_block_timers", note: "coach's real sheet (2026-07-26): a part with THREE columns, each its own time-defined block → THREE cyclable timers (⏱↻ runs them 8′ → TC 16′ → E2MOM 18′). (1) 'Strength:' column LEADS with a bare '8 min leg and lat activation' — no AMRAP/EMOM/'work' keyword → leading standalone block duration = 8′ count-up. (2) the middle column's time cap is its HEADER ('16 min tc'), which cell.lines never saw → extractTimerConfigs now scans the header for the cap → TC 16′ fortime. (3) 'B Accsesories:' E2MOM X 9 → E2MOM ×9 (18′) — already worked, must keep working ('(3 rounds from each)' must NOT be read as a written '(3 Rounds)' total — text after the number blocks that regex). The '40-60 sec Plank' RANGE deliberately yields no timer (picking 40 or 60 would be an invented value).",
    expectTimers: ["8′ leg and lat activation", "TC 16′", "E2MOM ×9 (18′)"],
    rows: [["", "Strength:", "16 min tc", "B Accsesories:"],
           ["", "8 min leg and lat activation", "5 sets of 4 reps of 1.5 front squat\n65-70%", "E2MOM X 9 (3 rounds from each)\n1- 10-12 Weighted GHD Sit ups\n2- 10-12 Back Extension\n3- 40-60 sec Plank"]] },
  { name: "fortime_pacing_cap_columns", note: "coach's real sheet (2026-07-27): ONE part in TWO columns. Col 1 (header 'for time:') is the work — '3000 m run' + a bare 'every 4:00' pacing line + 3 exercises; col 2 is the scaling ('rx+ 4000 m run') and the cap ('t.c 35'). Locks two fixes: (1) the bare 'every 4:00' has NO written count/total/sets and NO 1#/#1 stations — the old exercise-line fallback invented 'Every 4:00 ×4 (16′)' by reading the for-time list (incl. the 3000m run) as 4 stations; now nothing-written + a part cap = pacing UNDER the cap → Every 4:00 (TC 35′): emom iv=240 with totalSeconds=2100 (the 35′ cap), final partial interval expected. (2) the 't.c 35' lives in the OTHER column, alone in a pure-notes cell (rx+ line, *goal line, cap) — partCapHints recognizes it as an ORPHAN cap and, since col 1 is the single capless work block, threads it into col 1 ONLY (not a blanket every-cell spray). Col 2 still yields its own local TC 35′ fortime from that same written cap (same clock, still cycle-reachable). The ×N-vs-'N sets'×stations asymmetry (evey_typo_explicit_rounds / hashfirst_stations_rounds) is deliberately untouched by this: anything WRITTEN still resolves exactly as before.",
    expectTimers: ["Every 4:00 (TC 35′)", "TC 35′"],
    rows: [["", "for time:", ""],
           ["", "3000 m run\nevery 4:00\n5 burpee\n8 push up\n20 d.u", "rx+ 4000 m run\n*המטרה לסיים במינימום סטים\nt.c 35"]] },
  { name: "cap_no_leak_two_work_blocks", note: "cap-LEAK guard (2026-07-27, coach-flagged): a part with TWO independent work blocks, each with its OWN timing. 'Strength:' carries its own 'front squat / 10 min tc / 4 sets…' — the cap belongs to Strength ONLY. 'B Accessories: for time' is a SEPARATE block with NO cap. The old scan applied the first cap it found to EVERY cell → Accessories wrongly read 'For Time (TC 10′)'. partCapHints fixes this: the 10-min cap's own cell ('Strength') has real work content (not a pure-notes cell) → it is NOT an orphan cap → it never propagates. Strength keeps its local TC 10′; Accessories stays a bare 'For Time'. forbidTimers locks the leak shut. ── 2026-08-11: the leaked label is now spelled 'TC 10′ · For Time' (the cap LEADS the label — see the time-first note in detectTimers). The forbid entry was updated with it. This matters more than it looks: a forbidTimers string the code can no longer emit passes vacuously, so the guard would have gone dead the moment the label format changed while still reading like it guards.",
    expectTimers: ["TC 10′", "For Time"],
    forbidTimers: ["TC 10′ · For Time", "For Time (TC 10′)"],
    rows: [["", "Strength:", "B Accessories:"],
           ["", "front squat\n10 min tc\n4 sets of 4 reps of 1.5 front squat", "for time:\n50 burpees\n50 pull ups"]] },
  { name: "cap_local_fortime_plus_amrap", note: "cap-LEAK guard, sibling case (2026-07-27): a For-Time block writes its OWN cap IN ITS OWN cell ('for time: / 21-15-9 thrusters / t.c 8') next to a separate 'amrap 5:' block. The t.c 8 sits in a cell with real work content → not an orphan → stays local ('TC 8′ · For Time'); it must NOT bleed onto the AMRAP. AMRAP keeps its own 5′. Confirms the fix leaves same-cell caps untouched while blocking cross-cell leaks. ── 2026-08-11: label re-spelled cap-first (time-first note in detectTimers); the old '(TC 8′)' parenthetical is kept in forbidTimers so a revert to the truncation-prone wording fails loudly.",
    expectTimers: ["TC 8′ · For Time", "AMRAP 5′"],
    forbidTimers: ["AMRAP 5′ (TC 8′)", "AMRAP (TC 8′)", "For Time (TC 8′)"],
    rows: [["", "Metcon:", "Finisher:"],
           ["", "for time:\n21-15-9 thrusters\nt.c 8", "amrap 5:\nmax cal bike"]] },
  { name: "minutes_on_off_intervals", note: "coach's real sheet (2026-08-03, VERBATIM from getWorkoutSheet — 3 columns, headers '1'/'2'/'3'): the Metcon cell leads with 'Metcon:' and then '4 min on 1 min off x 4' over 4 numbered stations → NO timer at all on the gym TV. Two work/rest patterns already existed and the coach wrote the gap between them: the timeline pattern (~2620) accepts MINUTE units but only the literal words work/rest; the regex fallback (~2944) accepts on/off but only SECONDS ('30 sec on 10 sec off'). 'min' + 'on/off' matched neither. Nor did anything else fire: no AMRAP/EMOM/every/tabata/for-time keyword, no t.c cap, and the 'leading standalone block duration' fallback needs the FIRST content line to lead with 'N min' — here it is 'Metcon:', so even the (wrong) 4-minute count-up never appeared. Total silent loss of the clock, same shape as the EVEY typo. Fix: the fallback's unit group now accepts min/minutes/m as well as sec/seconds/s INDEPENDENTLY on each side, converts to seconds, and labels via fmtDur → '4′/1′ ×4'. The written 'x 4' is the round count: 4×(4+1) = 20′. Col 1 locks the SECOND bug on the same board: it reads 'warm up tabata' + '3 sets of 30 seconds on 10 seconds off pause squat'. The bare 'tabata' keyword used to fire FIRST with the classic 20/10 ×8 default, and the custom-interval block was then skipped by the `!results.some(type==='tabata')` guard — so the GUESSED 20/10 ×8 replaced her WRITTEN 30/10 ×3 (a live no-invented-timer-values violation). The keyword default is now a LAST resort, after the custom/single-line/chained paths; when she did write values the keyword only NAMES the block → 'Tabata 30″/10″ ×3'. `forbidTimers: ['Tabata']` locks the bare default out of this sheet. The ×3 comes from a narrow 'N sets OF <the work/rest spec>' rule that only fires when the count sits on the SAME LINE as the interval — a bare 'N sets' on its own line above a station list stays ROTATION semantics (sets × stations), untouched: superset_group_cohesion still yields 30″/10″ ×3 from its station count, not ×2 from its 'warm up : 2 sets' line. THIRD fix on the same cell: '6 min leg mobility' got no clock either, because the leading-standalone-duration rule (a) read the LITERAL first line ('warm up tabata', a zone label) and (b) sat inside the `!chained && results.length === 0` last-resort block, which the pause-squat interval had already filled. Both are positional accidents — '8 min leg and lat activation', the identical shape written on line 1 of its own cell, DOES get its clock (three_column_block_timers). The rule now skips label-only lines (ending ':' or starting 'warm up') and lives OUTSIDE the last-resort guard, so a stage can carry BOTH clocks (⏱↻ cycles 6′ → Tabata 30″/10″ ×3). Its new anti-double-count is the `forbidTimers` entry here: the Metcon line '4 min on 1 min off x 4' ALSO leads with 'N min', and without the interval-spec test (format word / on-off / ×N / a SECOND duration in the remainder) it produced a ghost 4′ count-up beside its correct 4′/1′ ×4.",
    expectTimers: ["4′/1′ ×4", "Tabata 30″/10″ ×3", "6′ leg mobility"],
    forbidTimers: ["Tabata", "4′ on 1 min off x 4"],
    rows: [[" b", "", "1", "2", "3", "בטיחות/דגשים"],
           ["", "WOD",
            "warm up tabata\nwarmup:\n6 min leg mobility \n3 sets of 30 seconds on 10 seconds off pause squat\n\n",
            "Strength: \nback squat \n5 sets of 5 reps @75%\n\n         \n",
            "Metcon:\n4 min on 1 min off x 4\n1. 400 meter run +  max wallballs\n2. 30 t2b+ max sit ups\n3. 20 alternating dumbell snatch + max box jump in remaining time \n4. 30.20 cal row - max burpees in remaining time \n",
            ""]] },
  { name: "cardio_written_total_beats_xN", note: "coach's real CARDIO cell (2026-08-04, VERBATIM from the sheet's column '2'): '4 min work, 1 min rest x2 sets of all (40 min)' over 4 numbered stations. The TV showed '4′/1′ ×2' = a TEN-minute clock on a FORTY-minute block. (Mechanically: parseAppsScriptData splits the coach's line into '…rest x' | '2 sets of all (40 min)', so the single-line-interval block found no ×N on its own line and bailed; the custom work/rest fallback then scanned the whole cell text, found the 'x2' and stopped there — neither path ever looked at the written total.) Her written total is the authority: 40 ÷ (4+1) = 8 rounds (and 'x2 sets of ALL' × 4 stations = 8 too — both readings agree). The rotation paths already implemented 'a written total overrides a written ×N' via the shared writtenTotalMin()/rotationRounds() helpers; those helpers are now hoisted to the top of detectTimers and the single-line block calls the SAME writtenTotalMin() instead of re-deriving the total inline (the two shapes of the same workout must not drift apart). writtenTotalMin() also had to learn the BARE parenthetical '(40 min)' — it previously required the word 'total'. The closing ')' is required immediately after the unit, so the '4 min'/'1 min' of the work/rest pair itself can never be swallowed. forbidTimers locks the old ×2 out. If NO total is written the behaviour is unchanged (×2) — see single_line_interval_no_total.",
    expectTimers: ["×8 · 4′ work / 1′ rest"],
    forbidTimers: ["×2 · 4′ work / 1′ rest"],
    rows: [["", "CARDIO"],
           ["", "4 min work, 1 min rest x2 sets of all (40 min)\n1. 600 m row+\nmax burpee over row machine\n\n2. amrap :\n5 pull up/ring row\n10 push up\n15 air squat\n\n3. 600 run+\nburpee board jump\n\n4. 20 v-ups\n20 alt lunge jump\nmax plank hold"]] },
  { name: "single_line_interval_no_total", note: "the OTHER half of the written-total rule (no-invented-timer-values): the SAME interval line with the '(40 min)' REMOVED must resolve to exactly the written ×2, byte-for-byte as before the fix — a missing value means 'no change', never a guessed default. Locks that widening writtenTotalMin() to the bare '(N min)' form did not turn the absence of a total into an invented one. ⚠️ The label here is the custom work/rest fallback's '4′/1′ ×2', NOT the single-line block's '×2 · …' — because parseAppsScriptData SPLITS the coach's line ('…rest x' | '2 sets of all', via the (?<=letter)(?=\\d+\\s+letter) rule at ~4746), so the single-line block sees no ×N on its own line and bails; the fallback, which scans the whole cell text, is what produced the ×2 on the gym TV. That is precisely why the written-total lookup must ALSO scan the whole cell (writtenTotalMin does) rather than the interval line alone.",
    expectTimers: ["4′/1′ ×2"],
    forbidTimers: ["×2 · 4′ work / 1′ rest", "×8 · 4′ work / 1′ rest"],
    rows: [["", "CARDIO"],
           ["", "4 min work, 1 min rest x2 sets of all\n1. 600 m row+\n2. 600 run+"]] },
  { name: "on_off_written_total_beats_xN", note: "the SIBLING path of cardio_written_total_beats_xN (2026-08-04). The coach writes the identical workout either way — 'work'/'rest' or 'on'/'off' — and the two wordings are parsed by two DIFFERENT blocks: the single-line interval loop (~2680, literal work/rest only) and the custom work/rest fallback (~3007, on/off + work/rest, whole-text scan). The 2026-08-04 fix taught only the single-line block that a WRITTEN TOTAL overrides a written ×N, so '4 min on 1 min off x2 sets of all (40 min)' still resolved to ×2 — a TEN-minute clock on a FORTY-minute block, the exact defect that was just closed for the other wording. PARSER.md carried it as a known sibling gap; this fixture closes it. The fallback now calls the SAME hoisted writtenTotalMin() helper (it does NOT re-derive the total inline — that is the whole point of hoisting it): 40 ÷ (4+1) = 8 → '4′/1′ ×8'. The derived count is subject to the same sanity guards as the single-line path (work ≥5″, rest ≥1″, 2 ≤ rounds ≤ 30, total ≤ 90′); if it fails them the written ×N stands, unchanged. forbidTimers locks the old ×2 out.",
    expectTimers: ["4′/1′ ×8"],
    forbidTimers: ["4′/1′ ×2"],
    rows: [["", "CARDIO"],
           ["", "4 min on 1 min off x2 sets of all (40 min)\n1. 600 m row+\n2. 600 run+"]] },
  { name: "on_off_no_total_unchanged", note: "the no-invented-timer-values half of on_off_written_total_beats_xN: the SAME on/off line with '(40 min)' REMOVED must resolve to exactly the written ×2, byte-for-byte as before the fix. Mirrors single_line_interval_no_total for the on/off wording. This is what locks that consulting writtenTotalMin() in the custom work/rest fallback cannot INVENT a total where the coach wrote none — with no total the derived count is 0, fails the sanity window, and the existing ×N chain (explicit ×N → same-line 'N sets of' → exercise-line heuristic) runs untouched. forbidTimers keeps the ×8 of the positive fixture out.",
    expectTimers: ["4′/1′ ×2"],
    forbidTimers: ["4′/1′ ×8"],
    rows: [["", "CARDIO"],
           ["", "4 min on 1 min off x2 sets of all\n1. 600 m row+\n2. 600 run+"]] },
  { name: "seconds_on_off_unchanged", note: "regression guard for the minutes_on_off fix: the classic seconds form '30 sec on 10 sec off x 8' must keep parsing exactly as before (30″/10″ ×8). Locks that widening the unit group to minutes did not change the seconds path — the old label hardcoded ″, the new one goes through fmtDur, which must still render ″ for sub-minute values.",
    expectTimers: ["30″/10″ ×8"],
    rows: [["", "WOD"],
           ["", "30 sec on 10 sec off x 8\nmax cal bike"]] },
  { name: "invented_rounds_fallback", note: "MEASUREMENT fixture (2026-08-08), not a correctness claim: this is the exact shape that reaches `rounds = exerciseLines.length || 5` — a work/rest interval with NO ×N, NO written total, NO same-line 'N sets of', and NO numbered exercise lines to count. The '5' is a pure guess: nothing the coach wrote says 5. It is the LAST surviving invented value in the pipeline and it violates the no-invented-timer-values rule every other path now obeys. It is NOT deleted, because deleting it blind turns this shape from a ×5 clock into NO clock and nobody knows how many real sheets look like this. This fixture makes the cost of deletion concrete (the harness prints which fixtures depend on the guess) while the live board records real firings to localStorage['wodboard-invented']. When the record says it is unused — or the coach confirms blocks like this should be clockless — delete the `|| 5`, and this fixture's expectTimers becomes forbidTimers. See TIMER_ROADMAP.md §5. ⭐ DELETED 2026-10-30 (Noam: \"never guess anything\"), after her '15 min work, 2 min rest' over A/B blocks became 15′/2′ ×5 — an 85-minute clock on a 32-minute workout. This shape is now clockless (the manual ⏱＋ timer remains); the ×5 is forbidden.",
    expectTimers: [],
    forbidTimers: ["30″/10″ ×5"],
    ignoreFacts: ["30 sec", "10 sec"],
    rows: [["", "WOD"],
           ["", "30 sec on 10 sec off\nmax cal bike"]] },
  { name: "plural_mins_alias", note: "ALIAS-DRIFT guard (2026-08-08, vocabulary consolidation): the time-unit alias was written two ways across the file — 'min(?:utes?)?' (min · minute · minutes) at 18 sites and 'min(?:ute)?s?' (which ALSO accepts the coach's 'mins') at 11. So '4 mins on 1 min off' parsed in some paths and not others, purely by which spelling that path happened to be copied from — the exact half-applied-alias shape that cost the whole clock for 'EVEY' and 'e2momx'. All sites normalized to the permissive union (same for sec(?:onds?)? → sec(?:ond)?s?), so every path now accepts every form she writes. This fixture is the proof the widening is REAL and not just green: the plural 'mins' must produce the same clock the singular does. The 26 pre-existing goldens were byte-for-byte unchanged by the normalization, which is what proves it widened without shifting anything.",
    expectTimers: ["4′/1′ ×4"],
    rows: [["", "CARDIO"],
           ["", "Metcon:\n4 mins on 1 min off x 4\n1. 400 meter run\n2. 30 t2b"]] },
  { name: "exercise_line_filter_drift", note: "DRIFT guard (2026-08-08, vocabulary consolidation): the 'count the exercise lines' heuristic existed TWICE and the copies had already diverged — rotationRounds (~2913) excluded lines leading with 'set'/'round', the custom work/rest fallback's copy (~3286) did NOT. So a bare 'N sets' line counted as an EXERCISE in one path and not the other, inflating the fallback's round count by one per such line. Here '30 sec on 10 sec off' carries no ×N, no same-line 'N sets of' and no written total, so the fallback reaches the exercise-line count. Verified counterfactually on the two filters, not assumed: the drifted one counts ['3 sets','1# wall balls','2# row','3# burpee'] = 4 → 30″/10″ ×4 (a 20-minute clock on a 15-minute block); the unified isExerciseLine counts only the 3 stations → ×3, which is also exactly what the same cell WITHOUT the '3 sets' line resolves to (probed) — the two shapes of one workout now agree. Distinct from superset_group_cohesion, whose 'warm up : 2 sets' does not start with a digit and so never reached this filter at all. forbidTimers locks the old ×4 out.",
    expectTimers: ["30″/10″ ×3"],
    forbidTimers: ["30″/10″ ×4"],
    rows: [["", "WOD"],
           ["", "30 sec on 10 sec off\n3 sets\n1# wall balls\n2# row\n3# burpee"]] },
  { name: "inline_part_header_timing", note: "coach's real CARDIO cell (2026-08-08, VERBATIM from getWorkoutSheet, column '2'): TWO 'part N' blocks inside ONE cell, each with its timing written INLINE on the part header line — 'part 1: t.c 14' and 'part 2: amrap 14'. The TV showed a bare 'For Time' and 'P1 · 12 RFT': BOTH written 14s were gone, and part 2 had no clock at all. Cause: extractTimerConfigs splits the cell on part headers and built each segment as lines.slice(start + 1, end) (~3283) — the part-header LINE ITSELF was excluded, so its inline spec never reached detectTimers. capSecondsFromLine('part 1: t.c 14') returns 840 perfectly well; nothing ever asked it. This is the no-invented-timer-values rule in its mirror form — a value the coach DID write must reach the clock. No fixture covered the in-cell part-split path at all (multipart_parts uses part-named COLUMNS; evey_typo_explicit_rounds has a single 'PART1:' line and takes the partIdx.length < 2 whole-cell branch), which is why it survived. Fix: the remainder after the 'part N:' prefix is prepended to its own segment. The literal 'part N' words are STRIPPED, not passed through, so no regex can read the part NUMBER as minutes/rounds — 'part 2: amrap 14' resolves to AMRAP 14′, never AMRAP 2′. forbidTimers locks both wrong outputs out. ── STAGED, 2026-08-10 (coach): the compound clock added the same day is WRONG for this exact cell, and the reason is inside part 2. 'part 2: amrap 14 / 1000 m run / and then: amrap: / …' is internally STAGED — the 1000 m run carries no clock, so the AMRAP she declared on the header does not begin when part 2 begins; the athletes decide that moment. A whole-cell chain auto-advances rest → AMRAP at a FIXED offset and would start the AMRAP while people are still running. Per-part clocks, started by hand, are the correct answer, so the chain is now suppressed for a staged part and forbidTimers locks it out. The suppression is deliberately narrow — a written sequence-transition marker ('and then' / 'then:' / 'after that' / 'ואז' / 'לאחר מכן') on a line inside a NUMBERED part's own body — not a revert of the compound feature and not a blanket disable: continuous_parts_compound_chain (the same cell minus the two staged lines) still chains byte-for-byte. Both per-part clocks MUST survive: losing a clock is worse than a wrong one, which is why expectTimers still names them. And the capless 'For Time' preamble must NOT come back as the ⏱↻ default now that the compound clock is gone — its suppression trigger widened from 'the compound clock exists' to 'that OR ≥2 numbered parts produced their own clocks' (Noam's call). Verified counterfactually, not assumed: detectTimers(['for time:']) does return {fortime, capSeconds:0, 'For Time'}, so without the widening it would be back at the head of the cycle.",
    // ── 2026-08-11, Noam: the part duration is the part's TOTAL BUDGET ──
    // Third reading of this one cell in four days, and the first that the coach's
    // own objection does not contradict. Additively it is 14 + 2 + 14 = 30′
    // (2026-08-08); un-chained it was two hand-started clocks (2026-08-10); it is
    // actually TWO 14-MINUTE PARTS — part 1 being 12′ of work plus the 2:00 rest
    // written inside it, part 2 being 14′ that covers the 1000 m run AND the
    // AMRAP that follows it. Session = 12 + 2 + 14 = 28′.
    //
    // This RESOLVES the coach's objection rather than reverting it: her complaint
    // was that a chain would start the AMRAP while people were still running.
    // Under this reading the AMRAP is not a phase at all — it is simply what is
    // left of part 2's 14′ once the run is done, so nothing auto-starts mid-part.
    // Her words ("1000 מטר ללא זמן") mean the run has no cap OF ITS OWN, not that
    // it sits outside the clock.
    //
    // Two consequences the assertions below lock:
    //  • The 12 is DERIVED (14 − 2). Both operands are written, same family as
    //    the long-standing "written total ÷ (work+rest)" — see partBudget. The
    //    additive 14′ work phase is now the WRONG answer and is forbidden.
    //  • The staged-part suppression no longer fires here, because part 2's
    //    length IS written on its header and therefore bounds the whole part,
    //    run included. It still fires when a staged part's length is unwritten —
    //    that case moved to `staged_unbounded_part_no_chain`, which is now the
    //    only holder of the `staged-part` branch.
    //
    // `ignoreFacts: ["2:00"]` is GONE, and its absence is the point: the rest is
    // a real phase of the compound clock again, so the unexplained-facts
    // assertion passes on its own. Every written number in the cell now reaches
    // a clock — the state this whole fixture family exists to reach.
    expectTimers: ["TC 12′ → AMRAP 14′ · 2′ rest", "P1 · TC 12′ · 12 RFT", "P2 · AMRAP 14′"],
    forbidTimers: ["TC 14′ → AMRAP 14′ · 2′ rest", "P1 · TC 14′ · 12 RFT",
                   "P1 · 12 RFT (TC 14′)", "P1 · 12 RFT", "AMRAP 2′", "TC 2′", "TC 1′", "For Time"],
    rows: [["", "1", "2"],
           ["CARDIO", "Warm up: \nskill: d.u\n tabata- coach choice",
            "for time:\npart 1: t.c 14\n12 rft:\n6 box jump over\n9 ring row\n12/10 cal row\n\n2:00 rest\n\npart 2: amrap 14\n1000 m run\nand then: amrap:\n20 squat jump\n40 d.u\n20 burpee"]] },
  { name: "continuous_parts_compound_chain", note: "THE CONTROL for inline_part_header_timing (2026-08-10). Byte-for-byte the SAME sheet with exactly TWO lines removed — the untimed '1000 m run' and the 'and then: amrap:' transition. That is the whole difference between the two fixtures, so the pair proves the staging suppression keys on the staged work and on nothing else (not on the part count, not on the preamble, not on the 't.c 14'/'amrap 14' pairing). Here the written schedule IS the running order — cap → 2:00 rest → AMRAP, back to back — so the compound clock is correct and must keep firing exactly as it did on 2026-08-08: one 30:00 start, phases WORK 14:00 → REST 2:00 → WORK 14:00, per-part buttons still behind it in the ⏱↻ cycle. This fixture is also the only remaining holder of the `compound-chain` branch: when the staged cell stopped chaining, that branch's hit count went to ZERO and the coverage assertion would have failed — correctly, because a suppression with no surviving positive case is indistinguishable from a revert. The capless 'For Time' preamble stays suppressed here too (the compound clock exists), unchanged from 2026-08-08.",
    // ── 2026-08-11: what this fixture proves has CHANGED, and honestly so ──
    // It was the A/B control showing the staging suppression keyed on the two
    // staged lines. Under the budget reading those lines no longer change the
    // schedule at all, so this cell and its staged sibling now resolve to the
    // SAME timers — which is precisely the new claim: staging INSIDE a part
    // whose length is written does not affect the session's running order.
    // Its job is now to lock that equivalence (remove the run + "and then" and
    // nothing moves). The staging suppression's own positive case lives in
    // `staged_unbounded_part_no_chain`.
    // Part 1 is 12′ + its 2:00 rest here too — the same text, the same reading.
    expectTimers: ["TC 12′ → AMRAP 14′ · 2′ rest", "P1 · TC 12′ · 12 RFT", "P2 · AMRAP 14′"],
    forbidTimers: ["TC 14′ → AMRAP 14′ · 2′ rest", "P1 · TC 14′ · 12 RFT",
                   "P1 · 12 RFT (TC 14′)", "For Time", "P1 · 12 RFT", "AMRAP 2′", "TC 2′", "TC 1′"],
    rows: [["", "1", "2"],
           ["CARDIO", "Warm up: \nskill: d.u\n tabata- coach choice",
            "for time:\npart 1: t.c 14\n12 rft:\n6 box jump over\n9 ring row\n12/10 cal row\n\n2:00 rest\n\npart 2: amrap 14\n20 squat jump\n40 d.u\n20 burpee"]] },
  { name: "staged_unbounded_part_no_chain", note: "THE surviving positive case for the staged-part suppression (2026-08-11), and the only holder of the `staged-part` branch after the budget reading un-suppressed the coach's real cell. The 2026-08-10 rule blocked the whole-cell chain for ANY part carrying a sequence marker; it is now narrowed to a part whose OWN LENGTH IS NOT WRITTEN. Here part 2's header is a bare 'part 2:' — no duration — and the only duration inside it ('amrap 14') sits AFTER the 'and then:' marker, so it is the length of the SECOND STAGE only. Part 2's true length is run (unknown) + 14, i.e. unknown, and a chain that auto-advances at fixed offsets would start part 2's AMRAP while people are still running — exactly the coach's 2026-08-10 objection, in the shape where it is still valid. The suppression is genuinely LOAD-BEARING here and not incidentally null: without it chainFromTimeline(lines) finds work 840 (t.c 14) / rest 120 / work 840 (amrap 14) — uniform, in range, a perfectly well-formed 'TC 14′ → AMRAP 14′ · 2′ rest' — which forbidTimers now locks out. Contrast with inline_part_header_timing, where the SAME marker does NOT suppress because 'part 2: amrap 14' writes the length on the header and so bounds the whole part, run included. Both per-part clocks must survive (losing a clock is worse than a wrong one), and part 1 still gets the budget treatment — its written 14 contains its own 2:00 rest → TC 12′. The 2:00 is a deliberate non-detection here for the same reason it was in the staged cell before: un-chained, nothing auto-advances through it, and emitting a standalone 2′ rest clock to quiet the assertion would be an invented control surface.",
    expectTimers: ["P1 · TC 12′ · 12 RFT", "P2 · AMRAP 14′"],
    forbidTimers: ["TC 14′ → AMRAP 14′ · 2′ rest", "TC 12′ → AMRAP 14′ · 2′ rest",
                   "P1 · TC 14′ · 12 RFT", "For Time"],
    ignoreFacts: ["2:00"],
    rows: [["", "1", "2"],
           ["CARDIO", "Warm up: \nskill: d.u\n tabata- coach choice",
            "for time:\npart 1: t.c 14\n12 rft:\n6 box jump over\n9 ring row\n12/10 cal row\n\n2:00 rest\n\npart 2:\n1000 m run\nand then: amrap 14\n20 squat jump\n40 d.u\n20 burpee"]] },
  { name: "untimed_lead_then_block_duration", note: "coach's real warm-up cell (2026-08-10, from the gym TV): 'warmup -' / '600 run x 1' / '7 min lat and quad mobilit for front squat' produced NO clock. The 7 min was not missed by the duration lexer — the board PAINTED it, red time-badge and all, because parseLine's isInstruction owns the same `^\\d+\\s*(min|sec|rounds|sets)` pattern. The DETECTOR simply never looked at that line: the leading-block-duration rule read the first content line only, and the untimed '600 run x 1' had taken that slot. Two layers, one pattern, disagreeing about POSITION — the exact silent-loss shape this suite exists to catch, and a fixture of this shape would have caught it years earlier via the unexplained-timing-facts assertion. Widened 2026-08-10 (Noam's call): the slot goes to the first content line that CARRIES a duration, provided every content line before it carries no timing at all. The original intent — 'a leading duration NAMES the block; a mid-list 3 min bike does not' — survives in its honest form, 'nothing timed came first': a block that opens with untimed work is still a block that this duration names. Same family as the staged-part narrowing shipped the same day (untimed work preceding timed work); there it removed a wrong clock, here it restores a missing one. ── THE NEGATIVE CONTROL IS `activity_interval`, and it is not decorative: it FAILED on this change's first run. With untimed lines no longer consuming the slot, her '5 sets / 3 min run / 1 min rest' reached this rule for the first time and emitted a ghost '3′ run' count-up INSTEAD of detectActivityInterval's correct 3′/1′ ×5 — strictly worse than the missing clock the widening set out to fix, and the `activity-fallback` branch went to zero hits. Hence the second anti-double-count: a standalone REST line carrying its own duration means this line is the WORK half of an interval, not a block duration. Deliberately narrow — an on/off spec carrying its OWN durations ('3 sets of 30 sec on 10 sec off') does not claim the line, so leading_duration_behind_labels keeps its 6′ clock. The harness caught this; nothing else would have.",
    expectTimers: ["7′ lat and quad mobilit for front squat"],
    forbidTimers: ["600′ run x 1", "1′ lat and quad mobilit for front squat"],
    rows: [["", "WOD"],
           ["", "warmup -\n600 run x 1\n7 min lat and quad mobilit for front squat"]] },
  { name: "warmup_header_carries_its_duration", note: "coach's real board (2026-08-13, from the gym TV, Noam): part 1 opens with '8 min WARM UP :' and produced NO clock — she wrote the length of the block on the block's own header line and the board ignored it. TWO independent guards had to be crossed, which is why it survived: (1) `isLabelOnly` skipped any line ending in ':' so the scan could reach a duration written BENEATH a label ('warmup:' → '6 min leg mobility'). The trailing ':' is a proxy for 'this line has no content of its own', and the two shapes — 'is a label' and 'carries a duration' — were tested independently, so a line that is BOTH was skipped as if it were empty. `!hasTiming` now settles it: a line carrying timing is never label-only. (2) even with the ':' removed, 'warm up' sat in the leading-duration rule's pace-descriptor blacklist alongside easy/recovery/cool down. A block NAME is not a pace descriptor — 'easy' modifies HOW the work is done, 'WARM UP' says WHICH block this is — so warm up/cool down are out and easy/recovery stay. ── THE REAL LESSON IS WHY NO FIXTURE COULD HAVE CAUGHT THIS. The same blacklist existed a SECOND time, drifted (`warm[\\s-]?up` vs `warm\\s*up|warmup`), inside extractTimingFacts — the shadow channel whose whole purpose is the unexplained-facts assertion, i.e. proving no written duration was dropped. It recorded '8 min WARM UP' as `ignored: \"pace\"`. So a fixture of this exact cell, written any time in the last months, would have PASSED with an empty timer list: the measurement channel carried the very exclusion it was meant to audit, and could not contradict it. Both sites now build from the shared PACE_DESCRIPTOR const, so the audit and the rule cannot disagree again. ── NEGATIVE CONTROL: `set_wave_lift` ('20 min easy row' → still no timer, via `easy`) and `minutes_on_off_intervals` / `leading_duration_behind_labels` (their 'warm up tabata' and 'warmup:' lines carry no duration, so they are still skipped as labels and the 6′ clock beneath still lands). Both pass byte-for-byte. The '20 sec shoulder stretch' deliberately gets no clock of its own — it is one movement inside the eight minutes, not a block.",
    expectTimers: ["8′ WARM UP"],
    forbidTimers: ["8′ WARM UP :", "20″ shoulder stretch"],
    ignoreFacts: ["20 sec"],
    rows: [["", "1"],
           ["", "8 min WARM UP :\n200 m run\n20 S.U/DU\nOHS DB- 5 EACH HAND\n10 סיבובי מקל\n20 sec shoulder stretch"]] },
  { name: "emom_bare_e_shorthand", note: "coach's real board (2026-08-13, from the gym TV, Noam): column B of the snatch part reads 'e 1:30 x 7' over a 3-movement complex @70% and produced NO clock — a 10:30 EMOM lost to one absent token. She abbreviates 'every' to a bare 'e', and the existing shorthand regex required the literal 'mom' after the time ('e 1:30 mom x 8'); `mmssXmRe` could not take it either, since that path demands a trailing 'sets'/'rounds' to keep '5:00 x 3 burpees' out. Same silent-total-loss shape as the EVEY typo: one unrecognised character costs the whole timer, and the DISPLAY layer meanwhile painted '1:30' with its red time badge, so the board looked like it had understood (structural cause #7). The 'mom' is now optional. ⚠️ The bare 'e' deliberately does NOT join EVERY_WORD even though it IS her 'every': EVERY_WORD has a consumer outside detection — the layout layer's isFormatHeader splices it into `\\b(amrap|emom|…)\\b`, where an 'e' alternative matches any stray letter and would turn it into a block boundary, tearing a superset across columns. A bare 'e' is only 'every' when a clock time AND a round count follow it; that anchor is part of the token, which is precisely what the position-free EVERY_WORD cannot express. Unlike the warm-up fixture above, this one WOULD have been caught by the unexplained-facts assertion the day it landed — 1:30 is an unignored duration reaching no clock — it simply never had a fixture. Column A is the coach's verbatim progression text and must stay clockless: its '(2+3+4+5+7)' and '(Start-7)' are set-position notes, not durations or rounds.",
    expectTimers: ["EMOM 1:30 ×7"],
    forbidTimers: ["Every 1:30 ×7 (11′)", "1:30 ×7"],
    rows: [["", "A", "B"],
           ["", "Snatch For Strength\n(4) Standing Row >\nStanting Row to Over Head >\n(2+3+4+5+7) Hang Power Snatch>\n(Start +1+2) לימוד מעברך ברך\n(Start-7) Snatch",
            "e 1:30 x 7\n1 snatch deadlift\n1 hang squat snatch\n1 ohs\n@70%"]] },
  { name: "warmup_trailing_x_duration", note: "coach's real sheet (2026-08-21, VERBATIM from getWorkoutSheet, WOD column '1'): the warm-up opens 'WARM UP x 6 min' and produced NO clock — the TV showed the four movements with no timer at all. This is the SAME rule as warmup_header_carries_its_duration ('8 min WARM UP :'), which passes, and the same block, written by the same coach, in the same column of the same sheet — the only difference is that she put the number AFTER the name instead of before it. The leading-duration detector requires the duration at line START (`^(\\d+)\\s*min\\s+(.+)$`), an anchor chosen to keep '20 ring rows' and 'rest 3 min' out, and word order was never the thing it meant to test. So the block duration now has TWO accepted shapes, leading and trailing-behind-an-x, sharing ONE set of guards. ⚠️ The trailing form is the narrower of the two on purpose: it REQUIRES the 'x', preceded by whitespace, and an activity ending in a non-digit. Drop the 'x' and 'A. Deadlift Prog-8 min' (station_labels_with_keywords, ignoreFacts) claims a clock the coach does not want — that is the load-bearing half. Drop the non-digit and the sets×duration spec '3 x 6 min' — a line the interval detectors own — claims one too. The whitespace-before-x keeps the x a standalone MULTIPLIER token rather than a word's last letter, the shape her real 'e2momx' shorthand (e2mom_rotation) would otherwise collide with; verified counterfactually, actIsIntervalSpec rejects that particular string as well, so it is a second independent guard and not the only one. All of these were checked against the built page, not assumed: 'A. Deadlift Prog-8 min' → [], '3 x 6 min' → [], '4 sets x 6 min' → [], '20 min easy row' → [] (pace descriptor intact), 'Row x 6 min' → ['6′ Row']. forbidTimers locks out the two wrong readings that were available here: reading the trailing 'min' as an AMRAP, and leaving the dangling 'x' in the printed label. The '10 m Walking Lunges' is METRES and must stay clockless — the exact ambiguity UNIT_STRICT exists for.",
    expectTimers: ["6′ WARM UP"],
    forbidTimers: ["AMRAP 6′", "6′ WARM UP x", "WARM UP x 6′", "10′ m Walking Lunges"],
    rows: [["", "1"],
           ["", "WARM UP x 6 min\n10 CAL Row/Bike\n10 Push Press DBs easy\n10 m Walking Lunges \n7 Inchworm"]] },
  { name: "station_amrap_nested_in_rotation", note: "coach's real sheet (2026-08-21, VERBATIM, CARDIO column '2'): 'every 2:30 x4 sets (10 min each)' over three stations, one of which is '2# amrap 2'. BOTH clocks were detected, both correctly labelled and correctly timed — and the board still gave the wrong instruction, because the AMRAP came FIRST: ⏱↻ opened on 'AMRAP 2′ (1/2)' and the docked bar offered the nested station clock as the block's default, when the 2:30 is what starts and the AMRAP only begins once the athletes reach station 2. The cause was pure source order — the AMRAP scan is written ABOVE the rotation scan inside detectTimers — so a station's own clock always outran the block's. blockClocksFirst is a stable partition (block-scoped first) keyed on whether the AMRAP was declared on a STATION line; it REORDERS and never drops, so the AMRAP is still one ⏱↻ press away (losing a clock is worse than a wrong one). ⚠️ THIS IS WHY expectTimerOrder EXISTS. Presence assertions are blind to this bug by construction: expectTimers passed on the broken code, and forbidTimers had nothing to forbid — every label was right. Index 0 is the board's default clock, so order is part of the contract and needs an assertion of its own instead of living implicitly in the golden, where --update would have baked the wrong order in without a word. ── NEGATIVE CONTROL inside this same fixture: 'ואז עוברים' carries the STAGE_MARKER_RE token 'ואז', and it must NOT suppress anything here — the staged-part rule is scoped to a NUMBERED part's body and this cell has no 'part N' headers at all. Also locks the '(10 min each)' reading. ── 22.11.2026, THE COACH (page q5, this very cell's shape): 'x 4 sets' over three stations is 4 sets AT EACH station, 12 × 2:30 = 30′ — one clock, not a 10′ clock started three times (Noam's 21.8 reading, now superseded). '(10 min each)' is the per-station length, 4 × 2:30 (stationSeconds explains it to the fact channel). Only the word SETS after the ×N multiplies: a bare header ×N stays literal (evey_typo_explicit_rounds, coach 14.7).",
    expectTimers: ["2:30 ×12", "AMRAP 2′"],
    forbidTimers: ["2:30 ×4"],
    expectTimerOrder: [["2:30 ×12", "AMRAP 2′"]],
    rows: [["", "2"],
           ["", "every 2:30 x4 sets (10 min each)\n1# 12 cal+\nmax burpee over row\n\n2# amrap 2\n30 d.u\n20 box jump/step up)\n10 push up\n\n3# 300-400 m run\n\n*נשארים בכל תחנה ארבע סטים\nואז עוברים"]] },
  { name: "interval_blocks_chain_keeps_intervals",
    note: "coach's real sheet (2026-08-31, VERBATIM, WOD column '2' — 'Endurance Day'): two 'every 3:00 x5 sets' blocks around a written '3:00 rest'. Noam: it is ONE continuous 33′ piece — 5×3:00, a 3:00 rest, 5×3:00 — not two clocks. TWO separate defects in one cell. (1) The chain never fired at all: lineSplitRe's concat repair cuts 'every 3:00 x5 sets' into 'every 3:00 x' | '5 sets' (the 'x' is a letter, '5 sets' is digits-space-letters), and buildWorkoutTimeline is the one LINE-scoped consumer of that spec — so the ×N never reached its own matcher, the timeline held zero work phases, and the board showed two 15′ clocks with the written 3:00 rest on nobody's. Every whole-cell TEXT scan is immune by construction (mmssXmRe's `\\s*` spans the break), which is exactly why it survived: the same family as cardio_written_total_beats_xN. Verified counterfactually, not read — the identical lines UNSPLIT chained immediately. (2) The chain that then fired was still WRONG: the uniform builder flattens each 'every 3:00 ×5' into one 15′ slab, so ten written interval starts vanish — a coach whose block says 'every 3:00' gets no cue on any third minute, worse than the two clocks it replaced. So a work phase now carries the interval the coach WROTE (intervalSeconds) and the chain expands it into that many phases: 11 × 3:00 with the rest sixth, rounds 1..10. Nothing invented — her own numbers regrouped; a work phase with no written interval falls back to the flat chain rather than have a beat guessed for it. forbidTimers locks out BOTH wrong answers: the pre-fix pair of '3:00 ×5' clocks and the flat 'Every ×2 · 15′ work / 3′ rest'. ⚠️ RUNTIME half, invisible to this harness (see test/timer-nav.mjs): the tick's phase-transition sound keyed on the phase TYPE, so back-to-back WORK phases were silent — detection can be perfect here and the clock still say nothing on nine of its ten starts.",
    expectTimers: ["Every 3:00 ×5 · 3′ rest · ×5 (33′)"],
    forbidTimers: ["3:00 ×5", "Every ×2 · 15′ work / 3′ rest"],
    rows: [["", "2"],
           ["", "Endurance Day\nevery 3:00 x5 sets\n300 run\n10 pull up/ring row\n12/10 cal\n\n3:00 rest\n\nevery 3:00x5 sets\n20 wall ball\n10 db snatch\n"]] },
  // ── The minute map (2026-09-09) ──────────────────────────────────────────
  { name: "minute_map_window",
    note: "coach's real WOD cell, VERBATIM from getWorkoutSheet (2026-09-09, column '3'). She declares a repeating five-minute WINDOW ×3 and then assigns the minutes INSIDE it: 1-3 an AMRAP of two movements, 4 a single movement, 5 rest. The board read the two halves independently and neither described the workout — `AMRAP 3′` (the opening line, and index 0, i.e. the ⏱↻ DEFAULT) beside `5′ ×3 (15′ total)`, an EMOM that beeps once every FIVE minutes. So the two transitions the class actually needs called, 3:00 and 4:00 of every window, were silent in BOTH clocks, and whichever one she started was wrong: the first ends at 3:00 of 15, the second never says a word until the set is over. Now ONE `tabata` with an explicit 9-phase schedule (3′ work · 1′ work · 1′ rest) ×3 = 15:00, so every written minute boundary gets its cue and ⏭ הבא can skip a segment. Nothing is inferred: 'min 4:' STATES that the fourth minute begins (a boundary at 3:00), 'min 5:' one at 4:00, and the window closes the last — the opening's written '3 min amrap' only has to AGREE with the first marker, and a cell where it doesn't is left alone. forbidTimers locks out both halves of the old reading. ⚠️ The trailing rest is deliberately NOT popped the way a chain pops its own: it is a written minute of a written 5:00 window, and dropping it would contradict her 'every 5 min x3' = 15:00.",
    expectTimers: ["5′ ×3 · 3′/1′/1′ (15′)"],
    forbidTimers: ["AMRAP 3′", "5′ ×3 (15′ total)", "5′ ×3 · 3′/1′/1′ (14′)"],
    rows: [["", "3"],
           ["WOD", "every 5 min x3 sets\n3 min amrap:\n12 wall ball\n12 alt db snatch\nmin 4:max burpee over db\nmin 5: rest"]] },
  { name: "minute_map_written_range",
    note: "the same shape with the opening written as a RANGE ('min 1-3: amrap') instead of as a leading duration. The range END is a cross-check, not the source of the boundary: minutes 1-3 must end exactly where 'min 4:' says the next segment starts, and a range that disagrees returns null rather than picking a side. Also covers the marker at minute 1 (no separate opening segment) and the '-' separator form.",
    expectTimers: ["5′ ×3 · 3′/1′/1′ (15′)"],
    forbidTimers: ["5′ ×3 (15′ total)", "AMRAP 3′"],
    rows: [["", "3"],
           ["WOD", "every 5:00 x3 sets\nmin 1-3: amrap\n12 wall ball\n12 alt db snatch\nmin 4 - max burpee over db\nmin 5: rest"]] },
  { name: "minute_map_contradiction_left_alone",
    note: "THE NEGATIVE CONTROL, and the one that matters: she writes a FOUR-minute opening ('4 min amrap:') but then marks 'min 4:' — which says the fourth minute is a segment of its own, i.e. the opening is three. Those two statements cannot both be true, and resolving one in favour of the other is exactly the invented value the whole no-invented-timer-values rule exists to forbid. The minute map declines and the cell falls back to whatever the pre-existing detectors make of it — a worse clock, but an honest one, and the contradiction stays visible in her own text where she can fix it. If a future widening ever 'helpfully' picks a side, this fixture is the one that fails.",
    forbidTimers: ["5′ ×3 · 3′/1′/1′ (15′)", "5′ ×3 · 4′/1′ (15′)"],
    expectTimers: ["AMRAP 4′", "5′ ×3 (15′ total)"],
    rows: [["", "3"],
           ["WOD", "every 5 min x3 sets\n4 min amrap:\n12 wall ball\nmin 4:max burpee over db\nmin 5: rest"]] },
  { name: "minute_map_needs_a_separator",
    note: "the other negative control, from the SAME board: her column '2' heads a back-squat block with a bare 'min 12', meaning TWELVE MINUTES — not minute 12 of anything. The marker pattern therefore requires a separator after the number (':' '.' '-' ')'), which is what keeps a unit-first block duration out of the minute map. Without the guard this cell would have claimed a window and produced a schedule out of a number that is not a minute index at all. The ×3 interval clock is unchanged, byte-for-byte with what shipped before the minute map existed.",
    expectTimers: ["5′ ×3 (15′ total)"],
    forbidTimers: ["5′ ×3 · 3′/1′/1′ (15′)"],
    rows: [["", "3"],
           ["WOD", "every 5 min x3 sets\nmin 12\n12 wall ball\n12 alt db snatch"]] },
  // ── A line that is nothing but a duration (2026-09-09) ───────────────────
  { name: "bare_block_duration_then_rest",
    note: "coach's real WOD cell, VERBATIM (2026-09-09, column '2'), the one beside `minute_map_window`: ' min 12' / 'BACK SQUAT: 1 and half' / '4 reps @ 75-80%' / … / 'rest 2:00 min'. Twelve minutes for the squat block and then two minutes rest — and the board put NO clock on ANY of it. Every other duration rule wants the number next to something: an activity ('8 min leg and lat activation'), a format keyword, a multiplier ('WARM UP x 6 min'), the word `work`, a `t.c`. A line that is ONLY a duration matched none of them, and it is the one shape with no second meaning available to it — which is exactly why it is safe where roadmap Q6's 'WARM UP 6 min' is not. Both word orders count, because the order is hers. Noam, 2026-09-09: 'את ה-12 מעל הבק סקווט בחלק השני צריך לעשות כ-for time' + 'ואז 2 דקות מנוחה', and he chose ONE button with an automatic transition over a literal count-up plus a second clock. So the rest written beneath the block belongs to it: 12:00 → beep → 2:00 rest, 14:00 total. ⚠️ The price is the count-up: `fortime` is the only count-up type and a sequence cannot mix directions (TIMER_ROADMAP §5 — a queue engine, not a patch), so the compound form counts the 12 DOWN. That trade is his, made knowingly; see `bare_block_duration_alone` for the shape that does not pay it.",
    expectTimers: ["TC 12′ · 2′ rest (14′)"],
    forbidTimers: ["TC 12′ · For Time", "12′", "2′ rest"],
    rows: [["", "2"],
           ["WOD", " min 12\nBACK SQUAT: 1 and half\n4 reps @ 75-80%\nלשמור על איכות- לא להגיע לכשל\n(גרג)\n\nrest 2:00 min\n"]] },
  { name: "bare_block_duration_alone",
    note: "the same block with NO rest written under it. There is no sequence, so nothing has to be traded for the automatic transition and the block stays a TRUE For Time — count-up, stopping at the 12:00 cap, which is what the coach means by 'for time'. Keeping this pair side by side is the point: the countdown in the sibling fixture is the ENGINE's constraint (one direction per sequence), not a decision about what a block duration means. If a queue engine ever lands, this is the fixture that says what the compound form should have been.",
    expectTimers: ["TC 12′ · For Time"],
    forbidTimers: ["TC 12′ · 2′ rest (14′)", "AMRAP 12′", "12′"],
    rows: [["", "2"],
           ["WOD", "min 12\nBACK SQUAT: 1 and half\n4 reps @ 75-80%"]] },
  { name: "bare_block_duration_is_last_resort",
    note: "NEGATIVE CONTROL 1 — the `results.length === 0` guard. The same bare 'min 12' above a block that already declares its own format: another detector owns this cell, and a count-up beside its AMRAP would be a ghost clock of exactly the kind `station_amrap_nested_in_rotation` and the `alreadyHaveThisLong` guard exist to prevent. The bare-block rule is a last resort BY CONSTRUCTION, and this is what says so.",
    expectTimers: ["2:00 ×5"],
    forbidTimers: ["TC 12′ · For Time", "TC 12′ · 2′ rest (14′)"],
    rows: [["", "2"],
           ["WOD", "min 12\nBACK SQUAT: 1 and half\nevery 2:00 x5 sets\n4 reps @ 75-80%"]] },
  { name: "bare_block_duration_must_lead",
    note: "NEGATIVE CONTROL 2 — the position guard, and the likeliest misfire if anyone ever relaxes it. A bare duration HEADING a block names that block; the same token sitting further down a list is a note about one movement, or a leftover, and claiming it would put a clock on cells all over her sheet. The rule therefore reads the FIRST content line only (pure label lines skipped, via the same `isLabelOnly` the leading-duration rule uses — hoisted 2026-09-09 rather than copied, so 'what counts as a label' cannot drift between the two). Here the squat line comes first, so the '12 min' below it is left alone and the cell is correctly clockless.",
    expectTimers: [],
    forbidTimers: ["TC 12′ · For Time", "12′"],
    ignoreFacts: ["12 min"],
    rows: [["", "2"],
           ["WOD", "BACK SQUAT: 1 and half\n4 reps @ 75-80%\n12 min"]] },
  // ⚠️ The coach's board, 10.9.2026, CARDIO column "1" (VERBATIM). Two defects
  // in one cell, and the second is invisible from a badge check alone.
  { name: "du_is_not_group_d",
    note: "'d.u' is DOUBLE UNDERS — the coach's initials, not group 'D'. The letter+separator group rule read it as group D whose content is 'u', which (1) badged the D, splitting the initials on the TV, and (2) opened a group boundary. Noam 2026-09-10: 'these are specific initials, they need no badge — and this division matters because it changes the layout.' The badge half is locked by BADGE_CHECKS ('d.u' → none, with 'D. Upper body' as the control that a REAL group D still wins); the LAYOUT half is locked in the layout assertions, because the section must render as ONE column — the A group is atomic, so the only break group cohesion allows is the 2-line head beside the 7-line group, i.e. exactly the 'one line beside nine' shape the balance rule exists to prevent. Timer-wise the cell must be untouched: her written 30/20 ×8 still yields its one clock. ⚠️ All THREE of her cells are here on purpose and must not be trimmed: MAX_PER_COL is derived from the whole board's item count (max(8, ceil(total/4)) = 9 here), so dropping a sibling cell lowers the cap, makes the 9 real lines a genuine overflow, and the section legitimately splits again — the assertion would then fail for a reason that has nothing to do with this bug.",
    expectTimers: ["×8 · 30″ work / 20″ rest", "AMRAP 10′"],
    forbidTimers: [],
    // INTENDED miss, cell "2": inside "emom 9:" the "45 sec bike / 45 sec burpee
    // / 45 sec plank" are how much of each MINUTE the athlete works — the minute
    // is the clock, the 45 sec is the prescription inside it. An EMOM that also
    // spawned a 45″ clock would be the bug. Listed rather than left silent so the
    // property test stays armed for every OTHER number in this cell.
    ignoreFacts: ["45 sec"],
    rows: [["", "1", "2", "3"],
           ["CARDIO",
            "\n skill:\nd.u\n\nA - Double unders:\nA1. Ankle mobility\nA2. High vertical jumps\nA3. High rope jumps\nA4. High jumps with double clap\nA5. Double unders practice\n30 sec work/20 sec rest X8 sets\n",
            "9 min work, 1:00 rest\nemom 9:\n1# 100 run\n2# 45 sec bike\n3#  45 sec burpee\n\nafter 9 min:\n1:00 rest\n\nemom 9\n1# 20 squat jump\n2# 40-30 d.u\n3# 45 sec plank\n\n\nafter 9 min:\n1:00 rest\n\n\n",
            "\n10 min amrap\n10 s. run\n10 push up\n250 row\n"]] },
  { name: "notes_below_workout",
    note: "coach 2026-09-22 (email + voice note + photo): 'identify T.C, time cap and RX as part of the NOTES … the workout itself one unit, the weights below or to the side'. Display-only: orderNotesLast() floats each block's note lines (bare cap, leading RX/weights, '*'-note, goal/מטרה, mostly-Hebrew explanation) to the END of that block (block = lines between 'part N' headers), styled .note-line. Cell 1 is her photo verbatim (EMOM 15 over 4 stations + a '*' Hebrew goal). Cell 2 puts RX and t.c in the MIDDLE on purpose, so the move is exercised, and carries the two look-alikes that must STAY exercises: 'row/ run (אפשר לשלב)' (mostly English) and '20 wall ball (rx 9/6)' (rx not leading). Cell 3 is her live Friday sheet: 'Part 2- מחליפים אחרי סיבוב שלם!' is a PART HEADER with Hebrew in it and must stay in place. Timers must be byte-identical to before — the notes move on screen only; detection still reads cell.lines as written. Layout half asserted in the layout pass.",
    // Cell 3's foot cap: 'P2 · TC 35′' until 22.11.2026; the coach then answered
    // (page 3 q3, 'לשני החלקים יחד') that TC 35 bounds BOTH lengthless parts.
    expectTimers: ["EMOM 15′", "TC 20′ · For Time", "TC 35′ · For Time"],
    forbidTimers: ["P2 · TC 35′"],
    rows: [["", "1", "2", "3"],
           ["WOD",
            "emom 15:\n1# 8-10 cal\n2# 7 pull up+ max wall ball\n3# max burpee box jump/burpee box step up\n4# rest\n\n\n*המטרה לצבור כמה שיותר ברפיז! לספור!",
            "for time:\nRX 22.5/15\n1000-800-600-400-200\nrow/ run  (אפשר לשלב)\nt.c 20\n20 wall ball (rx 9/6)\n50 d.u",
            "Part 1\n3 rounds:\n30 Deadlift\n20 Wall Ball\n\nPart 2- מחליפים אחרי סיבוב שלם!\n10 rounds\n20m Shuttle Run\n\nTC: 35 min"]] },
  { name: "leadin_never_ends_column",
    note: "coach's LIVE sheet 2026-09-27, verbatim (both rows). Noam: 'CARDIO stage 1 in center focus is split illogically — because of the SKILL header'. CARDIO '1' has 10 real lines against MAX_PER_COL 8, a GENUINE overflow, so the ≥3-per-side floor dropped to 1 — and group A is atomic, so the only break cohesion allowed was right after 'skill:': one label beside nine lines. Same session, same cause in WOD '2': a legal 3|3 split put 'Part 1 / 3 rounds:' in one column and its three exercises in the next. The lead-in anti-widow ('never strand a header at a column bottom') was DOCUMENTED since 2026-07 and never implemented. Now endsOnLeadIn() rejects any break whose previous column ends on a lead-in (label ending ':', part header, group header, bare 'A1.'); with no legal break the section stays one column and autoFit shrinks. ⚠️ Both rows must stay whole: MAX_PER_COL is per row (max(8, ceil(items/4))) — trimming a cell changes the cap and the reason the split happened. Layout asserted in the layout pass.",
    expectTimers: ["TC 35′ · For Time", "Every 1′ ×8 (8′)", "7′ Double Unders Work"],
    forbidTimers: ["1′/1′ ×2"],
    // CLOSED 2026-09-30: CARDIO '1' ('A1. 2 Rounds Of:' four '1 Min' stations
    // + 'A2. 7 Min Double Unders Work') now yields the 1′ ×8 rotation and the
    // 7′ block (detectStationBlocks — fixture rounds_of_minute_stations holds
    // the cell on its own). The former `ignoreFacts: ["1 Min", "7 Min"]` is
    // gone on purpose: every number she wrote here reaches a clock.
    expectTimerOrder: [["Every 1′ ×8 (8′)", "7′ Double Unders Work"]],
    rows: [["", "1", "2", "3"],
           ["WOD", "warm up: 2 sets\n10/12 cal\n10 deadlift\n10 air squat\n10 thrusters with ball", "🔥 Friday Partner WOD\n\nPart 1\n3 rounds:\n30 Deadlift\n20 Wall Ball\n10 Wall Walk\n\nPart 2- מחליפים אחרי סיבוב שלם!\n10 rounds\n20m Shuttle Run\n20m Farmer Carry\n\nPart 3\n3 rounds\n30 Wall Ball\n20 DB Snatch\n10 Wall Walk\n\nTC: 35 min", ""],
           ["CARDIO", "\n skill:\n\nA - \nJumping Rope :\n\nA1. \n2 Rounds Of:\n1 Min max Single Unders\n1 Min Max Single Unders Alternating legs\n1 Min Single Unders + Cross Over \n1 Min Rest \n\nA2. 7 Min Double Unders Work", "for time:\n1000-800-600-400-200\nrow/ run  (אפשר לשלב)\n20 rower pike ups/ 20 sit ups\n50 d.u\n\n\n\nt.c 35", "cash out: 2-3 sets\n20 biceps curl\n20 skull crushers\n20 db sit\n\n\n\n\n\n"]] },
  // ── 2026-09-30, the coach: "it doesn't always manage to read the clock by
  // itself". The one real-sheet cell in this file that was still clockless.
  { name: "rounds_of_minute_stations",
    note: "coach's live CARDIO '1' (2026-09-27, verbatim cell). '2 Rounds Of:' over four lines that ALL lead with '1 Min' (the last one a rest) is a station rotation — one interval per line, twice round = 8 one-minute intervals, the clock an EMOM already is. Then 'A2. 7 Min Double Unders Work': a station header carrying its own duration names its block, the same rule as '8 min WARM UP :'. Both were silent until now: detectActivityInterval read only the FIRST work line (and its multiplier regex rejected 'Of:'), so the shape fell through, and the leading-duration rule reads the first timed line of the CELL, which belongs to A1. detectStationBlocks — a fallback consulted only when the cell produced nothing. Index 0 must be the rotation (the block's default clock), the 7′ behind it.",
    expectTimers: ["Every 1′ ×8 (8′)", "7′ Double Unders Work"],
    forbidTimers: ["1′/1′ ×2", "1′ max Single Unders"],
    expectTimerOrder: [["Every 1′ ×8 (8′)", "7′ Double Unders Work"]],
    rows: [["", "1"],
           ["CARDIO", "\n skill:\n\nA - \nJumping Rope :\n\nA1. \n2 Rounds Of:\n1 Min max Single Unders\n1 Min Max Single Unders Alternating legs\n1 Min Single Unders + Cross Over \n1 Min Rest \n\nA2. 7 Min Double Unders Work"]] },
  { name: "rounds_of_work_rest_interval",
    note: "NEGATIVE CONTROL for the rotation above, and a small widening of its own: '3 rounds of:' over ONE work line and ONE rest line is the plain work/rest interval detectActivityInterval owns (2′/1′ ×3), not a rotation — a rotation needs ≥ 2 non-rest stations. Before 2026-09-30 this cell got NO clock at all, because the activity multiplier regex accepted '3 rounds' but not '3 rounds of:' — the exact words she writes.",
    expectTimers: ["2′/1′ ×3"],
    forbidTimers: ["Every 2′", "Every 1′", "2′ row"],
    rows: [["", "CARDIO"], ["ריצה", "3 rounds of:\n2 min row\n1 min rest"]] },
  { name: "rounds_of_mixed_stations_no_rotation",
    note: "NEGATIVE CONTROL 2: a 'rounds of:' block whose lines do NOT all carry the same duration ('1 min row' / '30 sec plank' / '10 burpees') is not a rotation and must not become one — nothing here is uniform, so no interval length is written for the whole block. The two durations are listed as intended misses: they are prescriptions inside an unclocked block, and a 1′ or 30″ clock on them would be the invented value the fixture forbids.",
    expectTimers: [],
    forbidTimers: ["Every 1′", "Every 30″", "1′/30″"],
    ignoreFacts: ["1 min", "30 sec"],
    rows: [["", "WOD"], ["", "3 rounds of:\n1 min row\n30 sec plank\n10 burpees"]] },  // ── Adiel, 2026-10-01: a strength part split into sub-parts, ONE clock ────
  // His answers, verbatim in meaning: "5 סטים, 30 שניות" = each set is 30″
  // TOTAL (work AND transition) — a 30″ interval ×5, no separate rest. And he
  // wants ONE clock running straight through every part, not a clock per part:
  //     חלק 1: 5 × 30″ → 2:30 · חלק 2: 5 × 45″ → 3:45 · חלק 3: EMOM 5 → 5:00
  // = 11:15 back to back, no rest between parts unless one is WRITTEN.
  // Four wordings of the same day (Hebrew number / Hebrew ordinal / English
  // header; sets+seconds on one line / NxS / on two lines) must all resolve to
  // the same schedule, continuous clock FIRST, the per-part clocks behind it.
  // Then the controls: a part with no written length, a staged part, and a
  // written rest.
  { name: "adiel_parts_hebrew_sets_comma",
    note: "Adiel 2026-10-01 — Hebrew 'חלק N' headers, 'N סטים, X שניות' on ONE line. Each set is the WHOLE interval (work + transition), so '5 סטים, 30 שניות' is 30″ ×5 = 2:30 with no rest. Parts run back to back with no rest written → ONE continuous 11:15 clock first, P1/P2/P3 behind it. Before 2026-10-01 'חלק' was not a part header at all (PART_HEADER_RE was English-only), so the cell was scanned whole and only 'EMOM 5′' came out — 6:15 of written work reached no clock.",
    expectTimers: ["11:15 · 30″ ×5 → 45″ ×5 → EMOM 5′", "P1 · 30″ ×5 (2:30)", "P2 · 45″ ×5 (3:45)", "P3 · EMOM 5′"],
    expectTimerOrder: [["11:15 · 30″ ×5 → 45″ ×5 → EMOM 5′", "P1 · 30″ ×5 (2:30)", "P2 · 45″ ×5 (3:45)", "P3 · EMOM 5′"]],
    forbidTimers: ["EMOM 5′", "P1 · EMOM 1′", "P2 · EMOM 2′", "P3 · EMOM 3′"],
    rows: [["", "WOD"],
           ["STRENGTH", "חלק 1\n5 סטים, 30 שניות\n5 front squat\n\nחלק 2\n5 סטים, 45 שניות\n3 front squat\n\nחלק 3\nEMOM 5\n2 squat clean"]] },
  { name: "adiel_parts_hebrew_ordinal_nx",
    note: "Adiel 2026-10-01 — same day, ordinal headers ('חלק ראשון/שני/שלישי') and the 'NxX שניות' shorthand. ⚠️ lineSplitRe's concat repair used to cut '5x30 שניות' into '5x' | '30 שניות' (the x is a letter touching 'digit+space+word'), so the board PRINTED the spec on two lines and no line-scoped detector could read it. A line that OPENS with 'Nx' is a multiplier, not a word with a number glued to it; 'every 3:00x5 sets' (interval_blocks_chain_keeps_intervals) is not at line start and keeps its split byte-for-byte. 'EMOM 5 דקות' — the Hebrew unit after the EMOM number is decoration; the EMOM matcher reads the 5.",
    expectTimers: ["11:15 · 30″ ×5 → 45″ ×5 → EMOM 5′", "P1 · 30″ ×5 (2:30)", "P2 · 45″ ×5 (3:45)", "P3 · EMOM 5′"],
    expectTimerOrder: [["11:15 · 30″ ×5 → 45″ ×5 → EMOM 5′", "P1 · 30″ ×5 (2:30)", "P2 · 45″ ×5 (3:45)", "P3 · EMOM 5′"]],
    rows: [["", "WOD"],
           ["STRENGTH", "חלק ראשון\n5x30 שניות\n5 front squat\n\nחלק שני\n5x45 שניות\n3 front squat\n\nחלק שלישי\nEMOM 5 דקות\n2 squat clean"]] },
  { name: "adiel_parts_english_sets_two_lines",
    note: "Adiel 2026-10-01 — English 'Part N:' headers with the count and the length on SEPARATE lines ('5 סטים' / '30 שניות'), and part 3's EMOM written INLINE on its header ('Part 3: EMOM 5'). The two-line form is only read as an interval when the duration line is NOTHING but a duration — '5 sets' over '30 sec plank' is an activity line and stays the activity detector's.",
    expectTimers: ["11:15 · 30″ ×5 → 45″ ×5 → EMOM 5′", "P1 · 30″ ×5 (2:30)", "P2 · 45″ ×5 (3:45)", "P3 · EMOM 5′"],
    expectTimerOrder: [["11:15 · 30″ ×5 → 45″ ×5 → EMOM 5′", "P1 · 30″ ×5 (2:30)", "P2 · 45″ ×5 (3:45)", "P3 · EMOM 5′"]],
    rows: [["", "WOD"],
           ["STRENGTH", "Part 1:\n5 סטים\n30 שניות\n5 front squat\n\nPart 2:\n5 sets\n45 sec\n3 front squat\n\nPart 3: EMOM 5\n2 squat clean"]] },
  { name: "adiel_parts_unwritten_length_no_chain",
    note: "NEGATIVE CONTROL (no invented values). Part 2 writes '5 סטים' and NO length. A continuous clock needs every part's length, so there is no schedule to run — and auto-advancing through part 2 would invent its duration. Only the parts that wrote a length get their own clock; no continuous clock at all.",
    expectTimers: ["P1 · 30″ ×5 (2:30)", "P3 · EMOM 5′"],
    forbidTimers: ["6:15 · 30″ ×5 → EMOM 5′", "7:30 · 30″ ×5 → EMOM 5′"],
    rows: [["", "WOD"],
           ["STRENGTH", "חלק 1\n5 סטים, 30 שניות\n5 front squat\n\nחלק 2\n5 סטים\n3 front squat\n\nחלק 3\nEMOM 5\n2 squat clean"]] },
  { name: "adiel_parts_staged_no_chain",
    note: "NEGATIVE CONTROL (staged part). Part 2 adds 'ואז 400 m run' — a written sequence-transition marker inside a part whose header carries no length. The run is untimed, so part 3 does not start at a fixed offset; the existing staged-part rule (STAGE_MARKER_RE) suppresses the whole-cell clock exactly as it does for 'part N' cells. Every per-part clock survives.",
    expectTimers: ["P1 · 30″ ×5 (2:30)", "P2 · 45″ ×5 (3:45)", "P3 · EMOM 5′"],
    forbidTimers: ["11:15 · 30″ ×5 → 45″ ×5 → EMOM 5′"],
    rows: [["", "WOD"],
           ["STRENGTH", "חלק 1\n5 סטים, 30 שניות\n5 front squat\n\nחלק 2\n5 סטים, 45 שניות\n3 front squat\nואז 400 m run\n\nחלק 3\nEMOM 5\n2 squat clean"]] },
  { name: "adiel_parts_written_rest_in_chain",
    note: "Adiel 2026-10-01: 'no rest between parts unless one is written'. A '1:00 rest' written at the end of part 1 becomes a REST phase between part 1 and part 2 of the one continuous clock: 2:30 + 1:00 + 3:45 + 5:00 = 12:15. The rest is HER number; with none written the hand-off is instant (the fixtures above).",
    expectTimers: ["12:15 · 30″ ×5 → 1′ rest → 45″ ×5 → EMOM 5′", "P1 · 30″ ×5 (2:30)", "P2 · 45″ ×5 (3:45)", "P3 · EMOM 5′"],
    expectTimerOrder: [["12:15 · 30″ ×5 → 1′ rest → 45″ ×5 → EMOM 5′", "P1 · 30″ ×5 (2:30)"]],
    rows: [["", "WOD"],
           ["STRENGTH", "חלק 1\n5 סטים, 30 שניות\n5 front squat\n1:00 rest\n\nחלק 2\n5 סטים, 45 שניות\n3 front squat\n\nחלק 3\nEMOM 5\n2 squat clean"]] },
  // ── Hebrew REST, 2026-10-01 (Noam: "ההקשר של זיהוי 'מנוחה' בעברית צריך גם
  // להיכנס"). Every rest matcher was English-only, so "2 דקות מנוחה" reached no
  // clock — a written number silently dropped, the mirror form of the
  // no-invented-values rule. The fact channel now reads Hebrew durations, so
  // each of these would also fail the unexplained-facts assertion if dropped.
  { name: "hebrew_rest_in_parts_chain",
    note: "Adiel's parts with Hebrew rests in two word orders: '2 דקות מנוחה' (number first) closes part 1, 'ואז מנוחה של דקה' (rest first, 'של', the singular 'דקה' = one minute, behind a 'ואז') closes part 2. Both become rest phases of the ONE continuous clock: 2:30 + 2:00 + 3:45 + 1:00 + 5:00 = 14:15. ⚠️ The 'ואז' here sequences a REST, not untimed work, so it must not trip the staged-part suppression: a line that is nothing but a rest has a known length by definition.",
    expectTimers: ["14:15 · 30″ ×5 → 2′ rest → 45″ ×5 → 1′ rest → EMOM 5′", "P1 · 30″ ×5 (2:30)", "P2 · 45″ ×5 (3:45)", "P3 · EMOM 5′"],
    expectTimerOrder: [["14:15 · 30″ ×5 → 2′ rest → 45″ ×5 → 1′ rest → EMOM 5′", "P1 · 30″ ×5 (2:30)"]],
    rows: [["", "WOD"],
           ["STRENGTH", "חלק 1\n5 סטים, 30 שניות\n5 front squat\n2 דקות מנוחה\n\nחלק 2\n5 סטים, 45 שניות\n3 front squat\nואז מנוחה של דקה\n\nחלק 3\nEMOM 5\n2 squat clean"]] },
  { name: "hebrew_rest_chained_amrap",
    note: "The Hebrew twin of chained_amrap: 'מנוחה 2:00' and 'דקתיים מנוחה' (the dual form — two minutes) between three AMRAP 10s. The shared timeline classifier now reads Hebrew rests, so the existing uniform chain fires exactly as it does for 'rest 2:00'.",
    expectTimers: ["AMRAP ×3 · 10′ work / 2′ rest"],
    rows: [["", "WOD"], ["מטקון", "AMRAP 10\n10 Wall Balls\n10 T2B\nמנוחה 2:00\nAMRAP 10\n10 Wall Balls\n10 T2B\nדקתיים מנוחה\nAMRAP 10\n10 Wall Balls\n10 T2B"]] },
  { name: "hebrew_rest_activity_interval",
    note: "The Hebrew twin of activity_interval: '5 סבבים / 3 min run / 1 דקה מנוחה' is 3′ work / 1′ rest ×5. Both the multiplier ('סבבים') and the rest line are Hebrew.",
    expectTimers: ["3′/1′ ×5"],
    rows: [["", "CARDIO"], ["ריצה", "5 סבבים\n3 min run\n1 דקה מנוחה"]] },
  // ── Hebrew WORK/REST specs, 2026-10-01 (Noam). "30 שניות עבודה 10 שניות
  // מנוחה" had no reader at all. They go through detectActivityInterval (work +
  // rest + a WRITTEN count), never through the English on/off block, whose
  // last-resort round count is the invented `|| 5` — a Hebrew spec with no
  // count gets NO clock, not a guessed one.
  { name: "hebrew_work_rest_one_line",
    note: "Everything on one line, count first: '8 סבבים: 30 שניות עבודה, 10 שניות מנוחה' → 30″/10″ ×8.",
    expectTimers: ["30″/10″ ×8"],
    rows: [["", "WOD"], ["", "8 סבבים: 30 שניות עבודה, 10 שניות מנוחה\nburpee\nair squat"]] },
  { name: "hebrew_work_rest_two_lines_xN",
    note: "Work and rest on their own lines, count as a bare 'x8' line beneath: '30 שניות עבודה' / '10 שניות מנוחה' / 'x8'.",
    expectTimers: ["30″/10″ ×8"],
    rows: [["", "WOD"], ["", "30 שניות עבודה\n10 שניות מנוחה\nx8\nburpee"]] },
  { name: "hebrew_work_rest_word_first",
    note: "Word first, count after: 'עבודה 40 שניות' / 'מנוחה 20 שניות' / '6 סבבים' → 40″/20″ ×6.",
    expectTimers: ["40″/20″ ×6"],
    rows: [["", "WOD"], ["", "עבודה 40 שניות\nמנוחה 20 שניות\n6 סבבים\nrow"]] },
  { name: "hebrew_work_rest_minute_words",
    note: "The exact Hebrew duration words and a trailing multiplier on the same line: 'דקה עבודה דקה מנוחה x5' → 1′/1′ ×5.",
    expectTimers: ["1′/1′ ×5"],
    rows: [["", "WOD"], ["", "דקה עבודה דקה מנוחה x5\nrow"]] },
  { name: "format_length_one_reader",
    note: "Audit 2026-10-01, plan step 2: the number a format keyword carries was read by THREE regexes (timeline, detectTimers, fact channel) with the same blind spots, so these wrong clocks were SILENT, because the fact channel repeated each misread: 'EMOM 1:30 x7' → EMOM 1′ · 'AMRAP 150 sec' → AMRAP 150′ (2.5 hours) · '12:30 AMRAP' → AMRAP 30′ · 'AMRAP 12:30' → 12′ · '#1 amrap 2:' → AMRAP 1′ (the STATION number) · '12' AMRAP' over '10 burpees' → AMRAP 10′ (a \\s crossed the line break). One shared reader now (amrapLenRe / emomLenRe / lenSeconds): one line only, M:SS is min:sec, a unit decides min vs sec, a number after # : . , is never a length, a comma decimal only before a unit. Each shape is ALONE in its cell (test/README.md rule). 'EMOM 1:30' with no count writes no total → no clock (decision 7), and it must not be read as 1′ either.",
    expectTimers: ["EMOM 1:30 ×7", "AMRAP 2:30", "AMRAP 12:30", "AMRAP 2′", "AMRAP 12′"],
    forbidTimers: ["EMOM 1′", "AMRAP 150′", "AMRAP 30′", "AMRAP 1′", "AMRAP 10′"],
    ignoreFacts: ["1:30"],   // column 7 only — "EMOM 1:30" writes no count, so no clock is the INTENDED outcome
    rows: [["", "1", "2", "3", "4", "5", "6", "7"],
           ["", "EMOM 1:30 x7", "AMRAP 150 sec", "12:30 AMRAP", "AMRAP 12:30", "#1 amrap 2:", "12' AMRAP\n10 burpees", "EMOM 1:30"]] },
  { name: "emom_acronym_is_the_interval",
    note: "Noam 2026-10-01: EMOM is an acronym, Every Minute On the Minute, so the 1′ interval is WRITTEN by the word itself, and a written count makes a complete clock: '10 rounds EMOM' / 'EMOM x10' / '12 סבבים EMOM' → 10′ / 10′ / 12′. The first version of the shared format-length reader (step 2a, same day) left '10 rounds EMOM' clockless as 'no length written', which was wrong: the acronym IS the length. (Before step 2a it read EMOM 5′, taking the 5 from the next line.) Negative control in the same fixture: 'EMOM' over '10 burpee' stays clockless. ⭐ 2026-12-07 (Noam, her WOD 2 '12 emom'): a bare '10 EMOM' is NOW READ as 10′ — it was a conservative negative control here, but 'EMOM 10' (number after) was always 10′, and the same meaning must give the same clock whichever side the number sits on (CLAUDE.md 'Her spacing is not meaning'). 'EMOM' over '10 burpee' stays clockless, because that 10 is a rep count on its own line. Each shape is alone in its cell.",
    expectTimers: ["EMOM 10′", "EMOM 12′"],
    forbidTimers: ["EMOM 5′", "EMOM 1′"],
    rows: [["", "1", "2", "3", "4", "5"],
           ["", "10 rounds EMOM\n5 pull ups", "EMOM x10", "12 סבבים EMOM", "10 EMOM", "EMOM\n10 burpee"]] },
  { name: "every_with_units_and_hebrew_kol",
    note: "Audit 2026-10-01, plan step 2b (missing clocks). The every family read the interval ONLY as M:SS, so a written interval in any other spelling got no clock at all: 'every 90 sec x7' (yes for 'every 1:30 x 7') · 'every minute x 10' · Hebrew 'כל' ('every') — 'כל 1:30 x7', 'כל דקה x10', 'כל דקה וחצי x7' · the other spellings of the EMOM acronym, 'EMOTM 10' / 'OTM x10' (Noam 1.10: the acronym IS the interval). Each alone in its cell. NEGATIVE CONTROLS, same fixture: an interval with NO count ('every 90 sec', 'כל 2 דקות') writes no total → no clock (decision 7); 'כל הסבבים' has no duration at all.",
    expectTimers: ["Every 1:30 ×7 (10:30)", "Every 1′ ×10 (10′)", "EMOM 10′"],
    forbidTimers: ["Every 1:30 ×1 (1:30)", "Every 2′ ×1 (2′)"],
    ignoreFacts: ["90 sec", "2 דקות"],   // the two count-less negative controls — no clock is the intended outcome
    rows: [["", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
           ["", "every 90 sec x7", "every minute x 10", "כל 1:30 x7", "כל דקה x10", "כל דקה וחצי x7", "EMOTM 10", "OTM x10", "every 90 sec\nburpee", "כל 2 דקות\nburpee", "כל הסבבים x5\nburpee"]] },
  { name: "block_length_minute_spellings",
    note: "Audit 2026-10-01, plan step 2b: the leading block duration ('10 min row' → 10′ row) read only 'N min'. The same block written '10' row', '10:00 row', '10 דקות חתירה' or '2,5 min row' got NO clock. Minutes only, on purpose: a SECONDS duration ('30 sec plank', '150 sec row') is usually a hold inside a block, not a block, so it stays clockless. The trailing form without an x ('row 10 min') is a clock too since 2026-11-22 (Noam answered Q6: no x needed). Each alone in its cell.",
    expectTimers: ["10′ row", "10′ חתירה", "2.5′ row"],
    forbidTimers: ["30″ plank", "150″ row"],
    ignoreFacts: ["30 sec", "150 sec"],   // the seconds negative controls — no clock is intended
    rows: [["", "1", "2", "3", "4", "5", "6", "7"],
           ["", "10' row", "10:00 row", "10 דקות חתירה", "2,5 min row", "30 sec plank", "150 sec row", "row 10 min"]] },
  { name: "decimal_durations_read_whole",
    note: "Audit 2026-10-01 F5, plan step 2: four readers still dropped the fraction with parseInt / \\d+, each a WRONG clock (flagged by the fact channel, but on no fixture): '2.5 min work 1 min rest x5' → 2′ work · 'every 1.5 min x7' → 1′ ×7 · 'E2MOM 7.5 min' → 7′ label · '(7.5 min total)' → read as 5. Each column alone in its cell. Whole-minute labels stay byte-identical (fmtDur), which every golden confirms. The '(7.5 min total)' label still rounds ('×8 (8′)' for a 7:30 clock); one label format for everything is plan step 7, not this one.",
    expectTimers: ["×5 · 2:30 work / 1′ rest", "1:30 ×7 (10:30 total)", "E2MOM ×4 (7:30)"],
    forbidTimers: ["×5 · 2′ work / 1′ rest", "1′ ×7 (7′ total)", "E2MOM ×4 (7′)", "Every 1:00 ×5 (5′)"],
    rows: [["", "1", "2", "3", "4"],
           ["", "2.5 min work 1 min rest x5", "every 1.5 min x7", "E2MOM 7.5 min\nclean", "every 1:00\n5 burpee\n(7.5 min total)"]] },
  { name: "hebrew_work_rest_alone_in_cell",
    note: "REGRESSION 2026-10-01 (found by the same-day audit, T16): every one-line Hebrew work/rest spec ALONE in its cell got NO clock — detectActivityInterval opened with `lines.length < 2 → null`, a guard from the multi-line English shape ('5 sets / 3 min run / 1 min rest'). The four fixtures above all passed only because each carried an extra exercise line, so PARSER.md claimed support the board did not have. The lesson, now a rule: a new shape is also tested ALONE in its cell. Each column here is one spec and nothing else.",
    expectTimers: ["1′/1′ ×5", "30″/10″ ×8", "40″/20″ ×6", "30″ ×5 (2:30)"],
    rows: [["", "1", "2", "3", "4"],
           ["", "דקה עבודה דקה מנוחה x5", "8 סבבים: 30 שניות עבודה, 10 שניות מנוחה", "6 סבבים של עבודה 40 שניות מנוחה 20 שניות", "5 סטים, 30 שניות"]] },
  { name: "restx_sets_glued_2026_11_16",
    note: "CARDIO 1, 2026-11-16, VERBATIM: '30 sec work, 10 sec restx3 sets' over three stations. The line splits into '…restx' | '3 sets', and the on/off reader's 'rest\\b' failed on 'restx': NO clock, while 'rest x3 sets' gave 30″/10″ ×3. Her spacing is not meaning: 'rest' may touch the x. Column 2 is the verbatim cell, 3 is the spaced spelling (must agree), 4 is the negative control: 'restaurant' is not 'rest'. ── 24.11.2026 (Noam approved): the count is now ×9, not ×3. The coach's q5 answer (22.11: 'x N sets' over stations = N AT EACH station, '4 בכל תחנה') had reached only the every / EXMOM readers; the work/rest readers now apply it through the same setsAtEachStation helper. 3 sets × 3 stations = 9 intervals, 6′ (was 2′).",
    expectTimers: ["30″/10″ ×9", "30″/10″ ×9"],
    forbidTimers: ["30″/10″ ×3"],
    ignoreFacts: ["30 sec", "10 sec"],
    rows: [["", "2", "3", "4"],
           ["CARDIO", "\n30 sec work, 10 sec restx3 sets \n1# walking long lunges\n2# push up to down dog\n3# hollow hold\n",
            "30 sec work, 10 sec rest x3 sets \n1# walking long lunges\n2# push up to down dog\n3# hollow hold", "30 sec work 10 sec restaurant\nburpee"]] },
  { name: "duration_under_title_2026_11_16",
    note: "Noam 2026-11-16: 'part 2 should be 16 minutes, the timer didn't start'. Her WOD 2: 'pistol squat' / blank / '16 min' / 'Skill — 3 rounds' / … The bare-duration rule (a line that is NOTHING but a duration names its block) read only the FIRST content line, and here the block's NAME came first. Now one short title line (no digit, ≤4 words, no format word, not a lettered station) may precede the duration. Column 2 is the verbatim cell; 3 is the shape alone; 4 keeps Q6: a lettered station 'A. Deadlift Prog' over '8 min' stays clockless; 5 is the position guard: a line with a number before it means the duration is a note, no clock.",
    expectTimers: ["TC 16′ · For Time", "TC 16′ · For Time"],
    forbidTimers: ["TC 8′ · For Time", "TC 12′ · For Time"],
    ignoreFacts: ["8 min", "12 min", "20 sec", "5 seconds"],   // a tempo and a hold inside the skill, not clocks
    rows: [["", "2", "3", "4", "5"],
           ["WOD", "       \npistol squat \n\n\n16 min\nSkill — 3 rounds\n\n1. 6 box pistols per leg, lowering the box each round \n(or adding plates to make it hard \n\n2. 4 tempo negative pistoles  per leg, \n5 seconds down (use both feet to come up )\n\n OR scaled - 4 tempo negative step downs each leg \n20 sec single-leg balance per side",
            "pistol squat\n16 min", "A. Deadlift Prog\n8 min", "10 burpee\n12 min\nrow"]] },
  { name: "lettered_blocks_are_the_rounds_2026_10_30",
    note: "Noam 2026-10-30 (WOD part 2): 'teams of 2: / 15 min work, 2 min rest' over 'A- buy in … amrap' and 'B- buy in: …'. No count written. The board guessed ×5 from the number of exercise lines: 15′/2′ ×5, an 85-minute clock. Her letters ARE the rounds: A, rest, B, ending on B (15+2+15 = 32:00, skipLastRest). Column 2 is the verbatim cell; 3 is three blocks A/B/C; 4 is the negative control: no letters, no stations, no count gives no clock (the guess is gone).",
    expectTimers: ["15′/2′ ×2", "4′/1′ ×3"],
    forbidTimers: ["15′/2′ ×5"],
    ignoreFacts: ["3 min", "1 min"],
    rows: [["", "2", "3", "4"],
           ["WOD", "teams of 2:\n15 min work, 2 min rest\nA- buy in 1000 m run sync\nand then- amrap\nI GO U GO BY ROUND \n6 sb clean \n6 sb lunge steps \n\nB- buy in:\n1000 m row- for each/ 2500 bike\nI GO U GO BY ROUND \n5 kip pull ups / ring row 5m hsw/ \n3 weighted push up / 5 push up",
            "4 min work, 1 min rest\nA. 10 burpee\n10 squat\nB. 400 m run\nC. 20 wall ball",
            "3 min work, 1 min rest\n10 burpee\n10 squat\n20 wall ball"]] },
  { name: "fortime_inside_every_window_2026_10_26",
    note: "Noam 2026-10-26 (WOD part 3): 'for time: 50 deadlift 50 burpee' · 'Every 2:00 x7 / 8 heavy kbs' · 'Time Cap: 14 minutes'. The board offered TWO clocks, a bare For Time and Every 2:00 ×7. The work is done inside the 2-minute windows, so Every 2:00 ×7 is the only clock. Proof written, not guessed: the cell's cap (14) equals the every total (2:00 × 7). Column 2 is the verbatim cell; 3 is the t.c spelling; 4 has NO cap and keeps both clocks (negative control, coach Q2 still open); 5 has a cap that does not match (20) and keeps both — and since 2026-11-22 (Q8, Noam: 'time cap' = t.c) that 20 caps the For Time: 'TC 20′ · For Time'.",
    expectTimers: ["Every 2:00 ×7 (14′)", "Every 2:00 ×7 (14′)", "For Time", "Every 2:00 ×7 (14′)", "TC 20′ · For Time", "Every 2:00 ×7 (14′)"],
    rows: [["", "2", "3", "4", "5"],
           ["WOD", "for time:\n50 deadlift\n50 burpee\n\nEvery 2:00 x7\n8 heavy kbs\n\n\nTime Cap: 14 minutes",
            "for time:\n50 deadlift\n50 burpee\nEvery 2:00 x7\n8 heavy kbs\nt.c 14",
            "for time:\n50 deadlift\n50 burpee\nEvery 2:00 x7\n8 heavy kbs",
            "for time:\n50 deadlift\n50 burpee\nEvery 2:00 x7\n8 heavy kbs\nTime Cap: 20 minutes"]] },
  { name: "work_rest_glued_comma_and_x_2026_10_16",
    note: "REGRESSION 2026-10-16 (WOD part 2): '10 min work,1:30 restx3' over three 'Amrap 10' blocks. Noam: one continuous clock, rests included. The board showed THREE separate AMRAP 10′ clocks with no rest. Three things blocked the reader: (1) WR_BEFORE refused ANY comma before a number, so 'work,1:30' (no space) never matched; it now refuses a comma only between digits ('2,5' stays a decimal); (2) an M:SS side needed a unit; the colon is the unit now; (3) 'restx3' has no word boundary after 'rest'. Column 2 is the verbatim cell (with the RLM mark before 'Amrap 10,'); 3 is the line alone; 4 is the negative control: a plain number with no unit stays the on/off path's (30″/10″ ×8).",
    expectTimers: ["×3 · 10′ work / 1:30 rest", "×3 · 10′ work / 1:30 rest", "30″/10″ ×8"],
    forbidTimers: ["AMRAP 10′"],
    rows: [["", "2", "3", "4"],
           ["WOD", "Teams of 2:\n10 min work,1:30 restx3\n\n\u200fAmrap 10, \n30 m farmer carry\n20 m s. Run\n5 kb’s push up \n\n\nAmrap 10:\nPartner 1:  sandbag hold\nPartner 2: complex sandbag \n2 Sandbag clean over the shoulder \n3 squat \n\n\n\nAmrap 10: \n20 cal row\n5 db’s burpee box step up",
            "10 min work,1:30 restx3\nburpee", "30 work 10 rest x8\nburpee"]] },
  { name: "every_glued_to_number_2026_10_12",
    note: "REGRESSION 2026-10-12 (gym TV, WOD part 2): 'every2:30 x 5' — the number glued to the word — got NO clock. Every every-reader required whitespace after the word. Column 2 is the verbatim cell; 3 is the shape alone; 4 is the negative control ('everyone' is not 'every').",
    expectTimers: ["Every 2:30 ×5 (13′)", "Every 2:30 ×5 (13′)"],
    ignoreFacts: ["2:30"],   // column 4 only: 'everyone' is the intended miss
    rows: [["", "2", "3", "4"],
           ["WOD", "      \nStrength: \nBack Squat \n\nevery2:30 x 5 \n5 reps @ 70–78%\n", "every2:30 x5", "everyone 2:30 x 5 push ups"]] },
  { name: "mss_work_min_rest_2026_10_05",
    note: "REGRESSION 2026-10-05 (gym TV, today's metcon): '2:00 min work, 2 min rest x 4 sets' — M:SS on the work side, 'N min' on the rest side. Both work/rest readers took the '00' after the colon as the number: a 0′/2′ ×4 clock. A side is now M:SS whole or a number + unit, never starting mid-number. Column 3 is the verbatim cell; columns 4-5 are the shape alone and mirrored.",
    expectTimers: ["×4 · 2′ work / 2′ rest", "×4 · 2′ work / 2′ rest", "×3 · 1′ work / 1:30 rest"],
    forbidTimers: ["0′/2′ ×4"],
    rows: [["", "3", "4", "5"],
           ["WOD", "2:00 min work, 2 min rest x 4 sets\n5 burpee box step over\n10 db\"s push press\nmax cal\nחצי מתחילים ב2 דקות, ככה יהיה מספיק חתירות לכולם",
            "2:00 min work, 2 min rest x 4 sets", "1 min work, 1:30 min rest x 3 sets"]] },
  { name: "hebrew_work_rest_no_count_no_clock",
    note: "NEGATIVE CONTROL (no invented values): work and rest written, NO count anywhere. The English on/off block would guess rounds from the exercise lines and then fall back to `|| 5`; a Hebrew spec must not reach that guess. No clock, and both durations are deliberate misses.",
    expectTimers: [],
    forbidTimers: ["30″/10″ ×5", "30″/10″ ×2", "×5 · 30″ work / 10″ rest"],
    ignoreFacts: ["30 שניות", "10 שניות"],
    rows: [["", "WOD"], ["", "30 שניות עבודה 10 שניות מנוחה\nburpee\nair squat"]] },
  { name: "sets_seconds_whole_cell",
    note: "Adiel 2026-10-01, the same shape with NO part headers: '5 סטים, 30 שניות' alone in a cell is a 30″ interval ×5 (2:30). Reached through the whole-cell fallback (sets-interval), after every other detector found nothing.",
    expectTimers: ["30″ ×5 (2:30)"],
    rows: [["", "WOD"], ["", "5 סטים, 30 שניות\n10 burpee"]] },
  { name: "sets_seconds_rest_beneath_not_ours",
    note: "NEGATIVE CONTROL for the sets-interval shape: '5 sets / 30 sec / 1 min rest' writes a REST directly beneath the length, which makes it a work/rest interval (30″ on, 1′ off ×5?) — not Adiel's whole-set interval, and the bare '30 sec' (no activity) is not detectActivityInterval's shape either. Nothing may guess, so the cell stays clockless and both durations are DELIBERATE misses. If a coach really writes this, it is a question for her, not a regex.",
    expectTimers: [],
    forbidTimers: ["30″ ×5 (2:30)"],
    ignoreFacts: ["30 sec", "1 min"],
    rows: [["", "WOD"], ["", "5 sets\n30 sec\n1 min rest"]] },
  { name: "one_amrap_over_parts_one_clock",
    note: "Noam 2026-10-01: two parts UNDER one AMRAP run with no rest, obviously — it is ONE clock. 'AMRAP 20:' above 'חלק 1' / 'חלק 2' (no length on either part) → the preamble's AMRAP 20′ is the clock, and nothing chains or splits it. The contrast is amrap_parts_no_rest_two_clocks: two SEPARATE AMRAPs back to back stay two clocks.",
    expectTimers: ["AMRAP 20′"],
    forbidTimers: ["P1 · AMRAP 20′", "P2 · AMRAP 20′"],
    rows: [["", "WOD"], ["", "AMRAP 20:\nחלק 1\n10 burpee\n15 wall ball\nחלק 2\n10 pull up\n20 d.u"]] },
  { name: "amrap_parts_no_rest_two_clocks",
    note: "Noam 2026-10-01: for now, two AMRAP parts with no rest written run as TWO clocks, not one continuous clock. Adiel's 'one clock through the parts' answer was given for an INTERVAL strength block; whether it holds for AMRAP parts is an OPEN question for the coach (TIMER_ROADMAP Q7, memory/project_open_question_amrap_parts.md). So seamlessFromParts takes interval parts only, and an AMRAP part refuses the chain. The per-part clocks are the whole answer here; forbidTimers locks the 18′ chain out until she answers.",
    expectTimers: ["P1 · AMRAP 10′", "P2 · AMRAP 8′"],
    forbidTimers: ["18′ · AMRAP 10′ → AMRAP 8′"],
    rows: [["", "WOD"], ["", "part 1: amrap 10\n10 burpee\n15 wall ball\npart 2: amrap 8\n10 pull up\n20 d.u"]] },
  { name: "warmup_name_then_duration_no_x",
    note: "Coach's real sheet (2026-10-04, VERBATIM, WOD column '1'): 'warm up: 8 MIN' over four movements — the TV showed NO clock. Roadmap Q6 had kept a block duration without the x clockless on purpose, because 'A. Deadlift Prog-8 min' may be an estimate, not a clock. Noam 2026-10-04 answered it for WARM-UPS ONLY: a warm-up / cool-down / חימום is a block by NAME, so a length written right after the name (':' '-' '(' or nothing between) is the block's length. Q6 stays open for every other name — station_labels_with_keywords keeps 'A. Deadlift Prog-8 min' clockless. Column 2 is the shape ALONE in its cell. Column 3 is the negative control: no unit and no M:SS ('warm up 6') is not a length. '20 sec' holds inside a warm-up are prescriptions, not clocks.",
    expectTimers: ["8′ warm up", "6′ WARM UP"],
    forbidTimers: ["6′ warm up"],
    ignoreFacts: ["20 sec"],
    rows: [["", "1", "2", "3"],
           ["WOD", "warm up: 8 MIN\n10 m r. deadlift b-stace walk\n10 Cat-Cow\n20 sec Glute Bridge\n20 sec Hollow Hold\n\n", "WARM UP: 6:00", "warm up 6\n10 CAL Row"]] },
  { name: "every_unit_chains_to_amrap",
    note: "Coach's real CARDIO cell (2026-10-04, VERBATIM, column '2'): 'every 6 minx 3 sets (18 min)' · '2:00 min rest' · 'amrap 18'. The TV showed TWO clocks, AMRAP first (source order of the detectors, not of the sheet), and neither chained — Noam: 'the model is clear, 18 min then 2 min rest then AMRAP — it could be one clock'. Cause: buildWorkoutTimeline read 'every' only as M:SS, so the first block was never a phase and the cell had one work phase. It now reads 'every N min ×M' too (the x may touch the unit — 'minx' is hers). The chain keeps the 6′ beat (three 6′ phases) and the AMRAP is ONE 18′ phase — an AMRAP has no beat, so nothing is invented. A beatless phase must be a NAMED block (AMRAP/TC): du_is_not_group_d's summary line '9 min work, 1:00 rest' must not become a scheduled block.",
    expectTimers: ["Every 6′ ×3 · 2′ rest · AMRAP 18′ (38′)"],
    forbidTimers: ["AMRAP 18′", "6′ ×3 (18′ total)"],
    rows: [["", "1", "2"],
           ["CARDIO", "30 sec work 15 sec rest:\n1# box step up\n2# half burpee\n3# down dog to push ups\n4# squat jump",
            "every 6 minx 3 sets (18 min)\n2 sets:\n10 cal\n8 burpee over rower/ db\n10 box jump\n\n2:00 min rest\n\namrap 18\n100-200-300-400-500...... m run\n10-20-30-40-50m..... walking lung\n5-6-7-8-9-10..... push up"]] },
  { name: "clocks_in_written_order",
    note: "Noam 2026-10-04: 'it must follow the order of writing'. The same CARDIO 2 cell WITHOUT the rest line, so nothing chains and the cell keeps two clocks. Before, the AMRAP came first only because the AMRAP scan runs above the every scan inside detectTimers, and index 0 is the board's default clock. Each detector now tags the line it read (`_line`), and blockClocksFirst stable-sorts the tagged clocks by it. expectTimerOrder locks the position, because presence assertions are blind to order.",
    expectTimers: ["6′ ×3 (18′ total)", "AMRAP 18′"],
    expectTimerOrder: [["6′ ×3 (18′ total)", "AMRAP 18′"]],
    rows: [["", "2"],
           ["CARDIO", "every 6 minx 3 sets (18 min)\n2 sets:\n10 cal\n8 burpee over rower/ db\n10 box jump\n\namrap 18\n100-200-300-400-500...... m run\n5-6-7-8-9-10..... push up"]] },
  // ⚠️ The coach's live CARDIO cell, 2026-11-19, VERBATIM from getWorkoutSheet.
  { name: "comma_tc_live_cardio",
    note: "She wrote 't,c- 22 min' — a COMMA for the dot. Every cap reader wanted 't' + an optional DOT, so the 22 reached no clock: the TV offered 'EMOM 15′ (1/2)' then an UNCAPPED 'For Time', and the fact channel flagged '22 min' as unexplained. Fix: one shared TC_WORD fragment feeds all six readers. ✅ Which block the foot cap bounds — ANSWERED by the coach 2026-11-20 (TIMER_ROADMAP Q12): 'על החלק השני.. חלק ראשון יש 15 דקות אימון- ואז חלק שני פור טיים'. The 22 caps PART TWO, the for time; it does not cover the EMOM. Two clocks, in written order, the for time started by hand after the flexible 2-3′ rest (Noam had read it as one 22′ clock for the whole cell; her answer settled it). ✅ RANGE REST — ANSWERED by the coach 22.11.2026 evening (page 3 q1: 'שעון רציף עם 3 דקות, ⏭ אם מוכנים קודם'): '2-3 min rest' is scheduled at its upper end, so the parts now run as ONE continuous clock (part one → 3′ rest → part two counting down from its cap); ⏭ הבא ends the rest early. The parts' own clocks stay behind it in ⏱↻. ── 24.11.2026: column 1 (her warm-up '30 sec work, 10 sec restx3 sets' over three stations) is now 30″/10″ ×9 — the q5 rule reached the work/rest readers (see restx_sets_glued_2026_11_16).",
    expectTimers: ["EMOM 15′ · 3′ rest · TC 22′ (40′)", "TC 22′ · For Time"],
    expectTimerOrder: [["EMOM 15′ · 3′ rest · TC 22′ (40′)", "TC 22′ · For Time"]],
    forbidTimers: ["For Time"],
    rows: [[" b", "", "1", "2"],
           ["", "CARDIO", "\n30 sec work, 10 sec restx3 sets \n1# inch worm\n2#squat to down dog\n3# hollow hold\n",
            "emom 15:\n1# 12-10 burpee\n2# 12-10 thrusters with a band\n3# 8-10 cal row\n\n2-3 min rest\nfor time:\n2000 m run\n60 r. twist- B.W\n200 d.u- 400 s.u\n\n\n*אפשר לחלק איך שרוצים\nt,c- 22 min "]] },
  { name: "comma_tc_number_first_alone",
    note: "The same comma, number-first and ALONE in its cell (test/README rule: a new shape is also tested alone). Before the fix '22 min t,c' was worse than silent: the cap went unread AND the leading-duration rule grew a ghost '22′ t,c' count-up beside the uncapped For Time — its guard carried its own separate copy of the cap word.",
    expectTimers: ["TC 22′ · For Time"],
    forbidTimers: ["For Time", "22′ t,c"],
    rows: [["", "2"], ["CARDIO", "for time:\n2000 m run\n60 r. twist- B.W\n200 d.u- 400 s.u\n22 min t,c"]] },
  // ── Q12 generalised: part one has a length, part two does not (partTwoStart) ──
  { name: "part_two_rounds_after_emom",
    note: "Q12 generalised (coach 2026-11-20: 'part one 15 minutes, then part two for time'): a cap bounds the block with NO length of its own; a block that has one keeps its own clock. Recognised only from what she wrote — a REST line whose next line opens a lengthless block (for time / N RFT / N rounds: / chipper). Part two written as '3 rounds:' rather than 'for time'. Before: the cap VANISHED — the standalone-cap push was gated on results.length === 0 (Q9's guard), and the EMOM had already filled results. Alone in its cell the same block got 'TC 22′'; same meaning ⇒ same clock. ✅ RANGE REST — ANSWERED by the coach 22.11.2026 evening (page 3 q1: 'שעון רציף עם 3 דקות, ⏭ אם מוכנים קודם'): '2-3 min rest' is scheduled at its upper end, so the parts now run as ONE continuous clock (part one → 3′ rest → part two counting down from its cap); ⏭ הבא ends the rest early. The parts' own clocks stay behind it in ⏱↻.",
    expectTimers: ["EMOM 15′ · 3′ rest · TC 22′ (40′)", "TC 22′"],
    expectTimerOrder: [["EMOM 15′ · 3′ rest · TC 22′ (40′)", "TC 22′"]],
    rows: [["", "2"], ["CARDIO", "emom 15:\n1# 12-10 burpee\n2# 12-10 thrusters with a band\n3# 8-10 cal row\n\n2-3 min rest\n3 rounds:\n400 m run\n20 wall ball\n\nt.c 22"]] },
  { name: "part_two_chipper_after_every",
    note: "Q12 generalised (coach 2026-11-20: 'part one 15 minutes, then part two for time'): a cap bounds the block with NO length of its own; a block that has one keeps its own clock. Recognised only from what she wrote — a REST line whose next line opens a lengthless block (for time / N RFT / N rounds: / chipper). Same gate, other spellings: an 'every' part one and a 'chipper:' part two. Before: the cap vanished. ✅ RANGE REST — ANSWERED by the coach 22.11.2026 evening (page 3 q1: 'שעון רציף עם 3 דקות, ⏭ אם מוכנים קודם'): '2-3 min rest' is scheduled at its upper end, so the parts now run as ONE continuous clock (part one → 3′ rest → part two counting down from its cap); ⏭ הבא ends the rest early. The parts' own clocks stay behind it in ⏱↻.",
    expectTimers: ["Every 3:00 ×5 · 3′ rest · TC 22′ (40′)", "TC 22′"],
    expectTimerOrder: [["Every 3:00 ×5 · 3′ rest · TC 22′ (40′)", "TC 22′"]],
    rows: [["", "2"], ["CARDIO", "every 3:00 x5:\n1# 10 burpee\n2# 10 thrusters\n3# 10 cal row\n\n2-3 min rest\nchipper:\n100 d.u\n50 wall ball\n\nt.c 22"]] },
  { name: "part_two_for_time_after_single_line_interval",
    note: "Q12 generalised (coach 2026-11-20: 'part one 15 minutes, then part two for time'): a cap bounds the block with NO length of its own; a block that has one keeps its own clock. Recognised only from what she wrote — a REST line whose next line opens a lengthless block (for time / N RFT / N rounds: / chipper). Part one is a single-line interval ('30 sec work, 10 sec rest x3'). Its detector RETURNED early (TIMER_ROADMAP §5, 'block A'), so the whole For Time under it vanished — capped or not. Now a part two after a written rest keeps its own clock, and only that: nothing else below the interval is re-read. Two cells: with the cap and without. ── 24.11.2026 (Noam approved, extending the coach's page-3 q1 answer 'שעון רציף עם 3 דקות'): cell 1 now runs as ONE clock — the three 30″/10″ intervals, the 3′ rest (the range at its upper end), the for time counting down from 22 (partOneIntervalChain). The interval's own last 10″ rest is not run: the written rest takes its place. Cell 2 has no cap, so part two has no length and the two clocks stay (negative control).",
    expectTimers: ["30″/10″ ×3 · 3′ rest · TC 22′ (27′)", "TC 22′ · For Time", "×3 · 30″ work / 10″ rest", "For Time"],
    expectTimerOrder: [["30″/10″ ×3 · 3′ rest · TC 22′ (27′)", "TC 22′ · For Time"], ["×3 · 30″ work / 10″ rest", "For Time"]],
    rows: [["", "1", "2"], ["CARDIO", "30 sec work, 10 sec rest x3\n1# inch worm\n2# squat to down dog\n3# hollow hold\n\n2-3 min rest\nfor time:\n2000 m run\n60 r. twist\n\nt.c 22", "30 sec work, 10 sec rest x3\n1# inch worm\n2# squat to down dog\n3# hollow hold\n\n2-3 min rest\nfor time:\n50 burpee\n50 wall ball"]] },
  { name: "part_one_activity_interval_before_for_time",
    note: "Q12 generalised (coach 2026-11-20: 'part one 15 minutes, then part two for time'): a cap bounds the block with NO length of its own; a block that has one keeps its own clock. Recognised only from what she wrote — a REST line whose next line opens a lengthless block (for time / N RFT / N rounds: / chipper). The mirror case: part ONE lost its clock. '5 sets / 3 min run / 1 min rest' is read only by the last-resort fallbacks, which ran only when the cell had NO clock — and part two's For Time gave it one. Now, when nothing in part one (the lines above the rest) has a clock, the fallbacks run on part one alone. Note the interval's own '1 min rest' is not the boundary: the line after it does not open a lengthless block. ── 24.11.2026 (Noam approved): the fallback's clock and part two now run as ONE (partOneIntervalChain): 5 × 3′ run with 1′ rests between, the written 3′ rest instead of the fifth 1′, then 22 counting down = 44′.",
    expectTimers: ["3′/1′ ×5 · 3′ rest · TC 22′ (44′)", "TC 22′ · For Time"],
    expectTimerOrder: [["3′/1′ ×5 · 3′ rest · TC 22′ (44′)", "TC 22′ · For Time"]],
    forbidTimers: ["3′/1′ ×5"],
    rows: [["", "2"], ["CARDIO", "5 sets\n3 min run\n1 min rest\n\n2-3 min rest\nfor time:\n50 burpee\n50 wall ball\n\nt.c 22"]] },
  { name: "coach_q1_fixed_rest_one_clock_2026_11_22",
    note: "THE COACH, 22.11.2026 (page q1, voice note): with a FIXED rest between a part that has a length and a part that does not, she wants ONE clock that moves on its own — 'שזה רץ חמש עשרה דקות ואז זה אוטומטית ממשיך לשלוש דקות מנוחה, ואחרי שלוש דקות מנוחה יכול לרוץ לבד על הזמן הנותר'. So EMOM 15 (15 one-minute beats), the 3′ rest, then the for time counting DOWN from its cap (option B). chainFromTimeline used to refuse any chain whose work blocks differ in length (the uniform rule, Q3); the explicit phases schedule runs non-uniform lengths, so the uniform rule now guards only the flat chain. The for time alone stays behind it in ⏱↻, as it already did for uniform chains. The live cell with a RANGE rest ('2-3 min rest', comma_tc_live_cardio) was left as two clocks at first; the same evening she answered: a range is scheduled at its upper end (3′), one clock.",
    expectTimers: ["EMOM 15′ · 3′ rest · TC 22′ (40′)", "TC 22′ · For Time"],
    expectTimerOrder: [["EMOM 15′ · 3′ rest · TC 22′ (40′)", "TC 22′ · For Time"]],
    forbidTimers: ["EMOM 15′"],
    rows: [["", "CARDIO"],
           ["", "emom 15:\n1# 12-10 burpee\n2# 12-10 thrusters\n\n3 min rest\nfor time:\n2000 m run\n60 r. twist\n\nt.c- 22 min"]] },
  { name: "coach_q1_parts_of_different_lengths_2026_11_22",
    note: "Same answer (q1), the shapes Q3 asked about: a capped 12 RFT, a fixed 2:00 rest, then AMRAP 12 — lengths differ, so until 22.11 no chain and two clocks to start by hand. Now one clock, 14′ → 2′ → 12′. EMOM 10 / 2 min rest / EMOM 8 keeps both beats (10 + 8 one-minute phases). The staged negative control is its own fixture (coach_q1_staged_stays_two_clocks_2026_11_22).",
    expectTimers: ["TC 14′ · 2′ rest · AMRAP 12′ (28′)", "EMOM 10′ · 2′ rest · EMOM 8′ (20′)"],
    rows: [["", "a", "b"],
           ["", "t.c 14\n12 rft:\n10 burpee\n2:00 rest\namrap 12\n10 wall ball", "EMOM 10\n5 pull ups\n2 min rest\nEMOM 8\n10 push ups"]] },
  { name: "coach_q1_staged_stays_two_clocks_2026_11_22",
    note: "NEGATIVE CONTROL for the 22.11 parts-of-different-lengths chain: the same shape with 'ואז' (a staged hand-off — a 1000 m run with no clock sits between the rest and the AMRAP) is refused, two clocks as before. The athletes decide when the AMRAP starts (2026-08-10 rule). Its 2′ rest reaches no clock ON PURPOSE (ignoreFacts), exactly as before 22.11.",
    expectTimers: ["EMOM 10′", "AMRAP 12′"],
    forbidTimers: ["EMOM 10′ · 2′ rest · AMRAP 12′ (24′)"],
    ignoreFacts: ["2 min"],
    rows: [["", "c"],
           ["", "emom 10:\n10 burpee\n2 min rest\n1000 m run\nואז amrap 12:\n10 wall ball"]] },
  { name: "coach_q6_e2mom_bare_number_is_rounds_2026_11_22",
    note: "THE COACH, 22.11.2026 (page q6): 'E2MOM 6' is 6 ROUNDS — 'אהה עכשיו הבנתי את 6 — זה 12 דקות — לרוב אכתוב x'. Until 22.11 the bare number was read as total minutes (×3, 6′). With a unit it is still minutes ('E2MOM 12 min' = ×6). Her page spelling 'E2MOM 6:' (trailing colon) also lost the 6 and counted the two exercise lines instead — ×2, 4′. One reader for the three places (eXmomTotalSeconds).",
    expectTimers: ["E2MOM ×6 (12′)"],
    forbidTimers: ["E2MOM ×3 (6′)", "E2MOM ×2 (4′)"],
    rows: [["", "a", "b", "c"],
           ["", "E2MOM 6:\n10 burpee\n12 cal row", "E2MOM 6\n10 burpee\n12 cal row", "E2MOM 12 min\n10 burpee\n12 cal row"]] },
  { name: "coach_q5_sets_at_each_station_2026_11_22",
    note: "THE COACH, 22.11.2026 (page q5): 'x N sets' over numbered stations is N sets at EACH station. The same rule in the three spellings that carry a ×N (M:SS, 'N min', E2MOM). NEGATIVE CONTROLS: 'x 4 rounds' and a bare 'X3' (her 14.7 ruling) stay literal.",
    expectTimers: ["2:30 ×12", "2′ ×12 (24′ total)", "E2MOM ×9 (18′)", "2:30 ×4", "Every 2:00 ×3 (6′)"],
    rows: [["", "a", "b", "c", "d", "e"],
           ["", "every 2:30 x 4 sets\n1# 400 m run\n2# 15 wall ball\n3# 12 cal row", "every 2 min x 4 sets\n1# 10 burpee\n2# 10 thrusters\n3# 10 row", "E2MOM x 3 sets\n1# 10 burpee\n2# 10 thrusters\n3# 10 row", "every 2:30 x 4 rounds\n1# 400 m run\n2# 15 wall ball\n3# 12 cal row", "EVEY 2:00 X3\n1# 10 burpee\n2# 10 thrusters"]] },
  { name: "noam_q8_cap_words_2026_11_22",
    note: "Noam 2026-11-22 (roadmap Q8, page q4): 'time cap' / 'cap' / 'T.C.' with a trailing dot / 'N min cap' are the same as t.c. (A number-first cap in the MIDDLE of a header line, 'For Time, 14 min cap', is still missed — exactly like 'For Time, 14 min tc'; an older gap, recorded in equivalence-known.) One change, in TC_WORD, reaches every reader (badge, capSecondsFromLine both directions, the leading-duration guard, the group-letter guards). 'T.C. 14' was also read as group letter T. Each alone in its cell.",
    expectTimers: ["TC 12′ · For Time", "TC 14′ · For Time", "TC 14′ · For Time", "TC 14′ · For Time"],
    forbidTimers: ["For Time"],
    rows: [["", "1", "2", "3", "4"],
           ["", "FOR TIME:\n21-15-9 thrusters\ntime cap 12", "For Time (cap 14)\n21-15-9\nthrusters", "For Time\n21-15-9\nthrusters\nT.C. 14", "For Time\n21-15-9\nthrusters\n14 min cap"]] },
  { name: "noam_q6_block_name_length_no_x_2026_11_22",
    note: "Noam 2026-11-22 (roadmap Q6, page q5): 'פה לא צריך X' — a length beside a block's name is the block's clock, for every name (warm-ups only since 4.10). NEGATIVE CONTROLS: 'EVERY 2:30' is an interval, never a name (the guard this widening needed — it grew a ghost '2.5′ EVERY'); a unit is still required ('Row 500' has none).",
    expectTimers: ["6′ hip mobility", "10′ ריצה", "Every 2:30 ×6 (15′)"],
    forbidTimers: ["2.5′ EVERY", "500′ Row"],
    rows: [["", "1", "2", "3", "4"],
           ["", "hip mobility 6 min\n90/90 hip switch\npigeon stretch", "ריצה 10 דקות\nקצב נוח", "EVERY 2:30\n1# row\n2# bike\n3 sets", "Row 500\n10 burpee"]] },
  { name: "noam_bare_rest_is_minutes_2026_11_22",
    note: "Noam 2026-11-22 (roadmap Q11, page q7): 'usually there is no lone number of seconds of rest' — a rest number with no unit is MINUTES by default. 'AMRAP 10 / 2 rest / AMRAP 10' is now one clock with a 2′ rest. NEGATIVE CONTROL: beside a work in seconds (her real 'warm up : 2 sets / 30 sec work, 10 rest') the bare rest keeps the work's seconds.",
    expectTimers: ["AMRAP ×2 · 10′ work / 2′ rest", "30″/10″ ×8"],
    forbidTimers: ["AMRAP 10′"],
    rows: [["", "1", "2"],
           ["", "AMRAP 10\n10 burpee\n2 rest\nAMRAP 10\n10 wall ball", "30 sec work, 10 rest\nx8\nburpee"]] },
  { name: "noam_dash_stations_by_context_2026_11_22",
    note: "Noam 2026-11-22 (page q10): '1 -' alone looks like a rep range, so decide by CONTEXT — a '1 -' with a '2 -' below it is a numbered list = stations (badge + the rotation's station count: 'E2MOM x 3 sets' × 3 = ×9); a '1 - 5-10 …' with no '2 -' stays as it was. dashStationIdx is the one reader. NEGATIVE CONTROL in column 2.",
    expectTimers: ["E2MOM ×9 (18′)"],
    rows: [["", "1", "2"],
           ["", "E2MOM x 3 sets\n1 - 400 m run\n2 - 15 wall ball\n3 - 12 cal row", "1 - 5-10 burpees\n10 - 15 push ups"]] },
  { name: "noam_hebrew_part_letters_2026_11_22",
    note: "Noam 2026-11-22 (page q11): 'חלק א'' / 'חלק ב'' are parts, exactly like 'חלק 1' / 'חלק 2' — the same cell as Adiel's numeric one gives the same clocks. HE_PART_LETTER feeds PART_LABEL and partNumberOf; HE_END keeps 'חלק בתוך' out.",
    expectTimers: ["7:30 · 30″ ×5 → EMOM 5′", "P1 · 30″ ×5 (2:30)", "P2 · EMOM 5′"],
    rows: [["", "1"],
           ["", "חלק א': 5 סטים, 30 שניות\nחלק ב': EMOM 5\n10 burpee"]] },
  { name: "coach_q2_no_rest_line_two_clocks_2026_11_22",
    note: "THE COACH, 22.11.2026 evening (page 3 q2): with NO rest line between a part that has a length and a part that does not, she wants 'שני שעונים, אני מפעילה את השני' — two clocks, she starts the second when everyone is ready. That is what the board already did (partTwoStart needs a written rest line); this fixture locks it so a future chain rule cannot glue the two blocks together.",
    expectTimers: ["EMOM 15′", "TC 22′ · For Time"],
    expectTimerOrder: [["EMOM 15′", "TC 22′ · For Time"]],
    forbidTimers: ["EMOM 15′ · TC 22′ (37′)", "For Time"],
    rows: [["", "2"], ["CARDIO", "emom 15:\n1# 12-10 burpee\n2# 12-10 thrusters\nfor time:\n2000 m run\n60 r. twist\nt.c- 22 min"]] },
  { name: "coach_q3_foot_cap_over_all_parts_2026_11_22",
    note: "THE COACH, 22.11.2026 evening (page 3 q3), her September Friday sheet: 'Part 1 / 3 rounds … / Part 2 / 10 rounds … / TC: 35 min'. Her answer: 'לשני החלקים יחד' — ONE clock, part 1 then part 2, all inside 35 minutes. Before: the cap went to the last part only ('P2 · TC 35′'). The Q12 rule generalised once more: a cap bounds the block with no length of its own — when NO part has a length, that block is all of them (footCapOverAllParts). Cell 2 is the Hebrew-letter spelling. NEGATIVE CONTROLS: cell 3, part 1 has its own length (amrap 10) — each part keeps its own clock, the cap stays part 2's; cell 4, the cap is not the cell's last line (written inside part 1) — it stays part 1's.",
    expectTimers: ["TC 35′ · For Time", "TC 30′ · For Time", "P1 · AMRAP 10′", "P2 · TC 15′ · For Time", "P1 · TC 35′"],
    forbidTimers: ["P2 · TC 35′", "P2 · TC 30′", "TC 15′ · For Time"],
    rows: [["", "1", "2", "3", "4"],
           ["WOD", "Part 1\n3 rounds:\n30 Deadlift\n20 Wall Ball\n\nPart 2 - מחליפים אחרי סיבוב שלם!\n10 rounds:\n20m Shuttle Run\n\nTC: 35 min",
            "חלק א'\n3 rounds:\n30 Deadlift\nחלק ב'\n10 rounds\n20m Shuttle Run\nt.c 30",
            "Part 1: amrap 10\n10 burpees\n10 pull ups\nPart 2\nfor time:\n50 wall ball\n50 d.u\nt.c 15",
            "Part 1\n3 rounds:\n30 Deadlift\nTC: 35 min\nPart 2\n10 rounds\n20m Shuttle Run"]] },
  { name: "coach_q4_inner_amrap_is_the_top_amraps_2026_11_22",
    note: "THE COACH, 22.11.2026 evening (page 3 q4 + her note): she always writes 'ואז' / 'and then' for a staged hand-off, and — her note — '14 amrap ואז עוד פעם אמרפ: להתייחס רק להמרפ העליון אם זה באותו חלק, כי אמרפ אומר או כמה שיותר סבבים או כמה שיותר חזרות … אלא אם כן כתוב אמרפ עשר 2 דקות מנוחה ואז אמרפ 14'. A lengthless 'amrap:' inside a part that already has an AMRAP length is 'as many reps as possible' within THAT clock — no clock of its own; the part's AMRAP 14 runs from the part's start (run included). With a length and a rest between ('amrap 10 / 2 min rest / amrap 14') they are two blocks, chained. Both were already the board's behaviour; locked here.",
    expectTimers: ["AMRAP 14′", "AMRAP 10′ · 2′ rest · AMRAP 14′ (26′)"],
    forbidTimers: ["AMRAP 14′ · AMRAP"],
    rows: [["", "1", "2"],
           ["WOD", "part 2: amrap 14\n1000 m run\nואז amrap:\n20 squat jump",
            "amrap 10\n10 burpees\n2 min rest\namrap 14\n20 squat jump"]] },
  { name: "noam_interval_part_one_chained_2026_11_24",
    note: "NOAM, 24.11.2026 (approving the extension of the coach's page-3 q1 answer, 'שעון רציף עם 3 דקות, ⏭ אם מוכנים קודם'): a part one written as a work/rest INTERVAL joins the continuous clock exactly like an EMOM part one — part one's own intervals, the written rest, part two counting down from the cap written under it (partOneIntervalChain). Part one's clock is read from part one's lines ALONE. Cell 1: the on/off spelling. Cell 2: 'x3 sets' over three stations in part one = 9 intervals (q5), and part two '3 rounds:' with its t.c 15. Cell 3: a Hebrew rest line. NEGATIVE CONTROLS: cell 4, 'rest' with no number — the rest has no length, two clocks; cell 5, a staged part two ('ואז') — the athletes, not the sheet, decide when the next block starts (the chain's 2026-08-10 rule), two clocks.",
    expectTimers: ["30″/10″ ×3 · 2′ rest · TC 22′ (26′)", "30″/10″ ×9 · 2′ rest · TC 15′ (23′)", "30″/10″ ×3 · 3′ rest · TC 12′ (17′)",
                   "×3 · 30″ work / 10″ rest", "TC 22′ · For Time", "TC 15′", "TC 12′ · For Time"],
    expectTimerOrder: [["30″/10″ ×9 · 2′ rest · TC 15′ (23′)", "TC 15′"], ["×3 · 30″ work / 10″ rest", "TC 22′ · For Time"]],
    rows: [["", "1", "2", "3", "4", "5"],
           ["CARDIO", "30 on 10 off x3\n1# inch worm\n2# squat\n2 min rest\nfor time:\n2000 m run\nt.c 22",
            "30 sec work, 10 sec restx3 sets\n1# lunges\n2# push up\n3# hollow hold\n2 min rest\n3 rounds:\n400 m run\n20 wall ball\nt.c 15",
            "30 sec work, 10 sec rest x3\n1# inch worm\n2# squat\n3 דקות מנוחה\nfor time:\n50 burpee\nt.c 12",
            "30 sec work, 10 sec rest x3\n1# inch worm\n2# squat\nrest\nfor time:\n2000 m run\nt.c 22",
            "30 sec work, 10 sec rest x3\n1# inch worm\n2# squat\n2 min rest\nfor time:\n2000 m run\nואז\n60 r. twist\nt.c 22"]] },
  { name: "coach_q5_sets_each_station_work_rest_2026_11_24",
    note: "THE COACH's q5 rule (22.11.2026: 'x N sets' over numbered stations = N AT EACH station) in the WORK/REST readers, 24.11.2026 (Noam approved). Until then it lived only in the every / EXMOM readers. Cell 1: the spaced 'x 3 sets' stays on one line, so the single-line reader owns it: 3 × 3 stations = ×9. Cell 2: the bare 'x3' (no 'sets') stays literal — the same answer. Cell 3: the on/off spelling, 'x2 sets' over two stations = ×4.",
    expectTimers: ["×9 · 30″ work / 10″ rest", "×3 · 30″ work / 10″ rest", "30″/10″ ×4"],
    forbidTimers: ["30″/10″ ×2"],
    rows: [["", "1", "2", "3"],
           ["CARDIO", "30 sec work, 10 sec rest x 3 sets\n1# lunges\n2# push up\n3# hollow hold",
            "30 sec work, 10 sec rest x3\n1# lunges\n2# push up\n3# hollow hold",
            "30 on 10 off x2 sets\n1# burpee\n2# air squat"]] },
  { name: "coach_q2_no_rest_line_after_interval_2026_11_24",
    note: "THE COACH, 22.11.2026 evening (page 3 q2): with NO rest line between a part that has a length and a for time, 'שני שעונים, אני מפעילה את השני'. After an EMOM (coach_q2_no_rest_line_two_clocks_2026_11_22) and an on/off interval (cell 2) that was already so. After a SINGLE-LINE interval it was not: the reader returned early and the for time with its cap vanished (cells 1, 3, 4, 5 — capped, uncapped, an RFT, minutes). After '5 sets / 3 min run / 1 min rest' it was the other way round (cell 6): partTwoStart took the interval's OWN '1 min rest' as the boundary, so part one lost its clock; now the rest stays part one's when the run/rest interval reads only with it. Noam, 24.11.2026: 'תתקן'. Nothing is chained in any cell — there is no rest between the parts.",
    expectTimers: ["×3 · 30″ work / 10″ rest", "TC 22′ · For Time", "30″/10″ ×3", "For Time", "TC 15′ · 3 RFT", "×4 · 4′ work / 1′ rest", "TC 12′ · For Time", "3′/1′ ×5"],
    expectTimerOrder: [["×3 · 30″ work / 10″ rest", "TC 22′ · For Time"], ["30″/10″ ×3", "TC 22′ · For Time"], ["×3 · 30″ work / 10″ rest", "For Time"],
                       ["×3 · 30″ work / 10″ rest", "TC 15′ · 3 RFT"], ["×4 · 4′ work / 1′ rest", "TC 12′ · For Time"], ["3′/1′ ×5", "TC 22′ · For Time"]],
    forbidTimers: ["3′ run", "3′/1′ ×5 · 1′ rest · TC 22′ (41′)"],
    rows: [["", "1", "2", "3", "4", "5", "6"],
           ["CARDIO", "30 sec work, 10 sec rest x3\n1# inch worm\n2# squat\nfor time:\n2000 m run\n60 r. twist\nt.c 22",
            "30 on 10 off x3\n1# inch worm\n2# squat\nfor time:\n2000 m run\nt.c 22",
            "30 sec work, 10 sec rest x3\n1# inch worm\n2# squat\nfor time:\n2000 m run",
            "30 sec work, 10 sec rest x3\n1# inch worm\n2# squat\n3 RFT:\n400 m run\n20 wall ball\nt.c 15",
            "4 min work, 1 min rest x4\nrow\nfor time:\n50 burpee\nt.c 12",
            "5 sets\n3 min run\n1 min rest\nfor time:\n50 burpee\n50 wall ball\nt.c 22"]] },
  { name: "q9_cap_beside_amrap_stays_open",
    note: "NEGATIVE CONTROL for the part-two rule. 'AMRAP 10 / burpee / 16 min tc' has no written rest and no lengthless block, so her 20.11 answer does not reach it: TIMER_ROADMAP Q9 is still open and the cap still reaches no clock, deliberately (ignoreFacts). If this ever grows a 'TC 16′', the part-two gate has widened past what she said.",
    expectTimers: ["AMRAP 10′"],
    forbidTimers: ["TC 16′"],
    ignoreFacts: ["16 min tc", "16 min"],
    rows: [["", "2"], ["CARDIO", "AMRAP 10\n10 burpee\n10 wall ball\n16 min tc"]] },
];

// ─────────────────────────────────────────────────────────────────────────
// Badge assertions — a TRUE correctness guard (not just change-detection).
// parseLine() is the per-line classifier that decides the teal station badge.
// Regression fixed 2026-07-04: a station line ("A2.") that mentions a format
// keyword ("Metcon") was mis-classified as an instruction and lost its badge.
//   group-badge    = A/B/C group letters (e.g. "A.")
//   subgroup-badge = A1/B2 sub-stations  (e.g. "A1", "A2.")
//   none           = plain line / instruction (must NOT get a station badge)
// ─────────────────────────────────────────────────────────────────────────
const BADGE_CHECKS = [
  { line: "A. Deadlift Prog-8 min", expect: "group-badge" },
  { line: "A1 Lift Drop Reset (For Strength)", expect: "subgroup-badge" },
  { line: "A2. T&GO (For Metcon)", expect: "subgroup-badge" },   // the fixed case
  { line: "B2. AMRAP style set", expect: "subgroup-badge" },      // station + keyword
  { line: "E2MOM x 6", expect: "none" },                          // instruction, NOT a station
  { line: "e2momx", expect: "none" },                             // dangling-x shorthand → still an instruction
  { line: "AMRAP 12", expect: "none" },                           // pure instruction
  { line: "Set 1: 5 Reps", expect: "group-badge" },               // per-set lift wave → SET badge
  { line: "Set 3: 1 Rep", expect: "group-badge" },                // singular "Rep" too
  { line: "Set up the platform", expect: "none" },                // prose, not a set (no digit after "set")
  { line: "partner 2: max reps:", expect: "group-badge" },        // team-WOD partner → PARTNER badge
  { line: "1 partner: 12 cal", expect: "group-badge" },           // number-first form, same badge
  { line: "partner 3: plank hold", expect: "group-badge" },       // no colon, still a partner
  { line: "partnership drill", expect: "none" },                  // prose, not a partner (\\b guard)
  { line: "cashout -", expect: "group-badge" },                  // the work after the reps, INSIDE the cap (Noam 2026-08-27) → CASHOUT divider
  { line: "Cash Out: 40 hanging leg raises", expect: "group-badge" }, // two words + colon, same block
  { line: "cash-out", expect: "group-badge" },                    // hyphenated spelling
  { line: "cashout station drill", expect: "group-badge" },       // still a cashout even with words after it
  { line: "cash register", expect: "none" },                      // prose: "cash" alone must NOT badge
  { line: "#1", expect: "station" },                              // hash-first station marker (coach's 2026-07-19 sheet)
  { line: "#2", expect: "station" },                              // hash-first station marker
  { line: "1#", expect: "station" },                              // number-first still works
  { line: "2+3#", expect: "station" },                            // merged station still works
  { line: "12 Pike Leg Lifts", expect: "none" },                  // a leading rep count is NOT a station (no #), and not a set number either (no separator)
  { line: "1.5 REPS- 70-75%", expect: "setnum" },                 // set 1 written tight — the 2026-09-03 fix
  { line: "2- 4 REPS- 77-80%", expect: "setnum" },                // its sibling, unchanged
  { line: "4- MAX REPS 70 %", expect: "setnum" },                 // "max reps" form of the same wave
  { line: "1.5 pood kb swing", expect: "none" },                  // decimal + UNIT stays a decimal
  { line: "1.5 km run", expect: "none" },                         // …and so does a distance
  { line: "0.5 mile run", expect: "none" },
  { line: "rx+ 4000 m run", expect: "rx" },                       // inline RX+ scaling marker → blue rx-badge (coach's 2026-07-27 sheet)
  { line: "800 m run rx", expect: "rx" },                         // bare "rx" as a standalone word, any position
  { line: "prx machine work", expect: "none" },                   // "rx" inside a word must NOT badge (\brx\b guard)
  { line: "d.u", expect: "none" },                                // DOUBLE UNDERS initials — not group "D" (coach's 2026-09-10 CARDIO cell)
  { line: "d.u.", expect: "none" },                               // …trailing period too
  { line: "d.u's", expect: "none" },                              // …and the plural she sometimes writes
  { line: "D-U", expect: "none" },                                // …hyphen spelling
  { line: "D. Upper body", expect: "group-badge" },               // ⚠️ CONTROL: a REAL group D still wins (the \b after the "u" is what draws the line)
  { line: "D. Ukemi drills", expect: "group-badge" },             // …control 2: "U" starting a word is not the abbreviation
  { line: "12/10 cal row/bike", expect: "none" },                 // calories M/F = work, not a load: a regular exercise line (Noam 2026-10-12)
  { line: "15/12 cal", expect: "none" },
  { line: "20/15 reps", expect: "none" },
  { line: "24/16 kb swing", expect: "rx-pill" },                  // ⚠️ CONTROL: a load pair keeps its blue pill
  { line: "rx: 42.5/ 35", expect: "rx-pill" },                    // …and so does the rx line itself
];

// ─────────────────────────────────────────────────────────────────────────
// Duration badges must cover the WHOLE number, fraction included.
// Regression fixed 2026-09-03: "2.5 min rest" painted a red "5 min" badge —
// `\b(\d+)\s*min` matched the FRACTION, because the \b sits between "." and
// "5". A WRONG duration on the gym TV, not a missing badge. All seven badge
// sites now build their number from the shared `DUR_NUM`; these checks assert
// the badged TEXT, which no golden and no BADGE_CHECK can see (both look at
// which CLASS a line got, never at what the badge says).
// ─────────────────────────────────────────────────────────────────────────
const TIME_BADGE_CHECKS = [
  { line: "2.5 min rest", expect: ["2.5 min"] },        // the fixed case
  { line: "2 min rest", expect: ["2 min"] },            // integer control
  { line: "30.5 sec rest", expect: ["30.5 sec"] },      // …same for seconds
  { line: "45 sec rest", expect: ["45 sec"] },
  { line: "work: 1.5 min", expect: ["1.5 min"] },       // work/hold path
  { line: "hold: 0.5 min", expect: ["0.5 min"] },       // leading "0." too
  { line: "part 2: 8.5 min total", expect: ["8.5 min"] },  // part-header path
  { line: "part 3: 8 min total", expect: ["8 min"] },
  { line: "t.c 7.5", expect: ["7.5"] },                 // decimal time cap
  { line: "t.c 37", expect: ["37"] },
  { line: "t.c 12:00", expect: ["12:00"] },             // the :mm tail stays whole
  { line: "AMRAP 2.5 min", expect: ["AMRAP", "2.5 min"] },
  { line: "18 min amrap", expect: ["18 min", "amrap"] },
  { line: "3000 m run", expect: [] },                   // METRES are never minutes
  { line: "1.5 pood kb swing", expect: [] },            // a load is not a duration
  { line: "1.5 REPS- 70-75%", expect: [] },             // the set-number fix stays amber
  // Hebrew rest (2026-10-01): the clock reads it, so the board must paint it
  // as a duration — not an amber rep count on the "2".
  { line: "2 דקות מנוחה", expect: ["2 דקות"] },
  { line: "מנוחה 90 שניות", expect: ["90 שניות"] },
  { line: "1:30 מנוחה", expect: ["1:30"] },
  { line: "מנוחה של דקה", expect: ["דקה"] },
  { line: "דקתיים מנוחה", expect: ["דקתיים"] },
  // ── Plan step 3 (2026-10-01): ONE duration pass, before the rep pass, on
  // every category. Each of these showed the duration as an amber REP count
  // (or nothing) while the clock read it as time.
  { line: "work: 40 sec", expect: ["40 sec"] },
  { line: "Work - 45 sec", expect: ["45 sec"] },
  { line: "work: 2 min", expect: ["2 min"] },
  { line: "hold: 30 sec", expect: ["30 sec"] },
  { line: "1 minute rest", expect: ["1 min"] },
  { line: "2 mins rest", expect: ["2 min"] },
  { line: "rest 2 min", expect: ["2 min"] },
  { line: "30 secs plank", expect: ["30 sec"] },
  { line: "30 שניות פלאנק", expect: ["30 שניות"] },
  { line: "2 דקות ריצה", expect: ["2 דקות"] },
  { line: "5 סטים, 30 שניות", expect: ["30 שניות"] },
  { line: "Part 1: amrap 14", expect: ["amrap", "14"] },
  { line: "AMRAP 12", expect: ["AMRAP", "12"] },
  { line: "EMOM 10", expect: ["EMOM", "10"] },
  { line: "A. 12 min amrap", expect: ["12 min", "amrap"] },
  { line: "Set 1: 30 sec hold", expect: ["30 sec"] },
  { line: "10 burpees", expect: [] },                         // a rep count stays a rep count
  { line: "3000 m run", expect: [] },
  { line: "30 שניות עבודה, 10 שניות מנוחה x8", expect: ["30 שניות", "10 שניות"] },
  { line: "עבודה 40 שניות", expect: ["40 שניות"] },
];

// ─────────────────────────────────────────────────────────────────────────
// Station-number category consistency — a WITHIN-category correctness guard.
// The red/orange/cyan badge split is intentional and must never be flattened
// (see memory: badge colours are semantic). What IS a bug is four SIBLING
// station markers rendering in different categories. On the coach's 2026-08-04
// CARDIO cell, "1.", "3.", "4." were red time-badges on white exercise lines
// while "2. amrap :" became an all-orange sub-header — the trailing ":" (and
// the AMRAP keyword) hijacked the line before it got its number badge, exactly
// like the "A1. 4 Sets Of:" bug fixed in d656ec4.
// Every line in a group must resolve to the SAME parseLine type AND carry the
// leading "N." badge — the orange station-badge since 2026-10-01 (decision 1:
// station numbers get their own colour, no longer the duration red).
// ─────────────────────────────────────────────────────────────────────────
const STATION_CATEGORY_GROUPS = [
  { name: "cardio 1./2./3./4. (coach 2026-08-04)",
    lines: ["1. 600 m row+", "2. amrap :", "3. 600 run+", "4. 20 v-ups"] },
  { name: "numbered station + trailing colon / format keyword",
    lines: ["1. 400 meter run", "2. for time:", "3) tabata", "4. 30 cal row"] },
  // Bare-numbered SET wave (coach 2026-09-03). Same within-category rule, other
  // badge colour: these siblings are amber rep-numbers, not the red "N." of a
  // station list, because "2-"/"3-"/"4-" have always rendered amber and the
  // odd-one-out "1.5 REPS-" had to join THEM. `badge: "rep"` says which.
  { name: "bare-numbered set wave 1./2-/3-/4- (coach 2026-09-03)",
    badge: "rep",
    lines: ["1.5 REPS- 70-75%", "2- 4 REPS- 77-80%", "3- 3 REPS- 82-85%", "4- MAX REPS 70 %"] },
  // "#"-marked stations (coach's EMOM 10 alternating, 2026-09-30): the even line
  // ended in ":" and became an all-amber sub-header beside a badged white sibling.
  { name: "# stations, one ending in ':' (coach 2026-09-30)",
    badge: "station",
    lines: ["1# Odd: 3-6 HSPU (scale: box HSPU or push-ups)", "2# Even: 20-30 sec HOLD:"] },
  { name: "hash-first stations, one ending in ':'",
    badge: "station",
    lines: ["#1 12 cal row", "#2 max hold:"] },
];

const stable = (o) => JSON.stringify(o, null, 2);
function firstDiff(a, b) {
  const la = a.split("\n"), lb = b.split("\n");
  for (let i = 0; i < Math.max(la.length, lb.length); i++)
    if (la[i] !== lb[i]) return `  line ${i + 1}:\n    golden: ${la[i] ?? "(none)"}\n    actual: ${lb[i] ?? "(none)"}`;
  return "  (whitespace-only difference)";
}

// Playwright's own Chromium if installed, else the system Chrome/Edge (no download needed).
const browser = await chromium.launch().catch(() => chromium.launch({ executablePath: CHROME }));
const context = await browser.newContext();
await context.route("**/*", (r) => (r.request().url().startsWith("file:") ? r.continue() : r.abort()));

// ── Badge assertion pass (correctness guard) ──
const badgeFails = [];
const timeBadgeFails = [];
const stationCatFails = [];
{
  const page = await context.newPage();
  await page.goto(INDEX, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof window.parseLine === "function", { timeout: 8000 });
  const got = await page.evaluate((checks) =>
    checks.map((c) => {
      const html = (window.parseLine(c.line) || {}).html || "";
      // A station marker ("1#", "#1", "2+3#") gets the orange rep-number badge;
      // it's distinguished from a plain leading rep count ("12 reps", also
      // rep-number) by the "#" inside the span.
      // Since 2026-10-01 (decision 1) every station NUMBER has its own
      // station-badge (filled orange): "1#", "#1", "2+3#", and "1." / "1)".
      if (/station-badge">[^<]*#/.test(html)) return { line: c.line, expect: c.expect, actual: "station" };
      // The inline Rx/Rx+ scaling marker gets its own blue rx-badge span.
      // The whole-line blue 💊 prescription pill (rx line, or a load pair "24/16 kb").
      if (html.includes("💊")) return { line: c.line, expect: c.expect, actual: "rx-pill" };
      if (/rx-badge/.test(html)) return { line: c.line, expect: c.expect, actual: "rx" };
      // A leading item NUMBER that carries its separator ("1.", "2-") — the set /
      // station numbering of a numbered list, amber like a rep count. The
      // separator is what distinguishes it from a plain leading rep count
      // ("12 Pike Leg Lifts", also rep-number, no separator).
      if (/^<span class="rep-number">\d+[.\-]<\/span>/.test(html)) return { line: c.line, expect: c.expect, actual: "setnum" };
      const m = html.match(/(group-badge|subgroup-badge)/);
      return { line: c.line, expect: c.expect, actual: m ? m[1] : "none" };
    }), BADGE_CHECKS);
  for (const g of got) if (g.actual !== g.expect) badgeFails.push(g);

  // ── Duration-badge text (the badge must cover the whole number) ──
  const timeBadgeGot = await page.evaluate((checks) =>
    checks.map((c) => ({
      line: c.line,
      expect: c.expect,
      actual: [...((window.parseLine(c.line) || {}).html || "")
        .matchAll(/<span class="time-badge">([^<]*)<\/span>/g)].map((m) => m[1]),
    })), TIME_BADGE_CHECKS);
  for (const g of timeBadgeGot)
    if (JSON.stringify(g.actual) !== JSON.stringify(g.expect))
      timeBadgeFails.push(`"${g.line}" → badged ${JSON.stringify(g.actual)}, expected ${JSON.stringify(g.expect)}`);

  // ── Station-number category consistency (within-category guard) ──
  const catGot = await page.evaluate((groups) =>
    groups.map((g) => ({
      name: g.name,
      badge: g.badge,
      rows: g.lines.map((line) => {
        const p = window.parseLine(line) || {};
        return {
          line,
          type: p.type,
          // the leading number badge every sibling must carry — red "N." for a
          // station list, amber "N."/"N-" for a bare-numbered set wave, amber
          // "N#"/"#N" for a #-marked station list
          // Decision 1 (Noam, 2026-10-01): station numbers get their OWN
          // colour, the filled orange station-badge, instead of borrowing the
          // duration red ("1.") or the rep amber ("1#").
          numBadge: (g.badge === "rep"     ? /^<span class="rep-number">\d+[.\-]<\/span>/
                   : g.badge === "station" ? /^<span class="station-badge">[^<]*#[^<]*<\/span>/
                   : /^<span class="station-badge">\d+\.<\/span>/).test(p.html || ""),
        };
      }),
    })), STATION_CATEGORY_GROUPS);
  for (const g of catGot) {
    const types = [...new Set(g.rows.map((r) => r.type))];
    if (types.length > 1)
      stationCatFails.push(`${g.name}: siblings landed in different categories → ` +
        g.rows.map((r) => `"${r.line}"=${r.type}`).join(", "));
    const noBadge = g.rows.filter((r) => !r.numBadge).map((r) => `"${r.line}"`);
    if (noBadge.length)
      stationCatFails.push(`${g.name}: missing the leading ${g.badge === "station" ? 'station "N#"' : g.badge === "rep" ? 'amber "N."' : 'station "N."'} badge → ${noBadge.join(", ")}`);
  }
  await page.close();
}

// ── Layout assertion pass (group cohesion — a TRUE correctness guard) ──
// The parse/timer goldens don't see the newspaper-column split, so this pass
// renders a fixture and inspects the actual columns. Guards the 2026-07-08 bug:
// a single A. group (A1/A2 sub-stations + detail lines) must stay ONE atomic
// column — never torn A1|A2 across two columns — and an inline `@75%` load must
// stay on its line.
// ── Plan step 3 (2026-10-01): a STRUCTURAL line is never a note ──
// isNoteLine moved Hebrew-dominant group / set / station headers BELOW the
// exercises they open ("A. סקוואט אחורי" rendered after its own 5x5).
const NOTE_NEVER_STRUCTURAL = ["*5 pull up", "A. סקוואט אחורי", "A1. סקוואט אחורי", "Set 2: מקסימום", "סט 1: 5 חזרות",
  "תחנה 1: חתירה 500", "B. t.c 12", "1. ריצה 400", "1# חתירה", "#2 סקוואט"];
// ...and the notes it must keep (the positive case, so the guard can't just
// switch notes off): her Hebrew explanation, a * note, a goal line.
const NOTE_STILL_NOTE = ["*המטרה לצבור כמה שיותר", "מטרה: לא לעצור", "נשארים בכל תחנה ארבע סטים", "* scale to ring rows", "*20 sec rest between"];
// ── Decision 1 (2026-10-01): counts get their OWN colour (count-badge) ──
const COUNT_BADGE_CHECKS = [
  { line: "5 sets", expect: "×5" }, { line: "x 3", expect: "×3" }, { line: "× 4", expect: "×4" },
];
const structFails = [];
{
  const page = await context.newPage();
  await page.goto(INDEX, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof window.isNoteLine === "function", { timeout: 8000 });
  const r = await page.evaluate(([a, b, c]) => ({
    wrongNote: a.filter((l) => window.isNoteLine(l)),
    lostNote: b.filter((l) => !window.isNoteLine(l)),
    count: c.map((x) => ({ ...x, got: ((window.parseLine(x.line).html || "").match(/<span class="count-badge">([^<]*)<\/span>/) || [])[1] || null })),
  }), [NOTE_NEVER_STRUCTURAL, NOTE_STILL_NOTE, COUNT_BADGE_CHECKS]);
  for (const l of r.wrongNote) structFails.push(`structural line classified as a NOTE (moves below its block): "${l}"`);
  for (const l of r.lostNote) structFails.push(`a real note is no longer a note: "${l}"`);
  for (const x of r.count) if (x.got !== x.expect) structFails.push(`count "${x.line}" → count-badge ${JSON.stringify(x.got)}, expected "${x.expect}"`);
  await page.close();
}

const layoutFails = [];
{
  const benchRows = FIXTURES.find((f) => f.name === "superset_group_cohesion").rows;
  const page = await context.newPage();
  await page.goto(INDEX, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => typeof window.parseAppsScriptData === "function" && typeof window.renderWorkout === "function",
    { timeout: 8000 }
  );
  const blocks = await page.evaluate((rows) => {
    window.renderWorkout(window.parseAppsScriptData(rows));
    const area = document.getElementById("wodArea");
    const txt = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();
    const out = [];
    area.querySelectorAll(".flow-span, .flow-col.part-block").forEach((block) => {
      const hdr = block.querySelector(".flow-section-header");
      const cols = block.querySelectorAll(".flow-col");
      const rec = { header: hdr ? txt(hdr) : null, cols: [] };
      if (cols.length) cols.forEach((c) => rec.cols.push([...c.querySelectorAll(".exercise-line")].map(txt)));
      else rec.cols.push([...block.querySelectorAll(".exercise-line")].map(txt));
      out.push(rec);
    });
    return out;
  }, benchRows);
  await page.close();

  const p2 = blocks.find((b) => b.header === "2");
  if (!p2) layoutFails.push("part '2' block not rendered");
  else {
    if (p2.cols.length !== 1) layoutFails.push(`part '2' split into ${p2.cols.length} columns — superset torn`);
    const a1col = p2.cols.find((c) => c.some((l) => /A1\b/.test(l)));
    if (a1col && !a1col.some((l) => /A2\b/.test(l))) layoutFails.push("A1 and A2 landed in different columns");
    const flat = p2.cols.flat();
    if (flat.some((l) => l.trim() === "75%")) layoutFails.push("'75%' split onto its own line — inline @load torn");
    if (!flat.some((l) => /6 reps @?75%/.test(l))) layoutFails.push("'x 6 reps @75%' not kept as one line");
  }

  // ── "≥3 real lines per side, never one line beside nine" ──
  // The coach's 2026-09-10 CARDIO cell. The A group is atomic (group cohesion),
  // so the ONLY break available splits a 2-line head off a 7-line group. That
  // shape is the thing the balance rule exists to prevent, so the section must
  // render as ONE column. A badge check cannot see this: the D badge could come
  // back and this would still pass, and the split could come back with the badge
  // gone — the two halves of the fix need two assertions.
  // The floor is deliberately conditional on `segReal <= MAX_PER_COL`; a segment
  // whose REAL content genuinely overflows must still break, however lopsidedly.
  const duRows = FIXTURES.find((f) => f.name === "du_is_not_group_d").rows;
  const page2 = await context.newPage();
  await page2.goto(INDEX, { waitUntil: "domcontentloaded" });
  await page2.waitForFunction(
    () => typeof window.parseAppsScriptData === "function" && typeof window.renderWorkout === "function",
    { timeout: 8000 }
  );
  const du = await page2.evaluate((rows) => {
    window.renderWorkout(window.parseAppsScriptData(rows));
    const area = document.getElementById("wodArea");
    const txt = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();
    // Section "1" specifically — a single-column section renders AS a
    // .flow-col.part-block (no nested .flow-col children), hence `|| 1`.
    const block = [...area.querySelectorAll(".flow-span, .flow-col.part-block")].find((b) => {
      const h = b.querySelector(".flow-section-header");
      return h && txt(h) === "1";
    });
    if (!block) return { nCols: -1, lines: [] };
    return {
      nCols: block.querySelectorAll(".flow-col").length || 1,
      lines: [...block.querySelectorAll(".exercise-line")].map((l) => ({
        t: txt(l), grp: /group-badge/.test(l.innerHTML),
      })),
    };
  }, duRows);
  await page2.close();

  // Name the REAL reason: with the bug present the section header is not "1" at
  // all — "skill:" gets promoted into it (the promotion needs ≥2 group lines, and
  // the phantom group D was the second), so the block lookup misses entirely.
  // Reporting that as "split into -1 columns" would send the next reader hunting
  // in the splitter for a bug that lives in the group rule.
  if (du.nCols === -1) layoutFails.push('section "1" not found — its header was renamed (the "skill:" promotion needs 2 group lines; a phantom group D is the classic second)');
  else if (du.nCols !== 1) layoutFails.push(`"skill:/d.u" cell split into ${du.nCols} columns — 2 lines beside 7`);
  const duLine = du.lines.find((l) => /^d\.?\s*u$/i.test(l.t.replace(/\s+/g, "")));
  if (!duLine) layoutFails.push('"d.u" line not rendered at all');
  else if (duLine.grp) layoutFails.push('"d.u" carries a group badge — the D was split off the initials again');
  if (!du.lines.some((l) => l.grp && /Double unders/i.test(l.t)))
    layoutFails.push('the REAL group header "A - Double unders:" lost its badge');

  // ── Notes below the workout (coach 2026-09-22) ──
  // Each block's note lines render LAST in that block, as .note-line, the first
  // one opening the notes (.notes-start); look-alikes stay exercises. Checked on
  // the multi-cell flow layout AND on a single-cell row (the spread-card path),
  // since the two render paths were wired separately.
  const noteRows = FIXTURES.find((f) => f.name === "notes_below_workout").rows;
  const page3 = await context.newPage();
  await page3.goto(INDEX, { waitUntil: "domcontentloaded" });
  await page3.waitForFunction(
    () => typeof window.parseAppsScriptData === "function" && typeof window.renderWorkout === "function",
    { timeout: 8000 }
  );
  const renderNotes = (rows) => page3.evaluate((rows) => {
    window.renderWorkout(window.parseAppsScriptData(rows));
    const txt = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();
    return [...document.querySelectorAll("#wodArea .exercise-line")]
      .filter((l) => txt(l))
      .map((l) => ({ t: txt(l), note: l.classList.contains("note-line"), start: l.classList.contains("notes-start") }));
  }, rows);
  const flow = await renderNotes(noteRows);
  const single = await renderNotes([noteRows[0].slice(0, 2), [noteRows[1][0], noteRows[1][2]]]);
  await page3.close();

  const find = (ls, re) => ls.findIndex((l) => re.test(l.t));
  const expectNote = (ls, re, where, { start = false, after = [] } = {}) => {
    const i = find(ls, re);
    if (i < 0) return layoutFails.push(`notes[${where}]: ${re} not rendered`);
    if (!ls[i].note) layoutFails.push(`notes[${where}]: "${ls[i].t}" should be a note line`);
    if (start && !ls[i].start) layoutFails.push(`notes[${where}]: "${ls[i].t}" should open the notes block`);
    for (const a of after) {
      const j = find(ls, a);
      if (j > i) layoutFails.push(`notes[${where}]: "${ls[i].t}" renders above the work line ${a}`);
    }
  };
  const expectWork = (ls, re, where) => {
    const i = find(ls, re);
    if (i < 0) layoutFails.push(`notes[${where}]: ${re} not rendered`);
    else if (ls[i].note) layoutFails.push(`notes[${where}]: "${ls[i].t}" is an exercise, not a note`);
  };
  expectNote(flow, /המטרה/, "flow", { start: true, after: [/^4# rest/] });
  expectNote(flow, /^RX 22\.5/, "flow", { start: true, after: [/^50 d\.u/, /^1000-800/] });
  expectNote(flow, /^t\.c 20/, "flow", { after: [/^50 d\.u/] });
  expectNote(flow, /^TC: 35/, "flow", { start: true, after: [/^20m Shuttle/] });
  expectWork(flow, /^row\/ run/, "flow");
  expectWork(flow, /^20 wall ball \(rx/, "flow");
  expectWork(flow, /^Part 2- מחליפים/, "flow");
  expectWork(flow, /^for time:/, "flow");
  expectNote(single, /^RX 22\.5/, "single-cell", { start: true, after: [/^50 d\.u/] });
  expectWork(single, /^row\/ run/, "single-cell");

  // ── A lead-in never ends a column (coach's live sheet 2026-09-27) ──
  const leadRows = FIXTURES.find((f) => f.name === "leadin_never_ends_column").rows;
  const page4 = await context.newPage();
  await page4.goto(INDEX, { waitUntil: "domcontentloaded" });
  await page4.waitForFunction(
    () => typeof window.parseAppsScriptData === "function" && typeof window.renderWorkout === "function",
    { timeout: 8000 }
  );
  const cols = await page4.evaluate((rows) => {
    window.renderWorkout(window.parseAppsScriptData(rows));
    const txt = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();
    // Every rendered column, as its list of non-empty line texts.
    return [...document.querySelectorAll("#wodArea .flow-col")]
      .map((c) => [...c.querySelectorAll(".exercise-line")].map(txt).filter(Boolean));
  }, leadRows);
  await page4.close();
  const colOf = (re) => cols.findIndex((c) => c.some((t) => re.test(t)));
  const sameCol = (a, b, why) => {
    const i = colOf(a), j = colOf(b);
    if (i < 0 || j < 0) layoutFails.push(`lead-in: ${i < 0 ? a : b} not rendered`);
    else if (i !== j) layoutFails.push(`lead-in: ${why} — "${a.source}" and "${b.source}" in different columns`);
  };
  sameCol(/^skill:$/, /^Jumping Rope/, 'CARDIO 1: "skill:" stranded beside its section');
  sameCol(/^3 rounds:$/, /^30 Deadlift$/, 'WOD 2: "3 rounds:" torn from its exercises');
  sameCol(/^Part 1$/, /^30 Deadlift$/, 'WOD 2: "Part 1" torn from its exercises');
  for (const c of cols) {
    const last = c[c.length - 1];
    if (last && /:\s*$/.test(last)) layoutFails.push(`lead-in: a column ends on "${last}"`);
  }
}

// ── Column labels are HER column numbers (2026-10-12) ──
// Reported that week: "what was entered in column 3 showed up in column 2".
// renderWorkout renumbered numeric headers 1,2,3… to close gaps, so a row with
// an empty column 2 put column 3's work under "2". Each block must sit under
// the number of the column it was written in.
{
  const page5 = await context.newPage();
  await page5.goto(INDEX, { waitUntil: "domcontentloaded" });
  await page5.waitForFunction(() => typeof window.renderWorkout === "function", { timeout: 8000 });
  const W1 = "7 min warmup\n2 - 3 rounds:\n10 cossack squats\n10 air squats";
  const W2 = "Strength:\nBack Squat\nevery 2:30 x 5\n5 reps @ 70%";
  const W3 = "Metcon:\nfor time\n7 rft:\n8 thrusters\n10 ttb";
  const CASES = [
    ["column 2 empty", [["b", "", "1", "2", "3"], ["", "WOD", W1, "", W3], ["", "CARDIO", "tabata\nair squat", "amrap 18\n20 burpee", "cash out\n20 sit ups"]],
      { WOD: [["1", "7 min warmup"], ["3", "Metcon:"]], CARDIO: [["1", "tabata"], ["2", "amrap"], ["3", "CASHOUT"]] }],
    ["column 2 only spaces", [["b", "", "1", "2", "3"], ["", "WOD", W1, "   ", W3]],
      { WOD: [["1", "7 min warmup"], ["3", "Metcon:"]] }],
    ["column 1 empty", [["b", "", "1", "2", "3"], ["", "WOD", "", W2, W3]],
      { WOD: [["2", "Strength:"], ["3", "Metcon:"]] }],
    ["CARDIO column 2 empty under a full WOD", [["b", "", "1", "2", "3"], ["", "WOD", W1, W2, W3], ["", "CARDIO", "tabata\nair squat", "", "cash out\n20 sit ups"]],
      { WOD: [["1", "7 min"], ["2", "Strength:"], ["3", "Metcon:"]], CARDIO: [["1", "tabata"], ["3", "CASHOUT"]] }],
  ];
  for (const [name, rows, want] of CASES) {
    const got = await page5.evaluate((rows) => {
      window.renderWorkout(window.parseAppsScriptData(rows));
      const out = {};
      for (const r of document.querySelectorAll("#wodArea .workout-row")) {
        out[r.dataset.section] = [...r.querySelectorAll(".part-block")].map((b) => {
          const h = b.querySelector(".flow-section-header");
          const first = [...b.querySelectorAll(".exercise-line")].map((e) => (e.textContent || "").trim()).find(Boolean) || "";
          return [h ? h.textContent.trim() : "", first];
        });
      }
      return out;
    }, rows);
    for (const [sec, blocks] of Object.entries(want)) {
      const g = got[sec] || [];
      const ok = g.length === blocks.length && blocks.every(([hd, starts], i) => g[i] && g[i][0] === hd && g[i][1].startsWith(starts));
      if (!ok) layoutFails.push(`column labels (${name}) ${sec}: want ${JSON.stringify(blocks)} got ${JSON.stringify(g)}`);
    }
  }
  await page5.close();
}

// ── Her warm-up stays ONE column, "spine mobility" last (2026-10-26) ──
// WOD warm-up: "2 rounds" of four exercises, a blank line, "spine mobility".
// Noam: the line belongs below the warm-up, and the column split of the part
// was not logical. Two bugs: the column COUNT was taken from items (the header
// and blank-line spacers counted as content), so 7 real lines read as 9 > 8 and
// the round's exercises were torn across two columns; and "@ 65%" (with a
// space) split "5-5-5 @ 65%" into two lines. Asserted on the real render:
// one column per part, the round intact, "spine mobility" the lowest line, and
// "5-5-5 @ 65%" one line.
// A part that GENUINELY needs two columns keeps a short closing block (after a
// blank) under both columns, across the part (.flow-span-footer).
{
  const page6 = await context.newPage();
  await page6.goto(INDEX, { waitUntil: "domcontentloaded" });
  await page6.waitForFunction(() => typeof window.renderWorkout === "function", { timeout: 8000 });
  const WARM = "warmup \n2 rounds \n10 good morning \n8-8 single leg hip thrust \n6 scapular pullup \n4 strict knees to elbow \n\nspine mobility\n";
  const part0 = (rows) => page6.evaluate((rows) => {
    window.renderWorkout(window.parseAppsScriptData(rows));
    const b = document.querySelector('#wodArea .part-block[data-part-idx="0"]') || document.querySelector("#wodArea .workout-row");
    const t = (els) => [...els].map((e) => (e.textContent || "").trim()).filter(Boolean);
    const lines = [...b.querySelectorAll(".exercise-line")].filter((e) => (e.textContent || "").trim());
    const low = lines.reduce((a, e) => (e.getBoundingClientRect().top > a.getBoundingClientRect().top ? e : a), lines[0]);
    return { split: !!b.querySelector(".flow-span-cols"), footer: t(b.querySelectorAll(".flow-span-footer .exercise-line")),
             lowest: low ? low.textContent.trim() : "", all: t(document.querySelectorAll("#wodArea .exercise-line")) };
  }, rows);
  const today = await part0([["b", "", "1", "2", "3"], ["", "WOD", WARM, "\nDeadlift \n\n5-5-5 @ 65%\n3-3-3 @ 75%+\n\nrest: 2-3 min", "for time:\n50 deadlift\n50 burpee\n\nEvery 2:00 x7\n8 heavy kbs\n\n\nTime Cap: 14 minutes"]]);
  if (today.split) layoutFails.push(`warm-up: the 7-line part was split into columns — ${JSON.stringify(today)}`);
  if (today.lowest !== "spine mobility") layoutFails.push(`warm-up: "spine mobility" is not the lowest line — ${JSON.stringify(today)}`);
  if (!today.all.includes("5-5-5 @ 65%")) layoutFails.push(`warm-up: "5-5-5 @ 65%" was split at the @ — ${JSON.stringify(today.all)}`);
  // A genuinely long part (> 8 real lines) splits; its 1-line closing block goes under both columns.
  const LONG = "warmup\n3 rounds\n10 a\n10 b\n10 c\n10 d\n10 e\n10 f\n10 g\n10 h\n\nspine mobility\n";
  const long = await part0([["b", "", "1", "2"], ["", "WOD", LONG, "for time:\n50 burpee"]]);
  if (!long.split || JSON.stringify(long.footer) !== JSON.stringify(["spine mobility"]))
    layoutFails.push(`closing block: a long split part did not put "spine mobility" under its columns — ${JSON.stringify(long)}`);
  // Negative control: a 3-line closing block is real content and stays in the columns.
  const three = await part0([["b", "", "1", "2"], ["", "WOD", LONG + "cat cow\nthread the needle\n", "for time:\n50 burpee"]]);
  if (three.footer.length) layoutFails.push(`closing block: a 3-line block was lifted — ${JSON.stringify(three)}`);
  await page6.close();
}

// ── A starred prescription stays with the block it explains (2026-12-14) ──
// Her WOD 3: "emom 14: / 1# 1 set of cindy / 2# 8/10 cal" · blank ·
// "*5 pull up / 10 push up / 15 air squat" · blank · "sceald: / 5 ring row /
// 5 push up". "*5 pull up" was taken for a note and floated to the END of the
// cell, under the scaled block; and the column break tied between the two
// blank lines. Now the star+number line is workout, and a blank followed by
// a header ("sceald:") is the stronger break: Cindy's three lines sit under
// the EMOM, the scaled block beside them.
{
  const page7 = await context.newPage();
  await page7.goto(INDEX, { waitUntil: "domcontentloaded" });
  await page7.waitForFunction(() => typeof window.renderWorkout === "function", { timeout: 8000 });
  const cols = await page7.evaluate((rows) => {
    window.renderWorkout(window.parseAppsScriptData(rows));
    const b = document.querySelector('#wodArea .part-block[data-part-idx="2"]');
    if (!b) return [];
    return [...b.querySelectorAll(".flow-col")].map((c) => [...c.querySelectorAll(".exercise-line")].map((e) => (e.textContent || "").trim()).filter(Boolean));
  }, [["b", "", "1", "2", "3"], ["", "WOD", "2 min s.u/ du\nTaBATA \n1#Arch \n2# Hollow\n3# סיבובי מקל\n4# deadhang",
      "kip pull up: 20 MIN TOTAL\nA1\nB3. Kte or kipping leg raises \nThen Kipping Pull Ups (Can use band):\nB4. 2 Sec Chin Up Hold + Push to Kip X 3\n\nEMOM 12:\n1# 5 strict pull up+ 5-10 kip t2b\n2# 5 strict t2b+ 5-10 kip pull up\n3# rest",
      "emom 14:\n1# 1 set of cindy\n2# 8/10 cal\n\n*5 pull up\n10 push up\n15 air squat\n\nsceald: \n5 ring row\n5 push up"]]);
  const colOf = (t) => cols.findIndex((c) => c.includes(t));
  const ok = cols.length > 0 && colOf("emom 14:") >= 0 && colOf("emom 14:") === colOf("*5 pull up") && colOf("*5 pull up") === colOf("15 air squat")
    && colOf("sceald:") !== colOf("emom 14:") && cols[colOf("15 air squat")].indexOf("*5 pull up") === cols[colOf("15 air squat")].indexOf("10 push up") - 1;
  if (!ok) layoutFails.push(`starred prescription: Cindy's lines not together under the EMOM — ${JSON.stringify(cols)}`);
  // ⭐ same day, Noam: "the 5 10 15 belong under station 1" — the definition
  // reads right below "1# 1 set of cindy", before "2#" (footnoteOrder).
  const c0 = cols[colOf("1# 1 set of cindy")] || [];
  const i1 = c0.indexOf("1# 1 set of cindy");
  if (!(i1 >= 0 && c0[i1 + 1] === "*5 pull up" && c0[i1 + 3] === "15 air squat" && c0.indexOf("2# 8/10 cal") === i1 + 4))
    layoutFails.push(`starred definition: not directly under station 1# — ${JSON.stringify(c0)}`);
  await page7.close();
}

// Detection-branch coverage, accumulated across every fixture.
const PATH_IDS = new Set();
const INVENTED = [];
const PATH_HITS = {};

const results = [];
for (const fx of FIXTURES) {
  const page = await context.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e).split("\n")[0]));
  try {
    await page.goto(INDEX, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => typeof window.parseAppsScriptData === "function" && typeof window.extractTimerConfigs === "function",
      { timeout: 8000 }
    );
    const parsed = await page.evaluate((rows) => {
      const data = window.parseAppsScriptData(rows);
      const timers = [];
      for (const row of data.rows) {
        // Part-level cap — the SAME scan production does (renderWorkout): a
        // "t.c N" the coach writes for one block. partCapHints returns a
        // PER-CELL array — a cap propagates to a sibling cell ONLY when it sits
        // alone in a pure-notes cell AND exactly one capless work block can
        // receive it; otherwise it stays local to its own block. Indexed by
        // row.cells, so cell i gets capHints[i].
        const capHints = window.partCapHints(row.cells);
        for (let i = 0; i < row.cells.length; i++) {
          const cell = row.cells[i];
          timers.push({
            section: row.label, header: cell.header,
            // header passed too — production (renderWorkout ~4823) scans the
            // cell header for a time-cap the coach wrote as the header itself
            timers: (window.extractTimerConfigs(cell.lines, cell.header, capHints[i]) || []).map((c) => ({ label: c.label, type: c.type })),
          });
        }
      }
      // ── Parse report (shadow channel) ──
      // Built from the RAW cell text, BEFORE parseAppsScriptData's splits, so
      // it audits preprocessing too — today's bug destroyed the information in
      // the part-splitter, downstream of any line-level check.
      // Map parsed-cell index → RAW spreadsheet column. The fixture rows carry
      // label/notes columns that parseAppsScriptData drops, so cell i is NOT
      // raw column i+1 — walk the header row and match data.headers in order.
      const colOf = [];
      {
        let hi = 0;
        for (let c = 0; c < (rows[0] || []).length && hi < data.headers.length; c++) {
          if (String(rows[0][c] ?? "").trim() === String(data.headers[hi] ?? "").trim()) { colOf[hi] = c; hi++; }
        }
      }
      const reports = [];
      for (let ri = 0; ri < data.rows.length; ri++) {
        const row = data.rows[ri];
        const capHints = window.partCapHints(row.cells);
        for (let i = 0; i < row.cells.length; i++) {
          const col = colOf[i];
          const raw = col === undefined ? null : (rows[ri + 1] || [])[col];
          if (!raw || !String(raw).trim()) continue;
          const cfgs = window.extractTimerConfigs(row.cells[i].lines, row.cells[i].header, capHints[i]) || [];
          const rep = window.timerParseReport(raw, cfgs);
          if (rep.unexplained.length || rep.dark || rep.invented.length) {
            reports.push({ cell: `row${ri + 1}/${row.cells[i].header}`, dark: rep.dark,
                           got: cfgs.map((c) => c.label),
                           invented: rep.invented,
                           unexplained: rep.unexplained.map((f) => f.token.trim()) });
          }
        }
      }
      return { data, timers, reports,
               pathHits: window.timerPathHits ? window.timerPathHits() : null,
               pathIds:  window.timerPathIds  ? window.timerPathIds()  : null };
    }, fx.rows);

    // Accumulate detection-branch coverage across fixtures (each fixture runs
    // in a fresh page, so the counters reset per fixture).
    if (parsed.pathIds) {
      for (const id of parsed.pathIds) PATH_IDS.add(id);
      for (const [id, n] of Object.entries(parsed.pathHits || {})) {
        PATH_HITS[id] = (PATH_HITS[id] || 0) + n;
      }
    }
    // Which fixtures still depend on the `|| 5` GUESS. Reported, not failed:
    // the point is to measure before deleting it, not to force the issue.
    for (const r of parsed.reports || []) {
      for (const label of r.invented || []) INVENTED.push(`${fx.name} · ${r.cell} → ${label}`);
    }

    // ── Unexplained-facts assertion ──
    // Every duration/cap the coach WROTE must reach some clock, or be listed in
    // the fixture's `ignoreFacts` as a deliberate non-detection. This is the
    // property that makes a silent parse failure impossible to ship: `[]` is
    // still the right output when she wrote nothing, but it is now an ERROR
    // when she wrote a number nothing consumed.
    {
      const allow = new Set(fx.ignoreFacts || []);
      // `dark` is an ANNOTATION on the failure, not a trigger of its own: with
      // no configs every fact is unexplained, so a genuinely dark cell always
      // has entries left after the allow-list. Triggering on `dark` separately
      // would make ignoreFacts unable to silence the very case it describes.
      const bad = (parsed.reports || [])
        .map((r) => ({ ...r, unexplained: r.unexplained.filter((t) => !allow.has(t)) }))
        .filter((r) => r.unexplained.length);
      if (bad.length) {
        results.push({ name: fx.name, status: "ERROR",
          error: `unexplained written timing — ${bad.map((r) =>
            `${r.cell}${r.dark ? " [DARK: duration written, NO timer]" : ""}: ${r.unexplained.join(", ")}`
            + ` {got: ${r.got.join(" | ") || "—"}}`).join(" ; ")}`
            + ` (add to fixture.ignoreFacts only if the miss is INTENDED)` });
        continue;
      }
    }

    // Optional TRUE correctness assertion (beyond golden change-detection):
    // fixture.expectTimers = labels that MUST be among the detected timers.
    // Guards against --update silently baking a wrong result into the golden.
    if (fx.expectTimers || fx.forbidTimers || fx.expectTimerOrder) {
      const allLabels = parsed.timers.flatMap((t) => t.timers.map((x) => x.label));
      const missing = (fx.expectTimers || []).filter((l) => !allLabels.includes(l));
      // forbidTimers = labels that MUST NOT appear (the cross-cell cap-LEAK
      // guard: a cap written for one block must not spawn "(TC N′)" on a sibling).
      const leaked = (fx.forbidTimers || []).filter((l) => allLabels.includes(l));
      // expectTimerOrder = labels that must appear IN THIS RELATIVE ORDER within
      // one cell. Added 2026-08-21 for a bug that presence assertions are blind
      // to by construction: both of the coach's clocks were detected, correctly
      // labelled and correctly timed — the WRONG ONE simply came first, so ⏱↻
      // opened on the nested station clock instead of the block's. expectTimers
      // passed on the broken code; only order could fail it. Order is a real part
      // of the contract (index 0 is the board's default clock), so it needs an
      // assertion of its own rather than living implicitly in the golden.
      const misordered = [];
      for (const want of (fx.expectTimerOrder || [])) {
        const cell = parsed.timers.find((t) => want.every((l) => t.timers.some((x) => x.label === l)));
        if (!cell) { misordered.push(`no single cell holds all of [${want.join(" | ")}]`); continue; }
        const got = cell.timers.map((x) => x.label);
        const idx = want.map((l) => got.indexOf(l));
        if (idx.some((v, i) => i > 0 && v < idx[i - 1])) {
          misordered.push(`want [${want.join(" → ")}], got [${got.join(" → ")}]`);
        }
      }
      if (missing.length || leaked.length || misordered.length) {
        const parts = [];
        if (missing.length) parts.push(`missing: ${missing.join(" | ")}`);
        if (leaked.length) parts.push(`FORBIDDEN present: ${leaked.join(" | ")}`);
        if (misordered.length) parts.push(`WRONG ORDER — ${misordered.join(" ; ")}`);
        results.push({ name: fx.name, status: "ERROR",
                       error: `${parts.join("; ")} — detected: [${allLabels.join(" | ")}]` });
        continue; // finally still closes the page
      }
    }

    const goldenPath = path.join(GOLDEN_DIR, `${fx.name}.json`);
    // `reports` is the shadow audit channel, NOT part of the parsed contract —
    // keep it out of the golden so it can never be silently `--update`d into a
    // baseline (its whole job is to be asserted on, above).
    const { reports: _rep, pathHits: _ph, pathIds: _pi, ...snapshot } = parsed;
    const actual = stable(snapshot);
    if (UPDATE || !fs.existsSync(goldenPath)) {
      fs.writeFileSync(goldenPath, actual, "utf8");
      results.push({ name: fx.name, status: UPDATE ? "UPDATED" : "NEW" });
    } else {
      // Strip CR: git's autocrlf may check a golden out as CRLF on Windows.
      const golden = fs.readFileSync(goldenPath, "utf8").replace(/\r\n/g, "\n");
      if (golden === actual) results.push({ name: fx.name, status: "PASS" });
      else {
        const ap = path.join(GOLDEN_DIR, `${fx.name}.actual.json`);
        fs.writeFileSync(ap, actual, "utf8");
        results.push({ name: fx.name, status: "DIFF", diff: firstDiff(golden, actual), actualPath: ap });
      }
    }
    if (errs.length) results[results.length - 1].pageErrors = errs.slice(0, 2);
  } catch (err) {
    results.push({ name: fx.name, status: "ERROR", error: String(err).split("\n")[0] });
  } finally {
    await page.close();
  }
}
await browser.close();

console.log("\nWOD parser/timer verify\n" + "─".repeat(46));
let pass = 0, diff = 0, other = 0;
for (const r of results) {
  const icon = { PASS: "✅", DIFF: "🔶", ERROR: "❌" }[r.status] || "🆕";
  console.log(`${icon} ${r.name.padEnd(24)} ${r.status}`);
  if (r.diff) console.log(r.diff);
  if (r.error) console.log("    " + r.error);
  if (r.actualPath) console.log("    actual → " + path.relative(ROOT, r.actualPath));
  if (r.pageErrors) console.log("    ⚠ " + r.pageErrors.join(" | "));
  r.status === "PASS" ? pass++ : r.status === "DIFF" ? diff++ : other++;
}
console.log("─".repeat(46));
console.log(`${pass} pass · ${diff} diff · ${other} new/updated/error`);

console.log("\nStation-badge assertions");
if (badgeFails.length === 0) {
  console.log(`✅ all ${BADGE_CHECKS.length} badge checks pass`);
} else {
  for (const f of badgeFails)
    console.log(`❌ "${f.line}"  expected ${f.expect}, got ${f.actual}`);
}

console.log("\nDuration-badge text");
if (timeBadgeFails.length === 0) {
  console.log(`✅ all ${TIME_BADGE_CHECKS.length} duration badges cover the whole number`);
} else {
  for (const f of timeBadgeFails) console.log(`❌ ${f}`);
}

console.log("\nStation-number category consistency");
if (stationCatFails.length === 0) {
  console.log(`✅ all ${STATION_CATEGORY_GROUPS.length} sibling groups render in one category with their leading number badge`);
} else {
  for (const f of stationCatFails) console.log(`❌ ${f}`);
}

console.log("\nStructural lines, notes and counts (plan step 3)");
if (structFails.length === 0) {
  console.log(`✅ ${NOTE_NEVER_STRUCTURAL.length} structural lines are never notes · ${NOTE_STILL_NOTE.length} real notes stay notes · ${COUNT_BADGE_CHECKS.length} counts in their own colour`);
} else {
  for (const f of structFails) console.log(`❌ ${f}`);
}

console.log("\nLayout assertions (group cohesion)");
if (layoutFails.length === 0) {
  console.log("✅ superset stays one atomic column; inline @load intact; d.u neither badged nor split off");
} else {
  for (const f of layoutFails) console.log(`❌ ${f}`);
}

// ── Detection-branch coverage ──
// An unexercised branch is indistinguishable from a working one; the in-cell
// part split was dark for months and cost the coach two clocks. A branch with
// 0 hits is a FAILURE, not a note: either write a fixture for it or delete it.
console.log("\nDetection-branch coverage");
const darkPaths = [...PATH_IDS].filter((id) => !PATH_HITS[id]);
if (darkPaths.length === 0) {
  console.log(`✅ all ${PATH_IDS.size} branches exercised — ` +
    [...PATH_IDS].map((id) => `${id}:${PATH_HITS[id]}`).join("  "));
} else {
  console.log(`❌ NO fixture exercises: ${darkPaths.join(", ")} — add one, or remove the dead branch`);
}

// ── Invented values still in the pipeline ──
// Reported, never failed. `rounds = … || 5` is the last guess left, and it
// cannot be deleted blind — that would silently turn working clocks into NO
// clock. This line says which fixtures depend on it; the live board records
// real firings to localStorage['wodboard-invented']. Decide from the data.
console.log("\nInvented values (measure before deleting — see TIMER_ROADMAP.md §5)");
if (INVENTED.length === 0) {
  console.log("✅ no fixture depends on the `|| 5` round guess");
} else {
  for (const s of INVENTED) console.log(`⚠️  ${s}`);
}

if (diff) console.log("\nReview each DIFF: if the change was intended, re-run with --update to accept it.");
process.exit(diff > 0 || structFails.length > 0 || badgeFails.length > 0 || timeBadgeFails.length > 0 || stationCatFails.length > 0 || layoutFails.length > 0 || darkPaths.length > 0 || results.some((r) => r.status === "ERROR") ? 1 : 0);
