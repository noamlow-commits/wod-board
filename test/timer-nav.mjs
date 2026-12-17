#!/usr/bin/env node
/**
 * timer-nav.mjs — runtime guard for "a stage change turns the clock off".
 *
 * `verify-board.mjs` is parser-only: it snapshots what the DETECTION produces
 * from a sheet. It never boots the page, so it cannot see timer STATE or the
 * docked clock's DOM. This file covers exactly that gap for the nav-teardown
 * rule (Noam, 2026-08-11) and for the countdown-resurrection landmine that
 * rule made load-bearing.
 *
 * The rule under test (index.html, navClearsTimer) — since 2026-09-30 (Noam):
 *   ANY clock on the board — running / paused / 3-2-1 lead-in / finished —
 *   is cleared by a stage change (◄ ► / WOD↔CARDIO / 🏠). The 08-11 exception
 *   for bounded clocks (AMRAP/EMOM/Tabata/capped FT survived ►) is withdrawn.
 *   `configured` (armed, never started) is untouched; ⊙ is not a stage change;
 *   and outside the board views (full timer mode) navigatePart is a no-op.
 *
 * Run:  node test/timer-nav.mjs
 */
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
import path from 'path';
import os from 'os';
import fs from 'fs';

const require = createRequire(import.meta.url);
// Per-user, so the same path works on every machine (was hardcoded to C:/Users/User).
const PW = path.join(os.homedir(), 'claude-office-skills/node_modules/playwright');
const { chromium } = require(PW);

const INDEX = pathToFileURL(path.resolve(process.cwd(), 'index.html')).href;
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
                'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
                'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`✅ ${name}`); }
  else { fail++; console.log(`❌ ${name}${detail ? '  → ' + detail : ''}`); }
};

// Minimal board DOM: navigatePart early-returns when getMaxParts() === 0, so the
// teardown never runs without real .part-block elements to navigate between.
const SEED_PARTS = `
  const area = document.getElementById('wodArea');
  area.innerHTML = '';
  const row = document.createElement('div');
  row.className = 'workout-row';
  for (let i = 0; i < 3; i++) {
    const p = document.createElement('div');
    p.className = 'part-block';
    p.dataset.partIdx = String(i);
    p.textContent = 'part ' + (i + 1);
    row.appendChild(p);
  }
  area.appendChild(row);
`;

// Put a clock on screen in a chosen state WITHOUT sitting through the real 10s
// lead-in — these cases test navClearsTimer's predicate, not the countdown.
const ARM = (type, cfg, state) => `
  configureTimer(${JSON.stringify(type)}, ${JSON.stringify(cfg)});
  timerState = ${JSON.stringify(state)};
  timerStartedAt = performance.now();
  showFloatingTimerBar();
  updateFloatingTimerBar();
`;

const snapshot = `({
  state: timerState,
  barShown: document.getElementById('floatingTimerBar').style.display !== 'none',
  docked: document.getElementById('mainContent').classList.contains('timer-docked'),
  overlayMode: document.getElementById('floatingTimerBar').classList.contains('overlay-mode'),
  clockReserve: document.getElementById('tvCenterOverlay').classList.contains('clock-reserve'),
  overlayRight: document.getElementById('tvCenterOverlay').style.right,
  controls: document.getElementById('tvTimerControls').classList.contains('visible'),
})`;

async function launch() {
  try { return await chromium.launch(); }
  catch { return await chromium.launch({ executablePath: CHROME }); }
}

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
// Skip the PIN gate; the board's own data fetch is irrelevant here.
await page.addInitScript(() => localStorage.setItem('wodboard-gym-pin', '1986'));
// The board polls its Apps Script backend over JSONP; from file:// those
// callbacks never resolve. That noise is the harness, not the page.
page.on('pageerror', e => {
  if (/^_\w+Cb_\d+ is not defined$/.test(e.message)) return;
  fail++; console.log('❌ pageerror: ' + e.message);
});

// ⚠️⚠️ CUT THE NETWORK — this is what the "countdown321 → idle" flake was.
// The board polls its Apps Script backend for remote timer commands and OBEYS
// them, and nothing here stubbed the URL, so every run of this suite was
// talking to PRODUCTION. `handleGetTimerState_` synthesises
// {command:'reset', ts:'0'} whenever the TimerState tab is empty — which it is
// — and `processTimerCommand` duly called resetTimer() at whatever moment the
// JSONP response happened to land. Land it inside the countdown block's 1200ms
// window and `startTimer enters countdown321` reads 'idle'. Network jitter
// decided, which is why it was ~1 run in 3 and why it never reproduced in
// isolation (there the response arrives long before that block).
//
// Verified, not reasoned: the live row really does return
// {"command":"reset","type":"","config":{},"ts":"0"} today.
//
// A suite that reads live production state is not a suite — a coach starting a
// clock at the gym mid-run would have configured and STARTED one in here, which
// does not even look like a flake. Everything but the local files is cut; every
// test in this file is about LOCAL timer state.
await page.route('**/*', r => (r.request().url().startsWith('file:') ? r.continue() : r.abort()));

await page.goto(INDEX);
await page.waitForFunction('typeof navigatePart === "function"');

/** Arm a clock, navigate, return the resulting state. */
async function navWith(type, cfg, state, action = 'navigatePart(1)') {
  await page.evaluate(`(() => { resetTimer(); hideFloatingTimerBar(); ${SEED_PARTS} })()`);
  await page.evaluate(`(() => { partFocusIndex = 0; ${ARM(type, cfg, state)} })()`);
  const before = await page.evaluate(snapshot);
  await page.evaluate(`(() => { ${action}; })()`);
  const after = await page.evaluate(snapshot);
  return { before, after };
}

// `overlayRight` is NOT asserted empty: applyCenterFocus sets its own `right:0`
// when it opens the overlay right after the teardown (index.html ~7356). The
// timer-owned value is the 14vw clock squeeze — that one must be gone.
const cleared = s => s.state === 'idle' && !s.barShown && !s.docked && !s.overlayMode
  && !s.clockReserve && s.overlayRight !== '14vw' && !s.controls;

console.log('\nStage change clears a FINISHED clock (the reported bug)');
{
  const { before, after } = await navWith('amrap', { totalSeconds: 720 }, 'finished');
  ok('finished clock is docked before ►', before.barShown && before.state === 'finished');
  ok('► clears it completely', cleared(after), JSON.stringify(after));

  // The 350ms timeout inside navigatePart re-asserts overlay-mode + display:flex.
  // If teardown didn't disarm it, the bar comes BACK a third of a second later.
  await page.waitForTimeout(600);
  ok('still gone 600ms later (no resurrection by the 350ms timeout)',
    cleared(await page.evaluate(snapshot)));
}

console.log('\nA CLOSED clock is cleared too (Noam 2026-09-30 — a stage change cancels every clock)');
for (const [name, type, cfg] of [
  ['AMRAP 12′', 'amrap', { totalSeconds: 720 }],
  ['EMOM 10′', 'emom', { totalSeconds: 600, intervalSeconds: 60 }],
  ['Tabata 20/10 ×8', 'tabata', { workSeconds: 20, restSeconds: 10, rounds: 8 }],
  ['For Time WITH a 10′ cap', 'fortime', { capSeconds: 600 }],
]) {
  const { before, after } = await navWith(type, cfg, 'running');
  ok(`${name} (running) is cleared by ►`, before.state === 'running' && cleared(after), JSON.stringify(after));
}
for (const state of ['paused', 'countdown321']) {
  const { after } = await navWith('amrap', { totalSeconds: 720 }, state);
  ok(`AMRAP (${state}) is cleared by ►`, cleared(after), JSON.stringify(after));
}
{
  const { after } = await navWith('emom', { totalSeconds: 600, intervalSeconds: 60 }, 'running', 'navigatePart(-1)');
  ok('◄ clears a running EMOM too', cleared(after), JSON.stringify(after));
}
{
  // An ARMED clock (configured, never started) makes no sound and is left alone.
  const { after } = await navWith('amrap', { totalSeconds: 720 }, 'configured');
  ok('an armed (configured) clock is untouched by ►', after.state === 'configured', JSON.stringify(after));
}
{
  // Full timer mode = where a phone-started clock lands; the ◄ ► panel is not
  // shown there, so a ChannelDown on the remote must not tear the clock down.
  const { after } = await navWith('amrap', { totalSeconds: 720 }, 'running',
    "displayMode = 'timer'; navigatePart(1); displayMode = 'wod'");
  ok('navigatePart is a no-op in full timer mode (phone-started clock survives)',
    after.state === 'running' && after.barShown, JSON.stringify(after));
}

console.log('\nAn OPEN clock is cleared — it never ends by itself');
for (const state of ['running', 'paused', 'countdown321']) {
  const { after } = await navWith('fortime', { capSeconds: 0 }, state);
  ok(`uncapped For Time (${state}) is cleared by ►`, cleared(after), JSON.stringify(after));
}

console.log('\nSame rule on the other stage-changing controls');
{
  const { after } = await navWith('amrap', { totalSeconds: 720 }, 'finished', 'setTvSection(null)');
  ok('WOD/CARDIO/הכל clears a finished clock', cleared(after), JSON.stringify(after));
}
{
  const { after } = await navWith('amrap', { totalSeconds: 720 }, 'finished',
    'document.querySelector(\'button[title="חזרה לכל הלוח"]\').click()');
  ok('🏠 clears a finished clock', cleared(after), JSON.stringify(after));
}
{
  // ⊙ only zooms the CURRENT stage — it is not a stage change, so the clock stays.
  const { after } = await navWith('amrap', { totalSeconds: 720 }, 'running', 'toggleCenterFocus()');
  ok('⊙ מרכוז does NOT touch a running clock', after.state === 'running' && after.barShown,
    JSON.stringify(after));
}

// ✅ The flake that used to live here is SOLVED, and it was not this block:
// the suite was polling the PRODUCTION backend and obeying a synthesised
// {command:'reset', ts:'0'}, which landed at a random moment. See the
// page.route note at the top, and TIMER_ROADMAP §2k. If this line ever goes
// red again, it is real — do not re-run and shrug.
console.log('\nCountdown landmine (pre-existing; the nav rule made it reachable)');
{
  await page.evaluate(`(() => { resetTimer(); hideFloatingTimerBar(); ${SEED_PARTS}
    partFocusIndex = 0;
    configureTimer('fortime', { capSeconds: 0 });
    startTimer();               // → countdown321, 1s interval ticking
  })()`);
  await page.waitForTimeout(1200);
  const mid = await page.evaluate('timerState');
  ok('startTimer enters countdown321', mid === 'countdown321', mid);
  await page.evaluate('navigatePart(1)');       // teardown mid-countdown
  await page.waitForTimeout(2500);              // let the old interval try to finish
  const end = await page.evaluate(snapshot);
  ok('reset mid-countdown does NOT resurrect a ghost running clock',
    end.state === 'idle' && !end.barShown, JSON.stringify(end));
}

// ── Auto-update gate (added 2026-09-09) ──────────────────────────────────
// The board reloads ITSELF when a newer build is deployed. Everything that
// makes that acceptable lives in ONE predicate, `boardIsIdle()` — and a gate
// that never fires and a gate that fires at the wrong moment both look like a
// working board until the day they don't. So the predicate is driven directly,
// with `_doReload` stubbed so a positive case cannot navigate this page away.
//
// The negative cases are the ones that matter: each is a state where a reload
// would wipe something off a screen on a wall in front of a class.
console.log('\nAuto-update reloads only when a reload would be INVISIBLE');
{
  // Reset to the state a fresh load produces, then take that as the baseline —
  // the same thing startAutoUpdate() does at the end of the first startApp().
  // ⚠️ Stop the live polling first. The 30s "is it invisible yet?" tick fires on
  // its own, and `arm` deliberately leaves the board idle — so between arm and
  // a case's setup the real interval could legitimately reload, and the case
  // then read `__reloads === 1` and failed. Once, in nine runs. Exactly the
  // shape of the production-poll flake these tests shipped alongside: measure
  // the gate by CALLING it, never by racing it.
  await page.evaluate('_autoUpdateTimers.forEach(clearInterval)');

  const arm = `(() => {
    resetTimer(); hideFloatingTimerBar();
    displayMode = 'wod'; sectionFilter = 'WOD'; partFocusIndex = null; centerFocus = false;
    document.getElementById('settingsModal').classList.remove('open');
    document.getElementById('timerSetupOverlay')?.classList.remove('open');
    _bootView = { displayMode, sectionFilter, partFocusIndex, centerFocus };
    _lastInteractionAt = 0;
    _bootBuild = '1'; _pendingBuild = '2';
    window.__reloads = 0; _doReload = () => { window.__reloads++; };
    try { sessionStorage.removeItem('wodboard-build-tried'); } catch (e) {}
  })()`;

  await page.evaluate(arm);
  ok('a resting board IS idle', await page.evaluate('boardIsIdle()'));

  // POSITIVE: a pending build on a resting board reloads exactly once.
  ok('pending build reloads the resting board',
    (await page.evaluate('applyPendingBuild()')) === true
    && (await page.evaluate('window.__reloads')) === 1);

  // …and only once, even if the check runs again before the page goes away.
  ok('a second attempt for the SAME build stands down (no reload loop)',
    (await page.evaluate('applyPendingBuild()')) === false
    && (await page.evaluate('window.__reloads')) === 1);

  // NEGATIVES — every state where the reload would be visible.
  for (const [name, setup] of [
    ['a RUNNING clock', `configureTimer('amrap',{totalSeconds:720}); timerState='running'`],
    ['a PAUSED clock', `configureTimer('amrap',{totalSeconds:720}); timerState='paused'`],
    ['the 3-2-1 countdown', `configureTimer('amrap',{totalSeconds:720}); timerState='countdown321'`],
    ['an ARMED clock (configured, not started)', `configureTimer('amrap',{totalSeconds:720})`],
    ['a FINISHED clock still on screen', `configureTimer('amrap',{totalSeconds:720}); timerState='finished'`],
    ['the settings modal open', `document.getElementById('settingsModal').classList.add('open')`],
    ['the timer-setup overlay open', `document.getElementById('timerSetupOverlay').classList.add('open')`],
    ['someone touching the remote', `_lastInteractionAt = Date.now()`],
  ]) {
    await page.evaluate(arm);
    await page.evaluate(`(() => { ${setup}; })()`);
    const idle = await page.evaluate('boardIsIdle()');
    const fired = await page.evaluate('applyPendingBuild()');
    const reloads = await page.evaluate('window.__reloads');
    ok(`does NOT reload with ${name}`, idle === false && fired === false && reloads === 0);
  }

  // ⭐ 2026-10-12 (Noam: "update automatically in centered mode too, as long
  // as no clock runs"). A view that differs from the boot view NO LONGER
  // blocks — the reload carries it across. These four were negatives until
  // today; each must now reload AND leave the carried view behind.
  for (const [name, setup, check] of [
    ['center-focus on a part', `partFocusIndex = 1; centerFocus = true`, v => v.partFocusIndex === 1 && v.centerFocus === true],
    ['a part focused, not centred', `partFocusIndex = 1`, v => v.partFocusIndex === 1 && v.centerFocus === false],
    ['a section filter', `sectionFilter = null`, v => v.sectionFilter === null],
    ['a non-default display mode', `displayMode = 'pr'`, v => v.displayMode === 'pr'],
  ]) {
    await page.evaluate(arm);
    await page.evaluate(`(() => { sessionStorage.removeItem('wodboard-carry-view'); ${setup}; })()`);
    const fired = await page.evaluate('applyPendingBuild()');
    const carried = await page.evaluate(`JSON.parse(sessionStorage.getItem('wodboard-carry-view') || 'null')`);
    ok(`DOES reload with ${name} — and carries the view across`, fired === true && !!carried && check(carried), JSON.stringify({ fired, carried }));
  }
  // …but a clock still blocks, centred or not.
  await page.evaluate(arm);
  await page.evaluate(`(() => { partFocusIndex = 1; centerFocus = true; configureTimer('amrap',{totalSeconds:720}); timerState='running'; })()`);
  ok('does NOT reload centred with a RUNNING clock', (await page.evaluate('applyPendingBuild()')) === false);

  // No baseline ⇒ no reload. The gate fails CLOSED, which is what makes it safe
  // to leave the capture inside startApp rather than hardcode the defaults.
  await page.evaluate(arm);
  await page.evaluate('_bootView = null');
  ok('no captured baseline ⇒ never reloads',
    (await page.evaluate('boardIsIdle()')) === false
    && (await page.evaluate('applyPendingBuild()')) === false);

  // And with nothing pending, a resting board sits still.
  await page.evaluate(arm);
  await page.evaluate('_pendingBuild = null');
  ok('no pending build ⇒ no reload',
    (await page.evaluate('applyPendingBuild()')) === false
    && (await page.evaluate('window.__reloads')) === 0);

  // ── (ג) A clock FINISHED long ago no longer holds the board hostage
  // (Noam, 2026-10-02: "the changes were not on the board this morning"). A
  // finished clock stays 'finished' until someone resets it, so after the last
  // class the gate read "busy" all night and the build never landed. Rule: a
  // clock finished ≥ STALE_FINISH_MS ago, with nobody on the remote for as
  // long, is no longer something anyone is reading — the reload may wipe it,
  // and the 'timer' display mode it was shown in. Everything else still blocks.
  const finishedAgo = (min) => `configureTimer('amrap',{totalSeconds:720}); timerState='finished'; timerFinishedAt = Date.now() - ${min} * 60000`;
  for (const [name, setup, want] of [
    ['a clock finished 16 min ago, remote untouched', finishedAgo(16), true],
    ['…and shown in timer mode (a phone start switches to it)', `${finishedAgo(16)}; displayMode = 'timer'`, true],
    ['a clock finished only 5 min ago', finishedAgo(5), false],
    ['finished 16 min ago but the remote was touched 2 min ago', `${finishedAgo(16)}; _lastInteractionAt = Date.now() - 120000`, false],
    ['finished 16 min ago with a section filter (carried across since 2026-10-12)', `${finishedAgo(16)}; sectionFilter = null`, true],
    ['finished 16 min ago with a part focused (carried across)', `${finishedAgo(16)}; partFocusIndex = 1`, true],
  ]) {
    await page.evaluate(arm);
    await page.evaluate(`(() => { ${setup}; })()`);
    const fired = await page.evaluate('applyPendingBuild()');
    ok(`${want ? 'DOES' : 'does NOT'} reload with ${name}`, fired === want, `fired=${fired}`);
  }

  // (ב) The gate says WHY it is waiting — the reason is stored and shown, so
  // "it did not update" can be read off the wall instead of guessed at.
  await page.evaluate(arm);
  await page.evaluate(`(() => { _lastInteractionAt = Date.now(); applyPendingBuild(); })()`);
  const st = await page.evaluate(`(() => { try { return JSON.parse(localStorage.getItem('wodboard-update-state') || 'null'); } catch (e) { return null; } })()`);
  ok('a blocked update records its reason', !!st && st.pending === '2' && /remote/i.test(st.blockedBy || ''), JSON.stringify(st));
  const badge = await page.evaluate(`(() => { renderBuildBadge(); return (document.getElementById('buildBadge') || {}).textContent || ''; })()`);
  ok('the running version is visible on the board (and a pending one)', /v1/.test(badge) && /v2/.test(badge), JSON.stringify(badge));

  await page.evaluate(`(() => { _pendingBuild = null; _doReload = () => location.reload(); })()`);
}

// ── 🔄 The reload button, top right (Noam, 2026-10-03: the gym remote is a
// basic one with no number keys, so key 7 is out of reach). One press reloads
// a resting board; with a clock on the wall the first press only ARMS it
// ("press again"), so a stray press can never wipe a class's clock.
console.log('\nThe 🔄 reload button (top right)');
{
  await page.evaluate('_autoUpdateTimers.forEach(clearInterval)');
  const prep = `(() => { resetTimer(); hideFloatingTimerBar(); window.__reloads = 0; _doReload = () => { window.__reloads++; }; })()`;
  await page.evaluate(prep);
  ok('the button exists in the top bar, beside ⚙', await page.evaluate(`(() => {
    const b = document.getElementById('reloadBtn'), s = document.getElementById('settingsBtn');
    return !!b && b.parentElement === s.parentElement; })()`));
  await page.evaluate(`document.getElementById('reloadBtn').click()`);
  ok('one press reloads a resting board', (await page.evaluate('window.__reloads')) === 1);
  for (const [name, setup] of [
    ['a RUNNING clock', `configureTimer('amrap',{totalSeconds:720}); timerState='running'`],
    ['an ARMED clock', `configureTimer('amrap',{totalSeconds:720})`],
  ]) {
    await page.evaluate(prep);
    await page.evaluate(`(() => { ${setup}; })()`);
    await page.evaluate(`document.getElementById('reloadBtn').click()`);
    const first = await page.evaluate('window.__reloads');
    await page.evaluate(`document.getElementById('reloadBtn').click()`);
    const second = await page.evaluate('window.__reloads');
    ok(`with ${name}: first press only arms, the second reloads`, first === 0 && second === 1, `first=${first} second=${second}`);
  }
  await page.evaluate(`(() => { resetTimer(); hideFloatingTimerBar(); _doReload = () => location.reload(); })()`);
}

// ── (א) A STALE remote timer command is not replayed on load (2026-10-02) ──
// lastTimerCommandTs starts '' on every load, so the FIRST poll applied the
// last command ever stored in the TimerState tab — yesterday's "start" from
// the phone switched the freshly loaded board into timer mode and started a
// clock nobody asked for. After an auto-update reload that also made the board
// "busy", so it would never update again. Rule: on the first poll a command is
// applied only if it was issued within STALE_COMMAND_MS; otherwise it becomes
// the baseline. A command issued while the board is up is applied as before.
console.log('\nA stale remote timer command is not replayed on load');
{
  await page.evaluate(`(() => { resetTimer(); hideFloatingTimerBar(); displayMode = 'wod'; lastTimerCommandTs = ''; })()`);
  const old = Date.now() - 10 * 60 * 60 * 1000;   // last night
  await page.evaluate(`handleTimerStateResponse({ command: 'start', type: 'amrap', config: { totalSeconds: 600 }, ts: '${old}' })`);
  ok('yesterday\'s "start" is NOT replayed on the first poll',
    (await page.evaluate('timerState')) === 'idle' && (await page.evaluate('displayMode')) === 'wod');
  await page.evaluate(`(() => { resetTimer(); lastTimerCommandTs = ''; displayMode = 'wod'; })()`);
  await page.evaluate(`handleTimerStateResponse({ command: 'configure', type: 'amrap', config: { totalSeconds: 600 }, ts: String(Date.now() - 20000) })`);
  ok('a command issued 20 s ago IS applied on the first poll (the coach just pressed it)',
    (await page.evaluate('timerState')) === 'configured');
  await page.evaluate(`(() => { resetTimer(); displayMode = 'wod'; })()`);
  await page.evaluate(`handleTimerStateResponse({ command: 'configure', type: 'amrap', config: { totalSeconds: 300 }, ts: '${old + 1}' })`);
  ok('once the board is up, a NEW command is applied whatever its clock skew',
    (await page.evaluate('timerState')) === 'configured');
  await page.evaluate(`(() => { resetTimer(); hideFloatingTimerBar(); displayMode = 'wod'; })()`);
}

// ── ONE countdown rule for every interval clock (coach 2026-09-22: "it doesn't
// say ten seconds any more — that was great"; Noam 2026-09-27: an interval of
// ≤ 1 min COUNTS "five…one" out loud; coach 2026-09-29: "ten seconds before the
// set ends it doesn't say ten seconds" → every interval ≥ 30″ gets ONE "Ten
// seconds!" as well, so a ≤ 1 min interval gets both the call and the count).
// Same rule for EMOM, work/rest and MIX, before every change incl. rest→work.
// The last interval's call is the workout-end call, never a second copy of it.
// Drives timerTick over a fake clock in 100ms steps and records the voice,
// collapsed to "<second>:ten" / "<second>:count" (a count = the five words
// five…one on five consecutive seconds, checked in order).
{
  const voice = (type, cfg, mode) => page.evaluate(([type, cfg, mode]) => {
    const said = [], keep = { ...TimerAudio }, raf = window.requestAnimationFrame;
    TimerAudio.say = (k) => said.push(k);
    for (const f of ['beep', 'intervalBeep', 'warningBeep', 'finishSound', 'tabataWork', 'tabataRest']) TimerAudio[f] = () => {};
    window.requestAnimationFrame = () => 0;
    resetTimer(); configureTimer(type, cfg);
    const total = getTimerTotalMs();
    timerState = 'running'; timerElapsed = 0;
    const log = [];
    for (let ms = 0; ms <= total + 200 && timerState === 'running'; ms += 100) {
      timerStartedAt = performance.now() - ms;
      const n = said.length; timerTick();
      for (let i = n; i < said.length; i++) log.push([ms / 1000, said[i]]);
    }
    Object.assign(TimerAudio, keep); window.requestAnimationFrame = raf; resetTimer();
    if (mode === 'half') return log.filter(([, k]) => k === 'halfway').map(([t]) => `${t}:half`).join(' ');
    const out = [], W = ['five', 'four', 'three', 'two', 'one'];
    for (let i = 0; i < log.length; i++) {
      const [t, k] = log[i];
      if (k === 'ten_seconds') out.push(`${t}:ten`);
      else if (k === 'five') {
        const run = log.slice(i, i + 5);
        const good = run.length === 5 && run.every(([tt, kk], j) => kk === W[j] && tt === t + j);
        out.push(`${t}:${good ? 'count' : 'BROKEN-count'}`);
      } else if (W.includes(k) && !(i > 0 && W.includes(log[i - 1][1]))) out.push(`${t}:stray-${k}`);
    }
    return out.join(' ');
  }, [type, cfg, mode]);
  const cases = [
    ['1-min EMOM ×3: "ten" then a count from five, every minute incl. the last', 'emom', { intervalSeconds: 60, totalSeconds: 180 }, '50:ten 55:count 110:ten 115:count 170:ten 175:count'],
    ['2-min EMOM ×2: "ten" before every change, no count', 'emom', { intervalSeconds: 120, totalSeconds: 240 }, '110:ten 230:ten'],
    ['1:00 on / 1:00 off ×2: "ten" + count before every change (rest→work too)', 'tabata', { workSeconds: 60, restSeconds: 60, rounds: 2 }, '50:ten 55:count 110:ten 115:count 170:ten 175:count 230:ten 235:count'],
    ['2:00 work / 0:30 rest ×2: "ten" on both, count on the 30″ rest', 'tabata', { workSeconds: 120, restSeconds: 30, rounds: 2 }, '110:ten 140:ten 145:count 260:ten 290:ten 295:count'],
    ['Tabata 20/10 ×2: too short for "ten" — count only', 'tabata', { workSeconds: 20, restSeconds: 10, rounds: 2 }, '15:count 25:count 45:count 55:count'],
    ['MIX 1:30 + 0:30 ×2: "ten" on every interval, count on the short ones', 'mix', { intervals: [{ name: 'A', seconds: 90 }, { name: 'B', seconds: 30 }], rounds: 2 }, '80:ten 110:ten 115:count 200:ten 230:ten 235:count'],
  ];
  for (const [name, type, cfg, want] of cases) {
    const got = await voice(type, cfg);
    ok(name, got === want, `got "${got}"`);
  }

  // ── Halfway of EVERY work interval (coach 2026-09-30: "if I set 45 seconds,
  // halfway is half of 45; if I set a minute, half a minute" — no length
  // threshold). Work intervals only, never a rest; interval clocks get no
  // second, whole-workout halfway. Six of these fail on the pre-rule code.
  const halfCases = [
    ['45/15 ×6 (her workout): halfway at 22.5″ of every work', 'tabata', { workSeconds: 45, restSeconds: 15, rounds: 6 }, '22.5:half 82.5:half 142.5:half 202.5:half 262.5:half 322.5:half'],
    ['1-min EMOM ×3: halfway at 0:30 of every minute, once each', 'emom', { intervalSeconds: 60, totalSeconds: 180 }, '30:half 90:half 150:half'],
    ['2-min EMOM ×2: halfway at 1:00 of each interval, none at total 50%', 'emom', { intervalSeconds: 120, totalSeconds: 240 }, '60:half 180:half'],
    ['Tabata 20/10 ×2: halfway in work, never in rest', 'tabata', { workSeconds: 20, restSeconds: 10, rounds: 2 }, '10:half 40:half'],
    ['MIX עבודה 40 / מנוחה 20 ×2: halfway in work only', 'mix', { intervals: [{ name: 'עבודה', seconds: 40 }, { name: 'מנוחה', seconds: 20 }], rounds: 2 }, '20:half 80:half'],
    ['Adjacent work phases (every 3:00 ×2): each gets its own halfway', 'tabata', { phases: [{ type: 'work', seconds: 180 }, { type: 'work', seconds: 180 }] }, '90:half 270:half'],
    ['AMRAP 10: one halfway at 5:00 (the workout IS the interval)', 'amrap', { totalSeconds: 600 }, '300:half'],
  ];
  for (const [name, type, cfg, want] of halfCases) {
    const got = await voice(type, cfg, 'half');
    ok(name, got === want, `got "${got}"`);
  }
}

// ── Adiel 2026-10-01 ──────────────────────────────────────────────────────
// (a) ±5″ in the manual timer setup: on EVERY time field, full size (Noam:
// the TV is huge — a smaller target is a worse button), and every multiple of 5
// inside [min, max] reachable WITHOUT ever leaving the 5″ lattice: from the
// type's default, walking ±5″ end to end visits only multiples of 5 (no 37″,
// no 1 → 6 → 11). The remote's ←→ (field.step) and the existing 10″/30″ ·
// 0:30/1:00 buttons stay exactly as they were.
{
  const r = await page.evaluate(() => {
    const TS = TimerSetup, rows = [];
    for (const type of ['amrap', 'fortime', 'emom', 'tabata', 'mix']) {
      TS.seedDefaults(type); TS.buffer = '';
      TS.open = true; document.getElementById('timerSetupOverlay').classList.add('open');
      TS.buildItems().forEach((it, i) => {
        if (it.kind !== 'field' || it.field.kind === 'toggle') return;
        const f = it.field, seen = new Set();
        const start = TS.getFieldValue(f);
        seen.add(start);
        for (let k = 0; k < 1300 && TS.getFieldValue(f) !== f.min; k++) { TS.stepBy(i, -5); seen.add(TS.getFieldValue(f)); }
        for (let k = 0; k < 1300 && TS.getFieldValue(f) !== f.max; k++) { TS.stepBy(i, 5); seen.add(TS.getFieldValue(f)); }
        let missing = 0;
        for (let v = f.min; v <= f.max; v += 5) if (!seen.has(v)) missing++;
        const offLattice = [...seen].filter(v => v % 5);
        const base = Math.max(f.min, Math.min(f.max - f.step, 100));
        TS.setFieldValue(f, base); TS.focusIdx = i; TS.nudge(1);
        const nudge = TS.getFieldValue(f) - base;
        TS.setFieldValue(f, start);
        TS.render();
        const row = document.querySelectorAll('#tsuBody .tsu-row')[i];
        const btns = [...row.querySelectorAll('.tsu-step')];
        const fine = btns.filter(b => b.classList.contains('tsu-step-fine'));
        const main = btns.find(b => !b.classList.contains('tsu-step-fine'));
        const sz = b => { const q = b.getBoundingClientRect(); return [Math.round(q.width), Math.round(q.height), getComputedStyle(b).fontSize]; };
        rows.push({ type, key: f.key, kind: f.kind, step: f.step, start, min: f.min, max: f.max, missing, offLattice, nudge,
                    btns: btns.map(b => (b.classList.contains('tsu-step-fine') ? '*' : '') + b.textContent).join(' '),
                    fineSz: fine.map(sz), mainSz: main ? sz(main) : null });
      });
    }
    TS.close();
    return rows;
  });
  const time = r.filter(x => x.kind === 'time');
  ok('±5″: present on every time field (AMRAP, cap, EMOM ×2, Tabata ×2, each MIX segment), at the outer edges', time.length === 8 && time.every(x => /^\*−5″ .* \*\+5″$/.test(x.btns)),
     time.map(x => `${x.type}.${x.key}: ${x.btns}`).join(' | '));
  ok('±5″: the SAME size as the existing step buttons (not smaller)',
     time.every(x => x.fineSz.length === 2 && x.fineSz.every(s => s[0] >= x.mainSz[0] - 1 && s[1] >= x.mainSz[1] - 1 && s[2] === x.mainSz[2])),
     time.map(x => `${x.key}: fine ${JSON.stringify(x.fineSz)} main ${JSON.stringify(x.mainSz)}`).join(' | '));
  ok('±5″: every time field\'s min, max and default sit on the 5″ lattice', time.every(x => x.min % 5 === 0 && x.max % 5 === 0 && x.start % 5 === 0),
     time.map(x => `${x.type}.${x.key} ${x.start} [${x.min}, ${x.max}]`).join(', '));
  ok('±5″: every multiple of 5 reachable, and nothing off the lattice is ever shown', time.every(x => x.missing === 0 && x.offLattice.length === 0),
     time.filter(x => x.missing || x.offLattice.length).map(x => `${x.type}.${x.key} misses ${x.missing}, off-lattice ${x.offLattice.slice(0, 5)}`).join(', '));
  ok('±5″: remote ←→ step unchanged (field.step)', r.every(x => x.nudge === x.step), JSON.stringify(r.map(x => [x.key, x.nudge, x.step])));
  ok('±5″: round counts get no ±5″', r.filter(x => x.kind === 'rounds').every(x => !x.btns.includes('*')));
}

// (b) The continuous multi-part clock RUNS what it says: 30″×5 → 45″×5 →
// EMOM 5 is 11:15 total, the hand-offs land at 2:30 and 6:15 with no rest
// phase, and the round line counts 15 intervals.
{
  const r = await page.evaluate(() => {
    const cfg = extractTimerConfigs(['חלק 1', '5 סטים, 30 שניות', 'חלק 2', '5 סטים, 45 שניות', 'חלק 3', 'EMOM 5'])[0];
    configureTimer(cfg.type, cfg);
    const total = getTimerTotalMs();
    const at = s => { const p = tabataPhaseAt(s * 1000); return `${p.phase}:${p.phaseTotal / 1000}:${p.round}/${p.totalRounds}`; };
    const out = { label: cfg.label, total, a: at(0), b: at(149), c: at(150), d: at(374), e: at(375), f: at(674) };
    timerType = null; timerConfig = {}; timerState = 'idle';
    return out;
  });
  ok('continuous parts clock: 11:15 total', r.total === 675000, JSON.stringify(r));
  ok('continuous parts clock: 30″ → 45″ at 2:30 → 60″ at 6:15, no rest phase',
     r.a === 'work:30:1/15' && r.b === 'work:30:5/15' && r.c === 'work:45:6/15'
     && r.d === 'work:45:10/15' && r.e === 'work:60:11/15' && r.f === 'work:60:15/15', JSON.stringify(r));
}

// ── "N work, M rest ×K" over K written AMRAPs ends on the last AMRAP
// (Noam, 2026-10-16). Her WOD part 2: "10 min work,1:30 restx3" over three
// "Amrap 10". Same workout as "Amrap 10 / 1:30 rest / …", which the timeline
// chain ends on the last AMRAP — so 33:00, not 34:30. A plain interval keeps
// its written last rest (2′/2′ ×4 = 16:00), and ×3 over only TWO AMRAPs is not
// that shape (34:30 stays).
{
  const r = await page.evaluate(() => {
    const total = (cell) => { const d = parseAppsScriptData([['', '2'], ['WOD', cell]]); const x = d.rows[0].cells[0];
      const c = (extractTimerConfigs(x.lines, x.header, 0) || [])[0]; if (!c) return null;
      configureTimer(c.type, c); const t = getTimerTotalMs() / 1000; timerType = null; timerConfig = {}; timerState = 'idle'; return t; };
    return {
      today: total('Teams of 2:\n10 min work,1:30 restx3\n\n‏Amrap 10, \n30 m farmer carry\n\nAmrap 10:\n3 squat\n\nAmrap 10: \n20 cal row'),
      lines: total('Amrap 10\n30 m farmer carry\n1:30 rest\nAmrap 10\n3 squat\n1:30 rest\nAmrap 10\n20 cal row'),
      plain: total('2:00 min work, 2 min rest x 4 sets\n5 burpee'),
      twoOfThree: total('10 min work, 1:30 rest x3\nAmrap 10\n10 burpee\nAmrap 10\n5 pull ups'),
    };
  });
  ok('work/rest ×3 over three AMRAP 10 ends on the last AMRAP: 33:00', r.today === 1980, JSON.stringify(r));
  ok('…the same clock as the AMRAP / rest / AMRAP spelling', r.today === r.lines, JSON.stringify(r));
  ok('a plain interval keeps its written last rest (2′/2′ ×4 = 16:00)', r.plain === 960, JSON.stringify(r));
  ok('×3 over only two AMRAPs is not that shape (34:30 stays)', r.twoOfThree === 2070, JSON.stringify(r));
}

// ── Lettered blocks are the rounds, and the clock ends on the last block
// (Noam, 2026-10-30). WOD part 2: "15 min work, 2 min rest" over "A- …" and
// "B- …", no count written. Was 15′/2′ ×5 (85:00, a guessed count); must be
// A · rest · B = 32:00.
{
  const r = await page.evaluate(() => {
    const cell = 'teams of 2:\n15 min work, 2 min rest\nA- buy in 1000 m run sync\nand then- amrap\nI GO U GO BY ROUND \n6 sb clean \n6 sb lunge steps \n\nB- buy in:\n1000 m row- for each/ 2500 bike\nI GO U GO BY ROUND \n5 kip pull ups / ring row 5m hsw/ \n3 weighted push up / 5 push up';
    const d = parseAppsScriptData([['', '2'], ['WOD', cell]]); const x = d.rows[0].cells[0];
    const cs = extractTimerConfigs(x.lines, x.header, 0) || [];
    if (cs.length !== 1) return { n: cs.length };
    configureTimer(cs[0].type, cs[0]); const total = getTimerTotalMs() / 1000;
    const at = s => tabataPhaseAt(s * 1000).phase;
    const out = { n: 1, label: cs[0].label, total, a: at(0), b: at(900), c: at(1020) };
    timerType = null; timerConfig = {}; timerState = 'idle';
    return out;
  });
  ok('A/B blocks under "15 min work, 2 min rest": one clock, A · 2′ rest · B = 32:00',
     r.n === 1 && r.total === 1920 && r.a === 'work' && r.b === 'rest' && r.c === 'work', JSON.stringify(r));
}

// ── "(S sets)" does NOT move the rest (Noam, 2026-12-07 — corrected the same
// day after a misreading shipped as v189). WOD 3: "3 min amrap, 1 min rest x4
// (2 sets)" over 1# / 2# = 3′ work · 1′ rest after EVERY station, ×4, ending on
// the last AMRAP: 15:00.
{
  const r = await page.evaluate(() => {
    const cell = '3 min amrap, 1 min rest x4 (2 sets)\n1# 20/15 cal machine\nmax double hang DB snatch\n\n2# 20/15 T2B/ 20 V UPS\n15 squat jump\nmax wall walk/ push up\n\n';
    const d = parseAppsScriptData([['', '3'], ['WOD', cell]]); const x = d.rows[0].cells[0];
    const cs = extractTimerConfigs(x.lines, x.header, 0) || [];
    if (cs.length !== 1) return { n: cs.length };
    configureTimer(cs[0].type, cs[0]); const total = getTimerTotalMs() / 1000;
    const at = s => tabataPhaseAt(s * 1000).phase;
    const out = { n: 1, total, seq: [0, 179, 180, 239, 240, 420, 480, 660, 720, 899].map(at).join(',') };
    timerType = null; timerConfig = {}; timerState = 'idle';
    return out;
  });
  ok('"(2 sets)" over 2 stations: 3′ work · 1′ rest after every station ×4 = 15:00 (the rest is not moved)',
     r.n === 1 && r.total === 900 && r.seq === 'work,work,rest,rest,work,rest,work,rest,work,work', JSON.stringify(r));
}

// ── The buttons stay where they are (coach, 2026-10-11: "the buttons move
// when you go from screen to screen"). Measured on a real render at 1080p:
// the bottom nav slid 63px every time a clock appeared or a stage change
// cleared it (⏸ 🔊 ⏹ toggled display:none on a center-anchored bar), and the
// clock's ⏹ עצור sat at three different heights (AMRAP / interval / ⏭ shown).
// Rule: no control may change the size of the box that positions the others.
{
  const p2 = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await p2.addInitScript(() => localStorage.setItem('wodboard-gym-pin', '1986'));
  await p2.route('**/*', r => (r.request().url().startsWith('file:') ? r.continue() : r.abort()));
  await p2.goto(INDEX);
  await p2.waitForFunction('typeof renderWorkout === "function"');
  await p2.evaluate(() => {
    renderWorkout(parseAppsScriptData([['', '1', '2'],
      ['WOD', 'warm up: 7 MIN\n10 air squat', '2:00 min work, 2 min rest x 4 sets\n5 burpee'],
      ['CARDIO', 'AMRAP 12\n10 wall ball', 'every 2 min x 6\n2 reps']]));
    setDisplayMode('wod'); updateTvNav();
  });
  const NAV = ['tvPrev', 'tvNext', 'tvCenterBtn', 'tvTimerBtn', 'tvTimerSetupBtn'];
  const pos = (ids) => p2.evaluate((ids) => ids.map(id => {
    const e = document.getElementById(id); const r = e.getBoundingClientRect();
    return getComputedStyle(e).visibility === 'hidden' || r.width === 0 ? null : [Math.round(r.x), Math.round(r.y)];
  }), ids);
  const STATES = [
    ['all parts', ''],
    ['► part', 'navigatePart(1)'],
    ['⊙', 'toggleCenterFocus()'],
    ['AMRAP 3-2-1', "configureTimer('amrap',{minutes:12}); timerState='countdown321'; timerCountdownNum=3; showFloatingTimerBar(); updateFloatingTimerBar();"],
    ['AMRAP running', "timerState='running'; timerStartedAt=performance.now(); updateFloatingTimerBar();"],
    ['⊙ off', 'toggleCenterFocus()'],
    ['► clears', 'navigatePart(1)'],
    ['interval running', "configureTimer('tabata',{work:120,rest:120,rounds:4}); timerState='running'; timerStartedAt=performance.now(); showFloatingTimerBar(); updateFloatingTimerBar();"],
    ['interval paused', "timerState='paused'; updateFloatingTimerBar();"],
    ['finished', "timerState='finished'; updateFloatingTimerBar();"],
    ['CARDIO', "setTvSection('CARDIO')"],
  ];
  const navSeen = new Set(), stopSeen = new Set(), skipSeen = new Set();
  for (const [, js] of STATES) {
    if (js) await p2.evaluate(js);
    await p2.waitForTimeout(450);
    navSeen.add(JSON.stringify(await pos(NAV)));
    const [stop, skip] = await pos(['ftbStopBtn', 'ftbSkipBtn']);
    // ±1px: the clock box is centered by translateX(-50%), so an odd width rounds.
    if (stop) stopSeen.add(`${Math.round(stop[0] / 3)},${stop[1]}`);
    if (skip) skipSeen.add(`${Math.round(skip[0] / 3)},${skip[1]}`);
  }
  ok('fixed buttons: ◄ ► ⊙ ▶ ⏱＋ never move across stages, ⊙, clock on/off, WOD↔CARDIO', navSeen.size === 1, [...navSeen].join(' | '));
  ok('fixed buttons: the clock\'s ⏹ עצור sits in ONE place for AMRAP, 3-2-1, interval, paused and finished', stopSeen.size === 1, [...stopSeen].join(' | '));
  ok('fixed buttons: ⏭ הבא appears in place (no neighbour moves when it shows)', skipSeen.size === 1, [...skipSeen].join(' | '));
  await p2.close();
}

// ── The carried view comes BACK after the reload (2026-10-12) ──
// carry → (reload) → restoreCarriedView on a real render: the centred stage,
// the section and the part are what the class sees again; a part the new
// sheet no longer has is not invented; a stale finish in 'timer' mode is not
// carried; an old note is ignored; and 🔄 (manual) carries nothing.
{
  const p3 = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await p3.addInitScript(() => localStorage.setItem('wodboard-gym-pin', '1986'));
  await p3.route('**/*', r => (r.request().url().startsWith('file:') ? r.continue() : r.abort()));
  await p3.goto(INDEX);
  await p3.waitForFunction('typeof renderWorkout === "function"');
  const render = `renderWorkout(parseAppsScriptData([['', '1', '2', '3'],
      ['WOD', 'warm up: 7 MIN\\n10 air squat', 'every 2:30 x 5\\n5 back squat', 'for time\\n7 rft:\\n8 thrusters'],
      ['CARDIO', 'tabata\\nair squat', 'amrap 18\\n20 burpee', 'cash out\\n20 sit ups']]));`;
  const fresh = `(() => { ${render} displayMode = 'wod'; setDisplayMode('wod'); sectionFilter = null; applySectionFilter(); partFocusIndex = null; centerFocus = false; applyPartFocus(); applyCenterFocus(); })()`;
  const state = `({ displayMode, sectionFilter, partFocusIndex, centerFocus,
      overlayOpen: document.getElementById('tvCenterOverlay').classList.contains('open') })`;

  await p3.evaluate(fresh);
  await p3.evaluate(`(() => { setTvSection('WOD'); navigatePart(1); navigatePart(1); })()`);
  await p3.waitForTimeout(300);
  const before = await p3.evaluate(state);
  await p3.evaluate('carryViewAcrossReload()');
  await p3.evaluate(fresh);                                  // what a reload produces
  const restored = await p3.evaluate('restoreCarriedView()');
  await p3.waitForTimeout(300);
  const after = await p3.evaluate(state);
  ok('carried view: centred part 2 of WOD comes back after the reload',
     before.centerFocus === true && before.partFocusIndex === 1 && before.overlayOpen
     && after.sectionFilter === 'WOD' && after.partFocusIndex === 1 && after.centerFocus === true && after.overlayOpen
     && !!restored, JSON.stringify({ before, after }));
  ok('carried view: read once, then gone', (await p3.evaluate(`sessionStorage.getItem('wodboard-carry-view')`)) === null);

  // A part the new sheet no longer has → the whole board, not an invented part.
  await p3.evaluate(`sessionStorage.setItem('wodboard-carry-view', JSON.stringify({ displayMode: 'wod', sectionFilter: 'WOD', partFocusIndex: 7, centerFocus: true, at: Date.now() }))`);
  await p3.evaluate(fresh); await p3.evaluate('restoreCarriedView()');
  const gone = await p3.evaluate(state);
  ok('carried view: a part that no longer exists falls back to the whole board', gone.partFocusIndex === null && gone.centerFocus === false && !gone.overlayOpen, JSON.stringify(gone));

  // An old note (a reload that happened long ago) is ignored.
  await p3.evaluate(`sessionStorage.setItem('wodboard-carry-view', JSON.stringify({ displayMode: 'wod', sectionFilter: 'WOD', partFocusIndex: 1, centerFocus: true, at: Date.now() - 10 * 60000 }))`);
  await p3.evaluate(fresh);
  ok('carried view: a stale note is ignored', (await p3.evaluate('restoreCarriedView()')) === null && (await p3.evaluate('partFocusIndex')) === null);

  // A stale finish shown in timer mode: the reload clears it — 'timer' is not carried.
  await p3.evaluate(`(() => { _bootView = { displayMode: 'wod', sectionFilter: null, partFocusIndex: null, centerFocus: false };
      configureTimer('amrap',{totalSeconds:720}); timerState = 'finished'; timerFinishedAt = Date.now() - 16 * 60000; _lastInteractionAt = 0;
      displayMode = 'timer'; carryViewAcrossReload(); resetTimer(); })()`);
  const tm = await p3.evaluate(`JSON.parse(sessionStorage.getItem('wodboard-carry-view') || 'null')`);
  ok('carried view: a stale finish in timer mode goes back to the board, not to the dead clock', tm && tm.displayMode === 'wod', JSON.stringify(tm));
  await p3.evaluate(`sessionStorage.removeItem('wodboard-carry-view')`);

  // 🔄 is a deliberate fresh start: it carries nothing.
  await p3.evaluate(`(() => { _doReload = () => {}; partFocusIndex = 1; centerFocus = true; document.getElementById('reloadBtn').click(); })()`);
  ok('🔄 (manual reload) carries no view', (await p3.evaluate(`sessionStorage.getItem('wodboard-carry-view')`)) === null);
  await p3.close();
}

// ── Coach 2026-12-17 (two voice notes): rest 0 = no rest · the set number
// moves only when WORK starts · the clock may sit on the SIDE ──────────────
{
  console.log('\nCoach 2026-12-17: no rest, set number in rest, clock on the side');
  const p4 = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await p4.addInitScript(() => { localStorage.setItem('wodboard-gym-pin', '1986'); localStorage.removeItem('wodboard-clock-side'); });
  await p4.route('**/*', r => (r.request().url().startsWith('file:') ? r.continue() : r.abort()));
  p4.on('pageerror', e => { if (/^_\w+Cb_\d+ is not defined$/.test(e.message)) return; fail++; console.log('❌ pageerror: ' + e.message); });
  await p4.goto(INDEX);
  await p4.waitForFunction('typeof renderWorkout === "function"');

  // (1) Her ⏱＋ setup with rest 0:00 — the clock used to add 10″ after every set
  // (`restSeconds || 10`): 18 × 2:00 ran 39′ instead of 36′.
  const noRest = await p4.evaluate(`(() => {
    configureTimer('tabata', { workSeconds: 120, restSeconds: 0, rounds: 18 });
    const total = getTimerTotalMs() / 60000;
    const a = tabataPhaseAt(0), b = tabataPhaseAt(121000), z = tabataPhaseAt(36 * 60000 - 500);
    return { total, phases: a.totalPhases, a: [a.phase, a.workRound, a.phaseIndex],
             b: [b.phase, b.workRound, b.phaseIndex], z: [z.phase, z.workRound, z.phaseIndex] };
  })()`);
  ok('rest 0 = no rest: 18 × 2:00 is 36′, not 39′', noRest.total === 36, JSON.stringify(noRest));
  ok('rest 0: one phase per set (18), every one WORK, numbered 1…18',
    noRest.phases === 18 && noRest.a.join() === 'work,1,1' && noRest.b.join() === 'work,2,2' && noRest.z.join() === 'work,18,18',
    JSON.stringify(noRest));
  ok('a MISSING rest still takes the classic 10″', await p4.evaluate(`(() => { configureTimer('tabata', { workSeconds: 20, rounds: 8 }); return getTimerTotalMs() === 240000; })()`));
  ok('the ⏱＋ form shows rest 0 as "ללא"', await p4.evaluate(`(() => { TimerSetup.openFromDetected(); TimerSetup.seedDefaults('tabata'); TimerSetup.draft.restSeconds = 0; TimerSetup.render();
      const t = document.getElementById('tsuBody').textContent; TimerSetup.close(); return /ללא/.test(t) && tsuFieldsFor('tabata', {}).some(f => f.key === 'restSeconds' && f.min === 0); })()`));

  // (3) "1 min work, 2 min rest" ×6 — entering the rest after set 1 showed →R2.
  const roundIn = async (ms) => p4.evaluate(`(() => {
    resetTimer(); configureTimer('tabata', { workSeconds: 60, restSeconds: 120, rounds: 6 });
    timerState = 'running'; timerElapsed = ${ms}; timerStartedAt = performance.now();
    showFloatingTimerBar(); updateFloatingTimerBar();
    return getTimerDisplayData().tabataPhase + ' ' + document.getElementById('ftbRound').textContent;
  })()`);
  const w1 = await roundIn(30000), r1 = await roundIn(90000), w2 = await roundIn(185000);
  ok('set number: work of set 1 shows R1/6', /^work R1\/6\b/.test(w1), w1);
  ok('set number: the rest AFTER set 1 still shows R1/6 (no →R2)', /^rest R1\/6\b/.test(r1) && !/→/.test(r1), r1);
  ok('set number: it moves to R2/6 when work starts', /^work R2\/6\b/.test(w2), w2);
  await p4.evaluate(`(() => { setDisplayMode('timer'); timerElapsed = 90000; renderTimerDisplay(); })()`);
  const full = await p4.evaluate(`document.getElementById('timerArea').textContent`);
  ok('set number: full-screen clock in rest shows "Round 1 / 6" too', /Round 1 \/ 6/.test(full) && !/→/.test(full), full.slice(0, 120));
  await p4.evaluate(`(() => { resetTimer(); hideFloatingTimerBar(); setDisplayMode('wod'); })()`);

  // (1) Clock on the side: six stations get the full height back.
  await p4.evaluate(`(() => { renderWorkout(parseAppsScriptData([['', '1', '2'],
      ['WOD', 'amrap 12\\n10 burpee', 'every 2:00 x 18\\n1# run 300 m\\n2# max burpee to plate\\n3# 300 m row\\n4# max wallball\\n5# 200 s.u/100 d.u\\n6# max lunges with ball']]));
      setDisplayMode('wod'); sectionFilter = null; applySectionFilter(); partFocusIndex = 1; applyPartFocus(); })()`);
  await p4.waitForTimeout(600);
  const measure = `(() => {
    const ws = [...document.querySelectorAll('#wodArea .part-block:not(.part-hidden) .exercise-line, #tvCenterOverlay.open .exercise-line')]
      .filter(e => e.offsetParent && /burpee to plate/.test(e.textContent));
    const line = ws[ws.length - 1];
    const bar = document.getElementById('floatingTimerBar').getBoundingClientRect();
    const r = line ? line.getBoundingClientRect() : null;
    return { fs: line ? parseFloat(getComputedStyle(line).fontSize) : 0,
             overlap: !!r && r.left < bar.right && r.right > bar.left && r.top < bar.bottom && r.bottom > bar.top,
             side: document.documentElement.classList.contains('clock-side'),
             btn: document.getElementById('ftbSideBtn').textContent.trim(),
             stop: (b => [Math.round(b.left), Math.round(b.top)].join())(document.getElementById('ftbStopBtn').getBoundingClientRect()) };
  })()`;
  const noClock = await p4.evaluate(measure);
  const dock = `(() => { configureTimer('tabata', { workSeconds: 120, restSeconds: 0, rounds: 18 }); timerState = 'running'; timerStartedAt = performance.now(); showFloatingTimerBar(); updateFloatingTimerBar(); })()`;
  await p4.evaluate(dock);
  await p4.waitForTimeout(900);
  // AUTOMATIC (Noam 2026-12-17): six stations lose ~40% under a top clock ⇒ the board puts it on the side.
  const auto6 = await p4.evaluate(measure);
  ok('automatic: six stations ⇒ the clock goes to the side by itself', auto6.side && /למעלה/.test(auto6.btn), JSON.stringify(auto6));
  ok('nothing is stored: the choice is not remembered', (await p4.evaluate(`localStorage.getItem('wodboard-clock-side')`)) === null);
  // The coach flips it: key l ⇒ top, and the automatic pass does NOT undo her choice.
  await p4.keyboard.press('l');
  await p4.waitForTimeout(700);
  await p4.evaluate('autoPlaceClock()');
  await p4.waitForTimeout(300);
  const top = await p4.evaluate(measure);
  ok('the coach can override: key l puts it back on top, and it stays there', !top.side && /לצד/.test(top.btn), JSON.stringify(top));
  await p4.keyboard.press('l');
  await p4.waitForTimeout(700);
  const side = await p4.evaluate(measure);
  ok('side clock: the stations are bigger than under the top clock', side.fs > top.fs * 1.2, `top ${top.fs}px · side ${side.fs}px · no clock ${noClock.fs}px`);
  ok('side clock: no station line sits under the clock', !side.overlap && !top.overlap, JSON.stringify({ top: top.overlap, side: side.overlap }));
  // Buttons never move: ⏹ in the side box sits in one place across states.
  const stops = new Set();
  for (const cfg of [`'tabata', { workSeconds: 60, restSeconds: 120, rounds: 6 }`, `'amrap', { totalSeconds: 720 }`, `'emom', { totalSeconds: 600, intervalSeconds: 60 }`]) {
    await p4.evaluate(`(() => { configureTimer(${cfg}); timerState = 'running'; timerElapsed = 90000; timerStartedAt = performance.now(); updateFloatingTimerBar(); })()`);
    await p4.waitForTimeout(150);
    stops.add((await p4.evaluate(measure)).stop);
  }
  // ±2px: the centred action row lands on a half pixel (166.5) and rounds either way.
  const xy = [...stops].map(v => v.split(',').map(Number));
  const spread = k => Math.max(...xy.map(a => a[k])) - Math.min(...xy.map(a => a[k]));
  ok('side clock: ⏹ עצור sits in ONE place for interval, AMRAP and EMOM', spread(0) <= 2 && spread(1) <= 2, [...stops].join(' | '));
  // Her override ends with the clock: flip to top, stop, start again ⇒ automatic (side) again.
  await p4.evaluate('toggleClockSide()');
  await p4.evaluate(`(() => { coachStopTimer(); hideFloatingTimerBar(); })()`);
  await p4.evaluate(dock);
  await p4.waitForTimeout(900);
  ok('the override lasts one clock: the next clock is automatic again', (await p4.evaluate(measure)).side);
  await p4.evaluate(`(() => { coachStopTimer(); hideFloatingTimerBar(); })()`);
  // A short, wide workout loses little under the top clock ⇒ the big top clock stays.
  await p4.evaluate(`(() => { renderWorkout(parseAppsScriptData([['', '1', '2', '3'],
      ['WOD', 'amrap 12\\n10 burpee', 'for time\\n50 wall ball', 'every 1:00 x 10\\n5 power clean']]));
      setDisplayMode('wod'); sectionFilter = null; applySectionFilter(); partFocusIndex = null; applyPartFocus(); applyCenterFocus(); })()`);
  await p4.waitForTimeout(500);
  await p4.evaluate(`(() => { configureTimer('amrap', { totalSeconds: 720 }); timerState = 'running'; timerStartedAt = performance.now(); showFloatingTimerBar(); updateFloatingTimerBar(); })()`);
  await p4.waitForTimeout(900);
  const wide = await p4.evaluate(`(() => { const r = autoPlaceClock(); return { r, side: document.documentElement.classList.contains('clock-side') }; })()`);
  ok('automatic: a short workout keeps the big clock on top', wide.side === false, JSON.stringify(wide));
  await p4.close();
}

await browser.close();
console.log(`\n──────────────────────────────────────────────\n${pass} pass · ${fail} fail`);
process.exit(fail ? 1 : 0);
