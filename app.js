// Gym plan app. Reads the plan from plan.js, keeps all logs on this phone (localStorage).
'use strict';

/* ---------- Dates ---------- */
const now = () => (window.__NOW ? new Date(window.__NOW) : new Date());
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = (s) => { const [y, mo, d] = s.split('-').map(Number); return new Date(y, mo - 1, d, 12); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const dayDiff = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
const today = () => iso(now());
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAYS_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const nice = (s) => { const d = parse(s); return d.getDate() + ' ' + MONTHS[d.getMonth()]; };
const short = (s) => { const d = parse(s); return DAYS[(d.getDay() + 6) % 7] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3); };

/* ---------- State ---------- */
const KEY = 'gym-plan-v1';
const fresh = () => ({ v: 1, start: PLAN.defaultStart, baseline: 0, weeks: {}, logs: {}, knee: {}, sledPref: { leg1: false, leg2: true }, layout: 'satsun', active: null, customEx: {} });
let S = fresh();
try { const raw = localStorage.getItem(KEY); if (raw) S = Object.assign(fresh(), JSON.parse(raw)); } catch (e) { /* start fresh */ }
let saveFailed = false;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); saveFailed = false; } catch (e) { saveFailed = true; } };

function fixes() { // one-time corrections to logged data, and defaults added after the first release
  if (!S.fix1214) { // the sled drag of Monday 14 December 2026 was 5 lengths of a 10 m track
    Object.values(S.logs).forEach((l) => {
      if (l.date !== '2026-12-14' || !l.moves) return;
      l.moves.forEach((mv) => {
        if (mv.ex !== 'sled' || !mv.sets || !mv.sets.length) return;
        const d = mv.sets.filter((x) => x.done), w = Math.max.apply(null, (d.length ? d : mv.sets).map((x) => x.w || 0));
        mv.sets = [0, 1, 2, 3, 4].map(() => ({ w, r: 1, len: 10, done: true }));
      });
    });
    S.fix1214 = true;
  }
  if (!S.sledLen) S.sledLen = 10;
}
fixes(); save();
const lenOf = (set) => set.len || 20; // sled lengths logged before the track length was editable were entered as 20 m

const ui = { tab: 'week', view: null, sel: null, rest: null, confirmSwap: false };
const wk = (c) => (S.weeks[c] = S.weeks[c] || {});
const curWeek = () => Math.floor(dayDiff(S.start, today()) / 7);
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const TYPES = { legs: 'Legs', upper: 'Upper body', other: 'Other' };
function defOf(x) { // x is a schedule item or a log; custom sessions carry their own name and type
  if (x.id !== 'custom') return SESSIONS[x.id];
  return { title: x.name, sub: 'custom · ' + TYPES[x.type].toLowerCase(), color: x.type === 'legs' ? 'legs' : x.type === 'upper' ? 'upper' : 'other', leg: x.type === 'legs', custom: true };
}
const exOf = (id) => EX[id] || S.customEx[id] || { name: id, kind: 'load', step: 2.5, start: 0 };

/* ---------- Schedule ---------- */
const doneInWeek = (c) => Object.values(S.logs).some((l) => l.c === c && l.done);
function isOff(c) {
  const w = S.weeks[c];
  if (w && w.off === true) return true;
  if (w && w.off === false) return false;
  return c >= 0 && c < curWeek() && !doneInWeek(c); // a fully missed week extends the plan
}
function planWeek(c) {
  if (c < 0) return 0;
  let n = c + 1;
  for (let i = 0; i < c; i++) if (isOff(i)) n--;
  return n;
}
const LAYOUTS = { satsun: 'Legs Sat, swim Sun', sunsat: 'Swim Sat, legs Sun', sat: 'Both on Saturday', sun: 'Both on Sunday' };
const PATTERNS = { normal: 'Normal week', skip: 'Skip weekend', shift: 'Missed Monday' };

function items(c) {
  const days = [[], [], [], [], [], [], []];
  if (c < 0 || isOff(c) || planWeek(c) > PLAN.weeks) return days;
  const w = S.weeks[c] || {}, list = [];
  const put = (d, id) => list.push({ id, d, c, key: c + ':' + id });
  const pattern = w.pattern || 'normal';
  if (pattern === 'skip') { put(0, 'upper'); put(2, 'leg1'); put(4, 'leg2'); }
  else if (pattern === 'shift') { put(2, 'leg1'); put(4, 'upper'); put(5, 'swim'); put(6, 'leg2'); }
  else {
    put(0, 'upper'); put(2, 'leg1');
    const lay = w.layout || S.layout;
    if (lay === 'satsun') { put(5, 'leg2'); put(6, 'swim'); }
    else if (lay === 'sunsat') { put(5, 'swim'); put(6, 'leg2'); }
    else if (lay === 'sat') { put(5, 'leg2'); put(5, 'swim'); }
    else { put(6, 'leg2'); put(6, 'swim'); }
  }
  Object.keys(w.extra || {}).forEach((k) => {
    const [d, id] = k.split(':');
    list.push({ id, d: +d, c, key: c + ':x' + d + ':' + id, extra: true, xk: k });
  });
  Object.keys(w.custom || {}).forEach((cid) => {
    const cu = w.custom[cid];
    list.push({ id: 'custom', d: cu.d, c, key: c + ':c:' + cid, cid, name: cu.name, type: cu.type, replaces: cu.replaces });
  });
  const replaced = w.replaced || {}, moved = w.moved || {};
  list.forEach((it) => {
    if (replaced[it.key]) return; // a custom session stands in for this one
    if (it.key in moved) it.d = moved[it.key]; // dragged to another day
    days[it.d].push(it);
  });
  return days;
}
function moveItem(key, d) { const w = wk(+key.split(':')[0]); w.moved = w.moved || {}; w.moved[key] = d; }
const dateOf = (c, d) => addDays(S.start, c * 7 + d);
// A session is started once its clock runs or a set is logged. Opening it to read the plan does not count.
const isStarted = (log) => log.id === 'custom' || !!log.t0 || !!log.editing || (!!log.moves && log.moves.some((mv) => mv.sets && mv.sets.some((x) => x.done)));
const elapsed = (log) => (log.acc || 0) + (log.runFrom ? Date.now() - log.runFrom : 0);
function minsOf(log) { // session length in minutes without paused time; older logs have only a start and an end
  const d = log.dur != null ? log.dur : (log.finishedAt || 0) - (log.startedAt || 0);
  return d > 0 ? Math.max(1, Math.round(d / 6e4)) : null;
}
function startClock(log) { // start the workout clock, or resume it after a pause
  if (log.editing || log.done) return;
  if (!log.t0) { log.t0 = Date.now(); log.startedAt = log.t0; log.acc = 0; log.runFrom = log.t0; log.date = today(); }
  else if (!log.runFrom) log.runFrom = Date.now();
}
function finishLog(log) {
  if (log.editing) { delete log.editing; log.done = true; return; } // a corrected past session keeps its date and length
  log.dur = elapsed(log); log.runFrom = null; log.done = true; log.finishedAt = Date.now();
}
function status(it) {
  const log = S.logs[it.key];
  if (log && log.done) return 'done';
  if ((S.weeks[it.c] || {}).pass && S.weeks[it.c].pass[it.key]) return 'passed';
  if (log && isStarted(log)) return 'started';
  const dt = dateOf(it.c, it.d), t = today();
  return dt < t ? 'missed' : dt === t ? 'today' : 'upcoming';
}
function legOn(abs) { // is there leg work on this absolute day number?
  const c = Math.floor(abs / 7), d = ((abs % 7) + 7) % 7;
  return items(c)[d].some((it) => defOf(it).leg);
}
const groupsOf = (it) => (it.id === 'full' ? ['legs', 'upper'] : defOf(it).leg ? ['legs'] : it.id === 'upper' || (it.id === 'custom' && it.type === 'upper') ? ['upper'] : []);
function clash(it) { // another session for the same muscle group less than 48 hours away
  const g = groupsOf(it);
  if (!g) return null;
  const abs = it.c * 7 + it.d;
  for (const o of [-1, 0, 1]) {
    const a = abs + o, c = Math.floor(a / 7), d = ((a % 7) + 7) % 7;
    const hit = items(c)[d].find((x) => x.key !== it.key && groupsOf(x).some((y) => g.includes(y)) && status(x) !== 'passed');
    if (hit) return hit;
  }
  return null;
}
const cuffAllowed = (c, d) => planWeek(c) >= PLAN.cuffFromWeek && ![-1, 0, 1].some((o) => legOn(c * 7 + d + o));
function sledFor(c, id) {
  const w = S.weeks[c] || {};
  if (w.sled && id in w.sled) return w.sled[id];
  if (id === 'leg2' && w.pattern === 'skip') return false;
  return !!S.sledPref[id];
}

/* ---------- Building a session ---------- */
function build(id, week, sled, home) {
  const def = SESSIONS[id], ph = PLAN.phase(week);
  if (def.simple) return { def, warm: [], main: [], cool: [], ph };
  const src = home && def.atHome ? def.atHome : def; // the home version of a gym session
  const main = src.main(sled).map((s) => {
    const o = Object.assign({}, s);
    if (!o.fixed && o.ex !== 'sled') o.sets = Math.min(o.sets, ph.maxSets);
    if (o.ex === 'sled' && ph.maxSets < 3) o.sets = 3;
    if (ph.heavy && o.heavy) { o.lo = 6; o.hi = 10; }
    return o;
  });
  return { def, warm: src.warm(sled), main, cool: src.cool(sled), ph, home: src !== def, kit: src.kit };
}
const bl = (log) => build(log.id, log.week, log.sled, log.home);
const homeFor = (it, log) => !!SESSIONS[it.id].atHome && (log ? !!log.home : !!((S.weeks[it.c] || {}).home || {})[it.key]);
const anyDone = (log) => log.moves.some((mv) => mv.sets && mv.sets.some((x) => x.done));
function switchHome(log, v) { // gym to home or back, only while no set is logged
  const a = bl(log), b = build(log.id, log.week, log.sled, v);
  const ticks = (from, to, done) => to.map((id) => !!done[from.indexOf(id)]);
  log.warm = ticks(a.warm, b.warm, log.warm); log.cool = ticks(a.cool, b.cool, log.cool);
  log.moves = b.main.map((slot) => ({ ex: slot.ex, sets: null, effort: null }));
  log.home = v; log.step = 0; ui.plan = log.key; ui.rest = null; ui.over = false; ui.confirmFinish = false; ui.confirmSwap = false;
}
const placeSeg = (key, home, off) => `<div class="seg" role="group" aria-label="Place">
    <button data-a="home" data-k="${key}" data-v="0" aria-pressed="${!home}" ${off ? 'disabled' : ''}>Gym</button>
    <button data-a="home" data-k="${key}" data-v="1" aria-pressed="${home}" ${off ? 'disabled' : ''}>Home</button></div>`;
function minutes(b) {
  if (!b.main.length) return 25;
  const work = b.main.reduce((t, s) => t + s.sets * (s.rest + (EX[s.ex].side ? 75 : 45)), 0) / 60;
  return Math.round((work + b.warm.length * 2 + b.cool.length * 1.7) / 5) * 5;
}
function range(slot, exId) { // rep range, adjusted when a swap changes reps to seconds or back
  const was = EX[slot.ex].kind === 'time', is = EX[exId].kind === 'time';
  if (is && !was) return [30, 40];
  if (!is && was) return [10, 10];
  return [slot.lo, slot.hi];
}
function doseText(slot, exId, mv, key) {
  const e = EX[exId], [lo, hi] = range(slot, exId);
  if (slot.fixed) return slot.fixed.join(', ') + ' reps' + (e.side ? ' each side' : '');
  if (e.kind === 'sled') { // lengths and track length follow this session, or else the last one
    const sets = mv && mv.sets ? mv.sets : (lastLog(exId, key) || {}).sets;
    return sets ? sets.length + ' × ' + lenOf(sets[0]) + ' m' : slot.sets + ' × ' + (S.sledLen || 10) + ' m';
  }
  const txt = hi > lo ? lo + '–' + hi : '' + lo;
  return slot.sets + ' × ' + txt + (e.kind === 'time' ? ' s' : '') + (e.side ? ' each side' : '');
}

/* ---------- Progression ---------- */
function lastLog(exId, notKey) {
  let best = null;
  Object.values(S.logs).forEach((l) => {
    if (l.key === notKey || !l.moves) return;
    l.moves.forEach((mv) => {
      if (mv.ex !== exId || !mv.sets) return;
      const sets = mv.sets.filter((s) => s.done);
      if (sets.length && (!best || l.startedAt > best.at)) best = { at: l.startedAt, date: l.date, sets, effort: mv.effort };
    });
  });
  return best;
}
function kneeRaise() { // how far the latest scored leg session sat above normal
  let last = null;
  Object.values(S.logs).forEach((l) => {
    if (l.done && defOf(l).leg && typeof S.knee[l.key] === 'number' && (!last || l.startedAt > last.startedAt)) last = l;
  });
  return last ? S.knee[last.key] - S.baseline : 0;
}
const roundTo = (v, step) => Math.max(0, Math.round(v / step) * step);
function target(exId, slot, leg, notKey) {
  const e = EX[exId], h = lastLog(exId, notKey);
  const [lo, hi] = range(slot, exId);
  const weighted = e.kind === 'load' || e.kind === 'sled';
  if (!h) return { w: weighted ? e.start : null, r: e.kind === 'sled' ? 1 : lo, note: weighted ? 'First time. This weight is a cautious guess: change it to what feels right.' : 'First time. Start at the low end.' };
  const w = weighted ? Math.max.apply(null, h.sets.map((s) => s.w || 0)) : null;
  const minR = Math.min.apply(null, h.sets.map((s) => s.r));
  const clamp = (r) => Math.min(hi, Math.max(lo, r));
  if (slot.fixed || e.kind === 'sled') {
    const up = e.kind === 'sled' && h.effort === 'easy';
    return { w: up ? w + e.step : w, r: 1, note: up ? 'Last time felt easy: a little more load.' : 'Same as last time.' };
  }
  const raise = leg ? kneeRaise() : 0;
  if (raise >= 3) return { w: weighted ? roundTo(w * 0.9, e.step) : null, r: lo, note: 'Your knee score was well above normal, so the weight is about 10% lower today.' };
  if (raise >= 1) return { w, r: clamp(minR), note: 'Your knee score was above normal, so hold here today.' };
  if (minR >= hi && h.effort !== 'hard') {
    if (weighted && e.max && w + e.step > e.max) return { w, r: hi, note: 'Top of the range at your heaviest home weight. Lower over three seconds, or add a one-second pause.' };
    if (weighted) return { w: w + e.step, r: lo, note: 'You reached the top of the range, so the weight goes up.' };
    return { w: null, r: hi, note: 'Top of the range. Slow it down or add a pause to make it harder.' };
  }
  if (minR < lo) return { w, r: lo, note: 'Same weight. Build up to ' + lo + (e.kind === 'time' ? ' seconds.' : ' reps.') };
  return { w, r: clamp(minR + (e.kind === 'time' ? 5 : 1)), note: e.kind === 'time' ? 'Aim for five more seconds.' : 'Same weight. Aim for one more rep.' };
}
function initSets(log, i, b) {
  const mv = log.moves[i], slot = b.main[i];
  if (mv.sets) return;
  const t = target(mv.ex, slot, !!b.def.leg, log.key);
  mv.note = t.note;
  if (EX[mv.ex].kind === 'sled') { // build on the last session: the same number of lengths on the same track
    const h = lastLog(mv.ex, log.key), n = h ? h.sets.length : slot.sets, len = (h && h.sets[0].len) || S.sledLen || 10;
    mv.sets = Array.from({ length: n }, () => ({ w: t.w, r: 1, len, done: false }));
    return;
  }
  mv.sets = Array.from({ length: slot.sets }, (_, k) => ({ w: t.w, r: slot.fixed ? slot.fixed[k] : t.r, done: false }));
}

/* ---------- Small HTML helpers ---------- */
const IC = {
  check: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 9.5l3.5 3.5 7.5-8.5"/></svg>',
  left: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 4l-6 6 6 6"/></svg>',
  right: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 4l6 6-6 6"/></svg>',
  play: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>',
  swap: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h11l-3-3M15 12H4l3 3"/></svg>',
};
IC.pause = '<svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true"><path d="M3 2h3v10H3zM8 2h3v10H8z"/></svg>';
IC.list = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M3 4.5h12M3 9h12M3 13.5h12"/></svg>';
IC.x ='<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l9 9M13.5 4.5l-9 9"/></svg>';
const kg = (w) => (Math.round(w * 100) / 100) + ' kg';
const BLOCK = { upper: 'Upper', leg1: 'Legs 1', leg2: 'Legs 2', swim: 'Swim', cuff: 'Cuff', full: 'Full body' };
const mmss = (sec) => Math.floor(sec / 60) + ':' + pad(Math.max(0, sec % 60));

/* ---------- Week view ---------- */
function kneePrompt() {
  const t = today();
  const due = Object.values(S.logs)
    .filter((l) => l.done && defOf(l).leg && l.date < t && dayDiff(l.date, t) <= 3 && S.knee[l.key] === undefined)
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  if (!due) return '';
  let b = '';
  for (let n = 0; n <= 10; n++) b += `<button class="score" data-a="knee" data-k="${due.key}" data-n="${n}" aria-label="${n} out of 10">${n}</button>`;
  return `<section class="knee"><h2>How is your knee today?</h2>
    <p>After ${esc(defOf(due).title)} on ${short(due.date)}. 0 is no symptoms, 10 is the worst. Your normal is ${S.baseline}.</p>
    <div class="scores">${b}</div><button class="text-btn" data-a="knee" data-k="${due.key}" data-n="skip">Skip this one</button></section>`;
}

function renderWeek() {
  const cw = curWeek();
  if (ui.view === null) ui.view = Math.max(0, cw);
  const c = ui.view, days = items(c), t = today(), pw = planWeek(c), off = isOff(c), over = pw > PLAN.weeks;
  if (!ui.sel || ui.sel.c !== c) {
    const td = c === cw ? (parse(t).getDay() + 6) % 7 : days.findIndex((d) => d.length);
    ui.sel = { c, d: td < 0 ? 0 : td };
  }
  const d = ui.sel.d;
  const title = over ? 'Plan complete' : off ? 'Week off' : `Week ${pw} of ${PLAN.weeks}`;
  let grid = '';
  for (let i = 0; i < 7; i++) {
    const dt = dateOf(c, i), its = days[i];
    const col = its.length ? defOf(its[0]).color : 'rest';
    let blocks = its.map((it) => {
      const st = status(it);
      const df = defOf(it), lg = S.logs[it.key], hm = it.id !== 'custom' && homeFor(it, lg), sled = !hm && df.sledSwitch && (lg ? lg.sled : sledFor(c, it.id));
      return `<span class="blk ${df.color} ${st}" ${st === 'done' ? '' : 'data-k="' + it.key + '"'}>${st === 'done' ? IC.check : ''}<span>${it.id === 'custom' ? esc(it.name) : BLOCK[it.id]}${st === 'passed' ? (dt < t ? '<br>missed' : '<br>passed') : hm ? '<br>home' : sled ? '<br>sled' : ''}</span></span>`;
    }).join('');
    if (!blocks) blocks = '<span class="free">Rest</span>';
    grid += `<button class="col ${i === d ? 'sel c-' + col : ''} ${dt === t ? 'is-today' : ''}" data-a="day" data-d="${i}" aria-pressed="${i === d}" aria-label="${DAYS_LONG[i]} ${nice(dt)}${dt === t ? ', today' : ''}">
      <span class="d">${DAYS[i]}</span><span class="n">${parse(dt).getDate()}</span>${blocks}</button>`;
  }
  const its = days[d];
  const col = its.length ? defOf(its[0]).color : 'rest';
  let card = its.map((it) => itemCard(it)).join('<hr>');
  const dt = dateOf(c, d), isToday = dt === t;
  if (!its.length) {
    card = `<h2>${off ? 'Week off' : over ? 'All 12 weeks done' : 'Rest day'}</h2><p class="meta">${DAYS_LONG[d]}${isToday ? ', today' : ''} · ${
      off ? 'The plan picks up next week and ends a week later.' : over ? 'Save a backup in More and bring the file back to plan the next 12 weeks.' : 'Recovery is part of the plan.'}</p>`;
  }
  let adds = '';
  if (!off && !over && c >= 0) {
    if (!its.some((it) => it.id === 'swim')) adds += `<button class="ghost" data-a="add" data-id="swim">Add a swim</button>`;
    if (!its.some((it) => it.id === 'cuff') && cuffAllowed(c, d)) adds += `<button class="ghost" data-a="add" data-id="cuff">Add home cuff session</button>`;
    if (!its.some((it) => it.id === 'full')) adds += `<button class="ghost" data-a="fform">Add full body session</button>`;
    adds += `<button class="ghost" data-a="cform">Add custom session</button>`;
    if (ui.form) adds = customForm(c);
    if (ui.fform) adds = fullForm(c);
  }
  const w = S.weeks[c] || {};
  const pattern = w.pattern || 'normal';
  const opt = (map, cur) => Object.keys(map).map((k) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${map[k]}</option>`).join('');
  const controls = over ? '' : `<section class="list" aria-label="This week">
      ${off ? '' : `<label class="c"><span>Week pattern<small>${pattern === 'skip' ? 'Mon, Wed, Fri. No swim.' : pattern === 'shift' ? 'Legs Wed, upper Fri, legs Sun' : 'Mon, Wed, and the weekend'}</small></span><select data-c="pattern">${opt(PATTERNS, pattern)}</select></label>
      ${pattern === 'normal' ? `<label class="c"><span>Weekend</span><select data-c="layout">${opt(LAYOUTS, w.layout || S.layout)}</select></label>` : ''}`}
      <label class="c"><span>Away this week<small>The plan extends by a week</small></span><input type="checkbox" class="sw" data-c="off" ${off ? 'checked' : ''}></label>
    </section>`;
  const range = nice(dateOf(c, 0)).split(' ')[0] + ' to ' + nice(dateOf(c, 6));
  return `<header class="top">
      <button class="nav-btn" data-a="week" data-n="-1" aria-label="Previous week" ${c <= 0 ? 'disabled' : ''}>${IC.left}</button>
      <div><h1>${title}</h1><p>${range}${!off && !over ? ' · ' + PLAN.phase(pw).name : ''}</p></div>
      <button class="nav-btn" data-a="week" data-n="1" aria-label="Next week">${IC.right}</button>
    </header>
    ${cw < 0 && c === 0 ? `<p class="banner">The plan starts on ${short(S.start)}.</p>` : ''}
    ${saveFailed ? '<p class="banner warn">Your phone refused to save. Free some storage, then save a backup in More.</p>' : ''}
    ${kneePrompt()}
    <div class="grid">${grid}</div>
    <div class="link c-${col}" style="--d:${ui.fromD === undefined ? d : ui.fromD}" data-d="${d}" aria-hidden="true"></div>
    <section class="card c-${col}">${card}${adds ? `<div class="adds">${adds}</div>` : ''}</section>
    ${controls}
    ${off || over ? '' : '<p class="fine">To move a session, hold it in the timetable and drag it to another day, or use Move on its card.</p>'}`;
}

const openPlanned = (c) => [].concat.apply([], items(c)).filter((it) => ['upper', 'leg1', 'leg2'].includes(it.id) && status(it) !== 'done');
function fullForm(c) { // which open sessions the full body session stands in for
  const open = openPlanned(c);
  return `<div class="form"><span class="lab">Full body session on ${DAYS_LONG[ui.sel.d]}. ${open.length ? 'It replaces the sessions you tick.' : 'Every planned session this week is done, so it is extra.'}</span>
      ${open.map((it) => `<label class="c"><span>${SESSIONS[it.id].title}<small>${DAYS_LONG[it.d]}</small></span><input type="checkbox" class="sw" data-c="frep" data-k="${it.key}" ${ui.fform.rep[it.key] ? 'checked' : ''}></label>`).join('')}
      <div class="row"><button class="ghost" data-a="fformCancel">Cancel</button><button class="ghost solid" data-a="fformSave">Add session</button></div>
    </div>`;
}
function customForm(c) {
  const f = ui.form, taken = S.weeks[c] && S.weeks[c].replaced ? S.weeks[c].replaced : {};
  const planned = [].concat.apply([], items(c)).filter((it) => ['upper', 'leg1', 'leg2'].includes(it.id) && !S.logs[it.key] && !taken[it.key]);
  return `<div class="form">
      <label>Name<input class="field" id="cname" type="text" maxlength="24" value="${esc(f.name)}" placeholder="For example, PT legs" autocomplete="off"></label>
      <div><span class="lab" id="ctype-l">Type</span><div class="seg wide" role="group" aria-labelledby="ctype-l">${Object.keys(TYPES).map((t) => `<button data-a="cformType" data-v="${t}" aria-pressed="${f.type === t}">${TYPES[t]}</button>`).join('')}</div></div>
      <label>Replaces<select class="field" id="crep"><option value="">Nothing, it is extra</option>${planned.map((it) => `<option value="${it.key}" ${f.rep === it.key ? 'selected' : ''}>${SESSIONS[it.id].title} (${DAYS_LONG[it.d]})</option>`).join('')}</select></label>
      <div class="row"><button class="ghost" data-a="cformCancel">Cancel</button><button class="ghost solid" data-a="cformSave">Add session</button></div>
    </div>`;
}

function moveUI(it, st) {
  if (st === 'done' || ui.tab !== 'week') return '';
  if (ui.moving !== it.key) return `<button class="text-btn" data-a="move" data-k="${it.key}">Move to another day</button>`;
  return `<div class="days7" role="group" aria-label="Move to">${DAYS.map((n, i) => `<button data-a="moveTo" data-d="${i}" ${i === it.d ? 'disabled' : ''}>${n}</button>`).join('')}</div><button class="text-btn" data-a="move" data-k="${it.key}">Cancel</button>`;
}
function warnText(it, st) {
  if (st === 'done' || st === 'passed') return '';
  const hit = clash(it);
  return hit ? `<p class="phase warn">Less than 48 hours from ${esc(defOf(hit).title)} on ${DAYS_LONG[hit.d]}. Fine now and then: go a little lighter if you feel it.</p>` : '';
}

function itemCard(it) {
  const def = defOf(it), st = status(it), dt = dateOf(it.c, it.d), isToday = dt === today();
  const when = DAYS_LONG[it.d] + (isToday ? ', today' : '');
  const log = S.logs[it.key];
  if (it.id === 'custom') {
    const n = log ? log.moves.length : 0, rep = it.replaces ? SESSIONS[it.replaces.split(':')[1]].title.toLowerCase() : '';
    return `<h2>${esc(it.name)}</h2>
      <p class="meta">${when} · ${def.sub}<br>${n ? n + (n > 1 ? ' moves' : ' move') + ' entered' : 'No moves entered yet'}${rep ? ' · replaces ' + rep : ''}</p>${warnText(it, st)}
      ${st === 'done' ? `<p class="done-line">${IC.check} Done</p><button class="text-btn" data-a="cEdit" data-k="${it.key}">Edit what you logged</button>`
        : `<button class="start" data-a="start" data-id="custom" data-c="${it.c}" data-k="${it.key}">${n ? 'Open session' : 'Add the moves'}</button>`}
      ${moveUI(it, st)}<button class="text-btn" data-a="cRemove" data-k="${it.key}">${ui.confirmRemove === it.key ? 'Tap again to remove' : 'Remove this session'}</button>`;
  }
  const remove = it.extra && st !== 'done' ? `<button class="text-btn" data-a="remove" data-xk="${it.xk}">Remove</button>` : '';
  if (def.simple) {
    return `<h2>${def.title}</h2><p class="meta">${when} · ${def.sub}</p>
      <ul class="notes">${PLAN.swimNotes.map((n) => `<li>${n}</li>`).join('')}</ul>
      ${st === 'done' ? `<p class="done-line">${IC.check} Done</p><button class="text-btn" data-a="undo" data-k="${it.key}">Undo</button>`
        : `<button class="start" data-a="simple" data-k="${it.key}" data-id="${it.id}" data-c="${it.c}">Mark swim as done</button>`}${moveUI(it, st)}${remove}`;
  }
  const sled = log ? log.sled : sledFor(it.c, it.id);
  const home = homeFor(it, log), hlock = !!log && !log.done && anyDone(log);
  const b = build(it.id, log ? log.week : planWeek(it.c), sled, home);
  const lock = def.sledSwitch && !home && log && !log.done ? sledLock(log) : null; // a started session can still change until a sled set is logged
  const locked = st === 'done' || !!lock, lk = log ? `data-k="${it.key}"` : '';
  const seg = def.sledSwitch ? `<div class="seg" role="group" aria-label="Sled">
      <button data-a="sled" ${lk} data-id="${it.id}" data-v="1" aria-pressed="${sled}" ${locked ? 'disabled' : ''}>Sled</button>
      <button data-a="sled" ${lk} data-id="${it.id}" data-v="0" aria-pressed="${!sled}" ${locked ? 'disabled' : ''}>No sled</button></div>` : '';
  let action;
  if (st === 'done') {
    const mins = minsOf(log);
    action = `<p class="done-line">${IC.check} Done${mins ? ' in ' + mins + ' min' : ''}</p><button class="ghost full" data-a="viewLog" data-k="${it.key}">View session</button>`;
  } else if (st === 'passed') {
    action = `<p class="done-line">${dt < today() ? 'Missed' : 'Passed'}</p><button class="text-btn" data-a="pass" data-k="${it.key}">Undo</button>`;
  } else {
    const logged = !!log && anyDone(log), past = dt < today(), ed = !!log && !!log.editing;
    const side = ed ? '' : logged ? (past ? `<button class="text-btn" data-a="finishAs" data-k="${it.key}">Finish with what you logged</button>` : '')
      : `<button class="text-btn" data-a="pass" data-k="${it.key}">${past ? 'Mark as missed' : 'Pass this session'}</button>`;
    const canShift = it.id === 'upper' && st === 'missed' && it.c === curWeek() && ((S.weeks[it.c] || {}).pattern || 'normal') === 'normal' && ui.tab === 'week';
    action = `${canShift ? '<button class="ghost full" data-a="shift">Move the week: legs Wed, upper Fri, legs Sun</button>' : ''}<button class="start" data-a="start" data-id="${it.id}" data-c="${it.c}" data-k="${it.key}">${ed ? 'Continue editing' : st === 'started' ? 'Continue session' : 'Open session'}</button>
      ${side}`;
  }
  return `<h2>${def.title}</h2>
    <p class="meta">${when} · ${def.sub}<br>${b.main.length} moves · about ${minutes(b)} min${def.home || home ? ' · at home' : ''}</p>
    <p class="phase">${it.id === 'cuff' ? 'Cuff pressure this week: ' + PLAN.cuffPressure(planWeek(it.c)) + '% of the measured limit.' : b.ph.note}</p>
    ${warnText(it, st)}
    <div class="row">${def.atHome ? placeSeg(it.key, home, st === 'done' || hlock) : ''}${home ? '' : seg}${def.bands && !home ? '<span class="pill">Bring your bands</span>' : ''}</div>
    ${home ? `<p class="meta">You need ${b.kit}.</p>` : ''}
    ${hlock && def.atHome ? '<p class="meta">Gym or home is locked because you logged a set.</p>' : ''}
    ${lock ? `<p class="meta">The sled choice is locked because you logged the ${lock.toLowerCase()}.</p>` : ''}
    ${action}${moveUI(it, st)}${remove}`;
}

/* ---------- Session run ---------- */
function renderToday() {
  if (ui.viewLog && S.logs[ui.viewLog]) return renderPast(S.logs[ui.viewLog]);
  const log = S.active && S.logs[S.active];
  if (log && !log.done) return log.id === 'custom' ? renderCustom(log) : renderRun(log);
  if (log && log.done && ui.summary) return renderSummary(log);
  const c = curWeek(), t = today();
  const d = (parse(t).getDay() + 6) % 7;
  const its = c >= 0 ? items(c)[d] : [];
  const head = `<header class="top plain"><div><h1>Today</h1><p>${DAYS_LONG[d]} ${nice(t)}</p></div></header>`;
  if (!its.length) return head + `<section class="card gap c-rest"><h2>Nothing planned today</h2><p class="meta">Rest, or open the Week tab to move a session.</p><button class="ghost" data-a="tab" data-t="week">Open the week</button></section>`;
  return head + its.map((it) => `<section class="card c-${defOf(it).color} gap">${itemCard(it)}</section>`).join('');
}

function prepList(ids, done, which) {
  return `<ul class="checks">${ids.map((id, i) => {
    const p = PREP[id];
    return `<li><button class="tick" data-a="tick" data-w="${which}" data-i="${i}" aria-pressed="${!!done[i]}" aria-label="${p.name}">${done[i] ? IC.check : ''}</button>
      <div><strong>${p.name}</strong><span>${p.dose}</span></div>
      ${p.video ? `<a class="watch" href="${p.video}" target="_blank" rel="noopener" aria-label="Watch ${p.name}">${IC.play}</a>` : ''}</li>`;
  }).join('')}</ul>`;
}

function stepState(log, b, s) { // 'done', 'part', or '' for the warm-up (0), a move, or the cool-down
  const n = b.main.length;
  if (s === 0 || s === n + 1) {
    const ids = s ? b.cool : b.warm, a = s ? log.cool : log.warm, k = ids.filter((_, i) => a[i]).length;
    return k && k >= ids.length ? 'done' : k ? 'part' : '';
  }
  const sets = log.moves[s - 1].sets, k = sets ? sets.filter((x) => x.done).length : 0;
  return k && k >= sets.length ? 'done' : k ? 'part' : '';
}
const stepName = (log, b, s) => s === 0 ? (log.id === 'cuff' ? 'Set-up' : 'Warm-up') : s === b.main.length + 1 ? 'Cool-down' : EX[log.moves[s - 1].ex].name;
const unlogged = (log) => log.moves.map((mv, i) => i).filter((i) => !log.moves[i].sets || !log.moves[i].sets.some((s) => s.done));
function sledLock(log) { // name of a logged move that the other sled choice would drop, or null
  const old = bl(log).main, keep = build(log.id, log.week, !log.sled, log.home).main.map((s) => s.ex);
  const i = old.findIndex((s, k) => !keep.includes(s.ex) && log.moves[k].sets && log.moves[k].sets.some((x) => x.done));
  return i < 0 ? null : EX[log.moves[i].ex].name;
}
function switchSled(log, v) { // change the sled choice of a started session and keep every logged set
  const a = bl(log), b = build(log.id, log.week, v, log.home);
  const at = a.main[log.step - 1], end = log.step > a.main.length;
  const ticks = (from, to, done) => to.map((id) => !!done[from.indexOf(id)]);
  log.warm = ticks(a.warm, b.warm, log.warm); log.cool = ticks(a.cool, b.cool, log.cool);
  log.moves = b.main.map((slot) => {
    const k = a.main.findIndex((s) => s.ex === slot.ex), mv = k < 0 ? null : log.moves[k];
    if (!mv) return { ex: slot.ex, sets: null, effort: null };
    if (mv.sets && mv.sets.length && !slot.fixed) {
      while (mv.sets.length > slot.sets && !mv.sets[mv.sets.length - 1].done) mv.sets.pop();
      while (mv.sets.length < slot.sets) { const l = mv.sets[mv.sets.length - 1]; mv.sets.push({ w: l.w, r: l.r, done: false, ...(l.len ? { len: l.len } : {}) }); }
    }
    return mv;
  });
  const j = at ? b.main.findIndex((s) => s.ex === at.ex) : -1;
  log.step = end ? b.main.length + 1 : j >= 0 ? j + 1 : Math.min(log.step, b.main.length);
  log.sled = v; ui.plan = log.key; ui.rest = null; ui.over = false; ui.confirmFinish = false; ui.confirmSwap = false;
}

const clockText = (log) => !log.t0 ? 'Start' : log.runFrom ? Math.floor(elapsed(log) / 6e4) + ' min' : 'Paused';

function renderRun(log) {
  const b = bl(log), n = b.main.length, step = log.step, plan = ui.plan === log.key;
  const said = { done: ', done', part: ', started', '': '' };
  const segs = Array.from({ length: n + 2 }, (_, s) => {
    const st = stepState(log, b, s);
    return `<button class="${st}" data-a="goto" data-s="${s}" ${!plan && s === step ? 'aria-current="step"' : ''} aria-label="${stepName(log, b, s)}${said[st]}">${s === 0 ? (log.id === 'cuff' ? 'S' : 'W') : s === n + 1 ? 'C' : s}</button>`;
  }).join('');
  const isMove = !plan && step > 0 && step <= n;
  const bar = `<div class="run-head"><header class="run-top c-${b.def.color}"><button class="nav-btn" data-a="close" aria-label="Close session and keep progress">${IC.left}</button>
    <h1>${b.def.title}${log.editing ? ' · editing' : isMove ? ' · ' + step + ' of ' + n : ''}</h1>
    ${log.editing || (plan && !log.t0) ? '<span></span>' : `<button class="clock" data-a="clock" id="clock" aria-label="${!log.t0 ? 'Start the workout clock' : log.runFrom ? 'Pause the workout clock' : 'Resume the workout clock'}"><span id="clock-t">${clockText(log)}</span>${log.t0 && log.runFrom ? IC.pause : IC.play}</button>`}
    <nav class="steps" aria-label="Session steps"><button class="ov" data-a="plan" aria-pressed="${plan}" aria-label="Session plan">${IC.list}</button>${segs}</nav></header>
    ${isMove ? '<div class="rest" id="rest" role="timer"><span id="rest-l"></span><button class="text-btn" data-a="skiprest" id="rest-s" hidden>Skip</button></div>' : ''}</div>`;
  const foot = (back, next) => `<footer class="run-foot">${back ? `<button class="ghost" data-a="step" data-n="-1">Back</button>` : '<span></span>'}
    <button class="start c-${b.def.color}" data-a="step" data-n="1">${next}</button></footer>`;
  if (plan) {
    const row = (s, num, title, sub) => {
      const st = stepState(log, b, s);
      return `<li><button class="${st}" data-a="goto" data-s="${s}"><span class="num">${st === 'done' ? IC.check : num}</span><span class="tx"><strong>${title}</strong><span>${sub}${st === 'done' ? ' · done' : ''}</span></span>${IC.right}</button></li>`;
    };
    const moves = b.main.map((slot, i) => {
      const mv = log.moves[i], e = EX[mv.ex], weighted = (e.kind === 'load' || e.kind === 'sled') && !slot.fixed;
      const w = !weighted ? null : mv.sets ? (mv.sets.find((x) => !x.done) || mv.sets[mv.sets.length - 1]).w : target(mv.ex, slot, !!b.def.leg, log.key).w;
      const k = mv.sets ? mv.sets.filter((x) => x.done).length : 0;
      return row(i + 1, i + 1, e.name, (w !== null ? kg(w) + ' · ' : '') + doseText(slot, mv.ex, mv, log.key) + (k && k < mv.sets.length ? ' · ' + k + ' of ' + mv.sets.length + ' sets done' : ''));
    }).join('');
    const ed = !!log.editing, lock = b.def.sledSwitch && !b.home && !ed ? sledLock(log) : null, hlock = !ed && anyDone(log);
    const seg = b.def.sledSwitch && !b.home ? `<div class="seg" role="group" aria-label="Sled">
        <button data-a="sled" data-k="${log.key}" data-v="1" aria-pressed="${log.sled}" ${lock ? 'disabled' : ''}>Sled</button>
        <button data-a="sled" data-k="${log.key}" data-v="0" aria-pressed="${!log.sled}" ${lock ? 'disabled' : ''}>No sled</button></div>` : '';
    const first = log.id === 'cuff' ? 'Set-up' : 'Warm-up';
    return bar + `<main class="run"><h2>Session plan</h2>
        <p class="meta">${n} moves · about ${minutes(b)} min. Tap a line to look at it. ${log.editing ? 'Correct what you logged, then save.' : log.t0 ? '' : 'The clock starts when you tap Start workout.'}</p>
        ${ed ? '' : `<div class="row">${b.def.atHome ? placeSeg(log.key, b.home, hlock) : ''}${seg}${b.def.bands && !b.home ? '<span class="pill">Bring your bands</span>' : ''}</div>`}
        ${b.home ? `<p class="meta">You need ${b.kit}.</p>` : ''}
        ${hlock && b.def.atHome ? '<p class="meta">Gym or home is locked because you logged a set.</p>' : ''}
        ${lock ? `<p class="meta">The sled choice is locked because you logged the ${lock.toLowerCase()}.</p>` : ''}
        <ol class="plan">${b.warm.length ? row(0, first[0], first, b.warm.length + ' items') : ''}${moves}${b.cool.length ? row(n + 1, 'C', 'Cool-down', b.cool.length + ' items') : ''}</ol>
      </main><footer class="run-foot"><span></span>${log.editing ? `<button class="start c-${b.def.color}" data-a="saveEdit">Save changes</button>`
        : log.t0 ? `<button class="start c-${b.def.color}" data-a="goto" data-s="${step}">Continue session</button>`
        : `<button class="start c-${b.def.color}" data-a="begin">Start workout</button>`}</footer>`;
  }
  if (step === 0) {
    const extra = log.id === 'cuff'
      ? `<ul class="notes">${PLAN.cuffNotes.map((x) => `<li>${x}</li>`).join('')}</ul><h3>Stop straight away if you get</h3><ul class="notes">${PLAN.cuffStop.map((x) => `<li>${x}</li>`).join('')}</ul>`
      : `<p class="meta">${b.ph.note}</p>`;
    return bar + `<main class="run"><h2>${log.id === 'cuff' ? 'Set up' : 'Warm-up'}</h2>${extra}${prepList(b.warm, log.warm, 'warm')}</main>` + foot(false, 'Start main work');
  }
  if (step === n + 1) {
    const miss = ui.confirmFinish ? unlogged(log) : [];
    const warn = miss.length ? `<div class="phase warn" role="alert"><strong>No sets logged for ${miss.length === 1 ? 'one move' : miss.length + ' moves'}.</strong> Open a move to log it, or finish anyway.
      <div class="row">${miss.map((i) => `<button class="ghost" data-a="goto" data-s="${i + 1}">${i + 1} · ${EX[log.moves[i].ex].name}</button>`).join('')}</div></div>` : '';
    return bar + `<main class="run"><h2>Cool-down</h2>${warn}<p class="meta">About five minutes. Ease into each stretch.</p>${prepList(b.cool, log.cool, 'cool')}</main>` + foot(true, log.editing ? 'Save changes' : miss.length ? 'Finish anyway' : 'Finish session');
  }
  const i = step - 1, slot = b.main[i], mv = log.moves[i], e = EX[mv.ex];
  initSets(log, i, b);
  const h = lastLog(mv.ex, log.key);
  const weighted = e.kind === 'load' || e.kind === 'sled', unit = e.kind === 'time' ? 's' : 'reps';
  const lastTxt = h ? 'Last time: ' + (weighted ? kg(Math.max.apply(null, h.sets.map((s) => s.w || 0))) + (e.kind === 'sled' ? ' · ' + h.sets.length + ' × ' + lenOf(h.sets[0]) + ' m' : ' × ' + h.sets.map((s) => s.r).join(', ')) : h.sets.map((s) => s.r).join(', ') + ' ' + unit) : '';
  let cue = e.cue;
  if (slot.halfRange && (mv.ex === 'legext' || mv.ex === 'hkneeext')) cue += log.week < 7 ? ' Top half only for now: from a 90° bend to 45°. Set the range limiter if the machine has one.' : ' Full range is fine from this week if your knee scores are steady.';
  const shape = weighted ? '' : 'no-w';
  const head = `<div class="set head ${shape}" aria-hidden="true">${weighted ? '<span>Weight, kg</span>' : ''}<span>${e.kind === 'sled' ? 'Distance' : e.kind === 'time' ? 'Seconds' : 'Reps'}</span><span></span></div>`;
  const rows = head + mv.sets.map((s, k) => `<div class="set ${shape} ${s.done ? 'is-done' : ''}">
      ${weighted ? `<div class="stp"><button data-a="adj" data-k="${k}" data-f="w" data-n="-1" aria-label="Less weight">−</button><input class="wt" type="number" inputmode="decimal" min="0" step="any" value="${Math.round((s.w || 0) * 100) / 100}" data-c="w" data-k="${k}" aria-label="Set ${k + 1} weight in kilograms"><button data-a="adj" data-k="${k}" data-f="w" data-n="1" aria-label="More weight">+</button></div>` : ''}
      ${e.kind === 'sled' ? `<span class="fixed">${lenOf(s)} m</span>` : `<div class="stp"><button data-a="adj" data-k="${k}" data-f="r" data-n="-1" aria-label="Fewer">−</button><output>${s.r}</output><button data-a="adj" data-k="${k}" data-f="r" data-n="1" aria-label="More">+</button></div>`}
      <button class="done-btn" data-a="set" data-k="${k}" aria-pressed="${s.done}" aria-label="Set ${k + 1} done">${s.done ? IC.check : 'Done'}</button>
    </div>`).join('');
  const eff = ['easy', 'right', 'hard'].map((v) => `<button data-a="effort" data-v="${v}" aria-pressed="${mv.effort === v}">${v === 'right' ? 'About right' : v[0].toUpperCase() + v.slice(1)}</button>`).join('');
  const alts = b.home ? null : ALTS[slot.ex]; // the swaps are gym machines
  const swapped = mv.ex !== slot.ex;
  return bar + `<main class="run">
      <h2 class="move">${e.name}</h2>
      <p class="dose">${weighted && !slot.fixed ? '<b>' + kg((mv.sets.find((s) => !s.done) || mv.sets[mv.sets.length - 1]).w) + '</b> · ' : ''}${doseText(slot, mv.ex, mv, log.key)}</p>
      <p class="cue">${cue}${swapped ? ' Swapped from ' + EX[slot.ex].name.toLowerCase() + '.' : ''}</p>
      <div class="row">
        <a class="ghost" href="${e.video}" target="_blank" rel="noopener">${IC.play} Watch how</a>
        ${alts ? `<button class="ghost" data-a="swap">${IC.swap} ${ui.confirmSwap ? 'Tap again to swap' : 'Swap move'}</button>` : ''}
      </div>
      <div class="target c-${b.def.color}">${lastTxt ? `<span>${lastTxt}</span>` : ''}<strong>${mv.note}</strong></div>
      ${e.kind === 'sled' ? `<div class="track"><span id="trk-l">Track length, m</span><div class="stp" role="group" aria-labelledby="trk-l"><button data-a="len" data-n="-5" aria-label="Shorter track">−</button><input class="wt" type="number" inputmode="numeric" min="1" step="1" value="${lenOf(mv.sets[0])}" data-c="len" aria-label="Track length in metres"><button data-a="len" data-n="5" aria-label="Longer track">+</button></div></div>` : ''}
      <div class="sets">${rows}</div>
      ${e.kind === 'sled' ? `<div class="row"><button class="ghost" data-a="addLen">Add a length</button><button class="ghost" data-a="delLen" ${mv.sets.length > 1 && !mv.sets[mv.sets.length - 1].done ? '' : 'disabled'}>Remove a length</button></div>` : ''}
      <div class="effort"><span id="eff-l">How did it feel?</span><div class="seg wide" role="group" aria-labelledby="eff-l">${eff}</div></div>
    </main>` + foot(true, i === n - 1 ? 'Cool-down' : 'Next move');
}

function renderCustom(log) {
  const d = defOf(log);
  const bar = `<div class="run-head"><header class="run-top c-${d.color}"><button class="nav-btn" data-a="close" aria-label="Close and keep what you entered">${IC.left}</button>
    <div><h1>${esc(log.name)} · ${d.sub}</h1></div></header></div>`;
  const moves = log.moves.map((mv, i) => {
    const e = exOf(mv.ex), weighted = e.kind === 'load' || e.kind === 'sled', shape = weighted ? '' : 'no-w', unit = e.kind === 'time' ? 'seconds' : 'reps';
    const rows = mv.sets.map((s, k) => `<div class="cset ${shape}">
        ${weighted ? `<input class="field" type="number" inputmode="decimal" min="0" step="0.5" value="${s.w || 0}" data-c="cw" data-i="${i}" data-k="${k}" aria-label="Set ${k + 1} weight in kilograms">` : ''}
        <input class="field" type="number" inputmode="numeric" min="0" step="1" value="${s.r}" data-c="cr" data-i="${i}" data-k="${k}" aria-label="Set ${k + 1} ${unit}">
        <button class="done-btn" data-a="cSet" data-i="${i}" data-k="${k}" aria-pressed="${s.done}" aria-label="Set ${k + 1} done">${s.done ? IC.check : 'Done'}</button>
        <button class="x" data-a="cDelSet" data-i="${i}" data-k="${k}" aria-label="Remove set ${k + 1}">${IC.x}</button>
      </div>`).join('');
    return `<section class="mv"><div class="mv-head"><h3>${esc(e.name)}</h3><button class="text-btn" data-a="cDelMove" data-i="${i}">Remove</button></div>
      <div class="cset head ${shape}" aria-hidden="true">${weighted ? '<span>Weight, kg</span>' : ''}<span>${e.kind === 'time' ? 'Seconds' : 'Reps'}</span><span></span><span></span></div>
      ${rows}<button class="text-btn" data-a="cAddSet" data-i="${i}">Add a set</button></section>`;
  }).join('');
  const byName = (a, b) => a[1].name.localeCompare(b[1].name);
  const opts = Object.entries(EX).filter((e) => !e[0].startsWith('cuff')).sort(byName).concat(Object.entries(S.customEx).sort(byName))
    .map((e) => `<option value="${e[0]}">${esc(e[1].name)}</option>`).join('');
  return bar + `<main class="run"><h2>${esc(log.name)}</h2>
      <p class="meta">Enter the moves before you go, or fill them in afterward. Tick the sets you did. If you tick none, Finish counts every set as done.</p>
      ${moves}
      <section class="mv"><h3>Add a move</h3><div class="form">
        <label>From the plan<select class="field" id="cpick"><option value="">Choose a move</option>${opts}</select></label>
        <label>Or a new move<input class="field" id="cnew" type="text" maxlength="40" placeholder="For example, sissy squat" autocomplete="off"></label>
        <button class="ghost full" data-a="cAddMove">Add move</button></div></section>
    </main>
    <footer class="run-foot"><button class="ghost" data-a="cTickAll">Tick all</button><button class="start c-${d.color}" data-a="cFinish">Finish session</button></footer>`;
}

function renderPast(log) { // read-only view of a finished session
  const b = bl(log), mins = minsOf(log);
  const sets = log.moves.reduce((t, mv) => t + (mv.sets ? mv.sets.filter((x) => x.done).length : 0), 0);
  const knee = S.knee[log.key];
  const feel = { easy: 'easy', right: 'about right', hard: 'hard' };
  const moves = log.moves.map((mv) => {
    const e = exOf(mv.ex), done = mv.sets ? mv.sets.filter((x) => x.done) : [];
    let txt = 'Not logged';
    if (done.length) {
      if (e.kind === 'sled') txt = kg(Math.max.apply(null, done.map((x) => x.w || 0))) + ' · ' + done.length + ' × ' + lenOf(done[0]) + ' m';
      else if (e.kind === 'load') { // group sets that share a weight: "8 kg × 12, 12 · 10 kg × 10"
        const groups = [];
        done.forEach((x) => { const g = groups[groups.length - 1]; if (g && g.w === x.w) g.r.push(x.r); else groups.push({ w: x.w, r: [x.r] }); });
        txt = groups.map((g) => kg(g.w || 0) + ' × ' + g.r.join(', ')).join(' · ');
      } else txt = done.map((x) => x.r).join(', ') + (e.kind === 'time' ? ' s' : ' reps');
      if (e.side) txt += ' each side';
      if (mv.effort) txt += ' · ' + feel[mv.effort];
    }
    return `<li class="${done.length ? '' : 'none'}"><strong>${esc(e.name)}</strong><span>${txt}</span></li>`;
  }).join('');
  return `<div class="run-head"><header class="run-top c-${b.def.color}"><button class="nav-btn" data-a="closeView" aria-label="Back to the week">${IC.left}</button><h1>${b.def.title}</h1><span></span></header></div>
    <main class="run"><h2>${DAYS_LONG[(parse(log.date).getDay() + 6) % 7]} ${nice(log.date)}</h2>
      <p class="meta">${mins ? mins + ' min · ' : ''}${sets} sets · ${b.home ? 'at home' : 'gym'}${!b.home && b.def.sledSwitch ? (log.sled ? ' · sled' : ' · no sled') : ''}${b.def.leg && typeof knee === 'number' ? '<br>Knee score the next morning: ' + knee : ''}</p>
      <ul class="past">${moves}</ul>
    </main><footer class="run-foot"><span></span><button class="start c-${b.def.color}" data-a="edit" data-k="${log.key}">Edit session</button></footer>`;
}

function renderSummary(log) {
  const b = log.id === 'custom' ? { def: defOf(log), main: log.moves } : bl(log);
  const sets = log.moves.reduce((t, mv) => t + (mv.sets ? mv.sets.filter((s) => s.done).length : 0), 0);
  const mins = minsOf(log);
  return `<header class="top plain"><div><h1>Session done</h1><p>${esc(b.def.title)} · ${short(log.date)}</p></div></header>
    <section class="card gap c-${b.def.color}"><h2>${log.id === 'custom' || !mins ? sets + ' sets' : mins + ' min'}</h2><p class="meta">${sets} sets logged across ${b.main.length} moves.</p>
    ${b.def.leg ? '<p class="phase">Tomorrow morning the app asks for your knee score. It uses the answer to set the next leg weights.</p>' : ''}
    <button class="start" data-a="closeSummary">Back to the week</button></section>`;
}

/* ---------- Progress ---------- */
function chart(points, yMax, x0, x1, base) {
  const W = 320, H = 110, px = (d) => 8 + (W - 16) * Math.min(1, Math.max(0, dayDiff(x0, d) / Math.max(1, dayDiff(x0, x1)))), py = (v) => H - 14 - (H - 28) * (v / yMax);
  const path = points.map((p, i) => (i ? 'L' : 'M') + px(p.d).toFixed(1) + ' ' + py(p.v).toFixed(1)).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${points.length} sessions, from ${points[0].v} to ${points[points.length - 1].v}">
    <line x1="8" x2="${W - 8}" y1="${H - 14}" y2="${H - 14}" class="axis"/><line x1="8" x2="${W - 8}" y1="14" y2="14" class="axis faint"/>
    ${base !== undefined ? `<line x1="8" x2="${W - 8}" y1="${py(base)}" y2="${py(base)}" class="axis base"/>` : ''}
    <path d="${path}" class="line"/>${points.map((p) => `<circle cx="${px(p.d).toFixed(1)}" cy="${py(p.v).toFixed(1)}" r="4" class="dot"/>`).join('')}
    <text x="8" y="10" class="tick-t">${yMax}</text></svg>`;
}
function renderProgress() {
  const x0 = S.start, x1 = addDays(S.start, (PLAN.weeks + Object.keys(S.weeks).filter((c) => isOff(+c)).length) * 7);
  const logs = Object.values(S.logs).filter((l) => l.done).sort((a, b) => a.startedAt - b.startedAt);
  const by = {};
  logs.forEach((l) => (l.moves || []).forEach((mv) => {
    const sets = (mv.sets || []).filter((s) => s.done);
    if (!sets.length) return;
    const e = exOf(mv.ex), weighted = e.kind === 'load' || e.kind === 'sled';
    const v = Math.max.apply(null, sets.map((s) => (weighted ? s.w : s.r)));
    (by[mv.ex] = by[mv.ex] || []).push({ d: l.date, v, unit: weighted ? 'kg' : e.kind === 'time' ? 's' : 'reps' });
  }));
  const gym = logs.filter((l) => !defOf(l).simple).length, swims = logs.filter((l) => l.id === 'swim').length;
  const kp = logs.filter((l) => typeof S.knee[l.key] === 'number').map((l) => ({ d: l.date, v: S.knee[l.key] }));
  let out = `<header class="top plain"><div><h1>Progress</h1><p>${gym} gym sessions · ${swims} swims</p></div></header>`;
  if (!gym) return out + `<section class="card gap c-rest"><h2>No sessions yet</h2><p class="meta">Each move gets a chart here after you log it once. The scale of each chart stays fixed, so week 1 and week 12 compare fairly.</p></section>`;
  if (kp.length) out += `<section class="pc"><h2>Knee score, morning after</h2><p>Latest ${kp[kp.length - 1].v} · your normal is ${S.baseline}</p>${chart(kp, 10, x0, x1, S.baseline)}</section>`;
  Object.keys(EX).concat(Object.keys(S.customEx)).filter((id) => by[id]).forEach((id) => {
    const p = by[id], first = p[0].v, last = p[p.length - 1].v, u = p[0].unit;
    const top = Math.max.apply(null, p.map((q) => q.v));
    const yMax = u === 'kg' ? Math.max(10, Math.ceil(top * 1.5 / 10) * 10) : Math.max(10, Math.ceil(top * 1.3 / 5) * 5);
    out += `<section class="pc"><h2>${esc(exOf(id).name)}</h2><p>${first === last ? first + ' ' + u : first + ' → ' + last + ' ' + u} · ${p.length} session${p.length > 1 ? 's' : ''}</p>${chart(p, yMax, x0, x1)}</section>`;
  });
  return out;
}

/* ---------- More ---------- */
function renderMore() {
  const li = (a) => a.map((x) => `<li>${x}</li>`).join('');
  return `<header class="top plain"><div><h1>More</h1><p>Backup, settings, and the rules</p></div></header>
    <section class="list">
      <div class="c"><span>Save backup<small>One file with every log. Keep it safe.</small></span><button class="ghost" data-a="backup">Save</button></div>
      <div class="c"><span>Restore from backup<small>Replaces what is on this phone</small></span><label class="ghost">Choose file<input type="file" accept="application/json,.json" data-c="restore" class="vh"></label></div>
      <label class="c"><span>Plan start<small>Monday of week 1</small></span><input type="date" data-c="start" value="${S.start}"></label>
      <div class="c"><span>Normal knee<small>A usual morning, 0 to 10</small></span>
        <div class="stp"><button data-a="base" data-n="-1" aria-label="Lower">−</button><output>${S.baseline}</output><button data-a="base" data-n="1" aria-label="Higher">+</button></div></div>
    </section>
    <section class="pc"><h2>Stop and see a clinician if you notice</h2><ul class="notes">${li(PLAN.redFlags)}</ul></section>
    <section class="pc"><h2>How the plan progresses</h2><ul class="notes">${li(PLAN.rules)}</ul></section>
    <section class="pc"><h2>Swimming</h2><ul class="notes">${li(PLAN.swimNotes)}</ul></section>
    <section class="pc"><h2>Home cuff session, from week ${PLAN.cuffFromWeek}</h2><ul class="notes">${li(PLAN.cuffNotes)}</ul><h3>Stop straight away if you get</h3><ul class="notes">${li(PLAN.cuffStop)}</ul></section>
    <section class="list"><div class="c"><span>Erase everything<small>Deletes all logs on this phone</small></span><button class="ghost danger" data-a="reset">${ui.confirmReset ? 'Tap again to erase' : 'Erase'}</button></div></section>
    <p class="fine">This app is a training log, not medical advice. Videos open on YouTube and need a connection.</p>`;
}

/* ---------- Render ---------- */
const app = document.getElementById('app');
function render(keepScroll) {
  const y = window.scrollY;
  const running = ui.tab === 'today' && ((ui.viewLog && S.logs[ui.viewLog]) || (S.active && S.logs[S.active] && !S.logs[S.active].done));
  app.innerHTML = (ui.tab === 'week' ? renderWeek() : ui.tab === 'today' ? renderToday() : ui.tab === 'progress' ? renderProgress() : renderMore());
  document.body.classList.toggle('running', !!running);
  document.querySelectorAll('nav.tabs button').forEach((b) => b.setAttribute('aria-current', b.dataset.t === ui.tab ? 'page' : 'false'));
  window.scrollTo(0, keepScroll ? y : 0);
  const link = app.querySelector('.link');
  if (link && ui.fromD !== undefined) requestAnimationFrame(() => requestAnimationFrame(() => link.style.setProperty('--d', link.dataset.d)));
  ui.fromD = undefined;
  paintRest();
}

/* ---------- Rest timer ---------- */
function paintRest() {
  if (ui.rest && ui.rest <= Date.now()) { // runs on every screen, so the buzz comes on time after a jump
    ui.rest = null; ui.over = true;
    try { if (navigator.vibrate) navigator.vibrate([250, 120, 250]); } catch (e) { /* no vibration */ }
  }
  const ct = document.getElementById('clock-t'), al = S.active && S.logs[S.active];
  if (ct && al) ct.textContent = clockText(al);
  const el = document.getElementById('rest');
  if (!el) return;
  const label = document.getElementById('rest-l'), skip = document.getElementById('rest-s');
  if (ui.rest) { el.className = 'rest on'; label.innerHTML = 'Rest <b>' + mmss(Math.ceil((ui.rest - Date.now()) / 1000)) + '</b>'; skip.hidden = false; return; }
  el.className = ui.over ? 'rest over' : 'rest';
  label.textContent = ui.over ? 'Rest over. Start your next set.' : 'The rest timer starts when you tap Done.';
  skip.hidden = true;
}
setInterval(paintRest, 250);

/* ---------- Actions ---------- */
function setLen(mv, len) { mv.sets.forEach((x) => { x.len = len; }); S.sledLen = len; } // one track length for the whole move, remembered
function activeCtx() {
  const log = S.logs[S.active];
  const b = bl(log);
  return { log, b, i: log.step - 1, mv: log.moves[log.step - 1], slot: b.main[log.step - 1] };
}
const ACT = {
  tab(el) { ui.tab = el.dataset.t; ui.summary = false; ui.confirmReset = false; ui.viewLog = null; },
  week(el) { ui.view = Math.max(0, ui.view + +el.dataset.n); ui.sel = null; ui.form = null; ui.fform = null; ui.moving = null; },
  day(el) { ui.fromD = ui.sel ? ui.sel.d : undefined; ui.sel = { c: ui.view, d: +el.dataset.d }; ui.form = null; ui.fform = null; ui.moving = null; ui.confirmRemove = null; return true; },
  move(el) { ui.moving = ui.moving === el.dataset.k ? null : el.dataset.k; return true; },
  moveTo(el) { moveItem(ui.moving, +el.dataset.d); ui.fromD = ui.sel.d; ui.sel = { c: ui.view, d: +el.dataset.d }; ui.moving = null; return true; },
  cform() { ui.form = { name: '', type: 'legs', rep: '' }; ui.fform = null; return true; },
  fform() { const rep = {}; openPlanned(ui.view).forEach((it) => { rep[it.key] = true; }); ui.fform = { rep }; ui.form = null; return true; },
  fformCancel() { ui.fform = null; return true; },
  fformSave() {
    const w = wk(ui.view), xk = ui.sel.d + ':full';
    w.extra = w.extra || {}; w.extra[xk] = 1; w.replaced = w.replaced || {};
    Object.keys(ui.fform.rep).forEach((k) => { if (ui.fform.rep[k]) w.replaced[k] = 'x' + xk; }); // the replaced sessions come back if this one is removed
    ui.fform = null;
    return true;
  },
  len(el) { const { mv } = activeCtx(); setLen(mv, Math.max(5, lenOf(mv.sets[0]) + +el.dataset.n)); return true; },
  addLen() { const { mv } = activeCtx(), l = mv.sets[mv.sets.length - 1]; mv.sets.push({ w: l.w, r: 1, len: lenOf(l), done: false }); return true; },
  delLen() { const { mv } = activeCtx(); if (mv.sets.length > 1 && !mv.sets[mv.sets.length - 1].done) mv.sets.pop(); return true; },
  cformType(el) { readForm(); ui.form.type = el.dataset.v; return true; },
  cformCancel() { ui.form = null; return true; },
  cformSave() {
    readForm();
    const f = ui.form, c = ui.view, w = wk(c), cid = Date.now().toString(36), key = c + ':c:' + cid, name = f.name || 'Custom session';
    w.custom = w.custom || {}; w.custom[cid] = { d: ui.sel.d, name, type: f.type, replaces: f.rep || null };
    if (f.rep) { w.replaced = w.replaced || {}; w.replaced[f.rep] = cid; }
    S.logs[key] = { id: 'custom', name, type: f.type, c, key, cid, week: Math.max(1, planWeek(c)), date: dateOf(c, ui.sel.d), startedAt: Date.now(), moves: [], done: false };
    ui.form = null;
    return true;
  },
  cRemove(el) {
    const k = el.dataset.k;
    if (ui.confirmRemove !== k) { ui.confirmRemove = k; return true; }
    const log = S.logs[k], w = wk(log.c);
    Object.keys(w.replaced || {}).forEach((r) => { if (w.replaced[r] === log.cid) delete w.replaced[r]; });
    delete w.custom[log.cid]; if (w.moved) delete w.moved[k];
    delete S.logs[k]; delete S.knee[k]; if (S.active === k) S.active = null;
    ui.confirmRemove = null;
    return true;
  },
  cEdit(el) { const log = S.logs[el.dataset.k]; log.done = false; S.active = log.key; ui.tab = 'today'; ui.summary = false; },
  cAddMove() {
    const log = S.logs[S.active], name = (document.getElementById('cnew').value || '').trim().slice(0, 40);
    let id = document.getElementById('cpick').value;
    if (name) {
      const low = name.toLowerCase();
      id = Object.keys(EX).find((k) => EX[k].name.toLowerCase() === low) || Object.keys(S.customEx).find((k) => S.customEx[k].name.toLowerCase() === low);
      if (!id) { id = 'u' + Date.now().toString(36); S.customEx[id] = { name, kind: 'load', step: 2.5, start: 0 }; }
    }
    if (!id) return true;
    const e = exOf(id), h = lastLog(id, log.key), weighted = e.kind === 'load' || e.kind === 'sled';
    const w = !weighted ? null : h ? Math.max.apply(null, h.sets.map((s) => s.w || 0)) : e.start || 0;
    const r = h ? Math.min.apply(null, h.sets.map((s) => s.r)) : e.kind === 'time' ? 30 : e.kind === 'sled' ? 1 : 10;
    log.moves.push({ ex: id, effort: null, sets: [0, 1, 2].map(() => ({ w, r, done: false })) });
    return true;
  },
  cDelMove(el) { S.logs[S.active].moves.splice(+el.dataset.i, 1); return true; },
  cAddSet(el) { const sets = S.logs[S.active].moves[+el.dataset.i].sets, last = sets[sets.length - 1] || { w: 0, r: 10 }; sets.push({ w: last.w, r: last.r, done: false }); return true; },
  cDelSet(el) { S.logs[S.active].moves[+el.dataset.i].sets.splice(+el.dataset.k, 1); return true; },
  cSet(el) { const s = S.logs[S.active].moves[+el.dataset.i].sets[+el.dataset.k]; s.done = !s.done; return true; },
  cTickAll() { S.logs[S.active].moves.forEach((mv) => mv.sets.forEach((s) => { s.done = true; })); return true; },
  cFinish() {
    const log = S.logs[S.active], all = [].concat.apply([], log.moves.map((mv) => mv.sets));
    if (!all.some((s) => s.done)) all.forEach((s) => { s.done = true; }); // filled in afterward without ticking
    const it = [].concat.apply([], items(log.c)).find((x) => x.key === log.key), slot = it ? dateOf(log.c, it.d) : today();
    log.date = slot < today() ? slot : today();
    log.done = true; log.finishedAt = Date.now(); ui.summary = true;
  },
  shift() { wk(ui.view).pattern = 'shift'; ui.sel = null; return true; },
  add(el) { const w = wk(ui.view); w.extra = w.extra || {}; w.extra[ui.sel.d + ':' + el.dataset.id] = 1; return true; },
  remove(el) {
    const w = wk(ui.view), xk = el.dataset.xk;
    delete w.extra[xk];
    Object.keys(w.replaced || {}).forEach((r) => { if (w.replaced[r] === 'x' + xk) delete w.replaced[r]; });
    return true;
  },
  pass(el) { const w = wk(+el.dataset.k.split(':')[0]); w.pass = w.pass || {}; if (w.pass[el.dataset.k]) delete w.pass[el.dataset.k]; else w.pass[el.dataset.k] = 1; return true; },
  sled(el) {
    const log = S.logs[el.dataset.k], v = el.dataset.v === '1';
    if (log) { if (!log.done && log.sled !== v && !sledLock(log)) switchSled(log, v); return true; } // this session only
    return ACT.sledPref(el);
  },
  home(el) { // this one session only
    const k = el.dataset.k, log = S.logs[k], v = el.dataset.v === '1';
    if (log) { if (!log.done && !!log.home !== v && !anyDone(log)) switchHome(log, v); return true; }
    const w = wk(+k.split(':')[0]); w.home = w.home || {};
    if (v) w.home[k] = 1; else delete w.home[k];
    return true;
  },
  sledPref(el) { const c =ui.tab === 'week' ? ui.view : curWeek(), w = wk(c), v = el.dataset.v === '1'; w.sled = w.sled || {}; w.sled[el.dataset.id] = v; if (w.pattern !== 'skip') S.sledPref[el.dataset.id] = v; return true; },
  simple(el) { S.logs[el.dataset.k] = { id: el.dataset.id, c: +el.dataset.c, key: el.dataset.k, date: today(), startedAt: Date.now(), finishedAt: Date.now(), done: true }; return true; },
  undo(el) { delete S.logs[el.dataset.k]; return true; },
  knee(el) { S.knee[el.dataset.k] = el.dataset.n === 'skip' ? null : +el.dataset.n; return true; },
  start(el) {
    const k = el.dataset.k, c = +el.dataset.c, id = el.dataset.id;
    if (!S.logs[k]) {
      const week = Math.max(1, planWeek(c)), sled = sledFor(c, id), home = homeFor({ id, c, key: k }), b = build(id, week, sled, home);
      S.logs[k] = { id, c, key: k, week, sled, home, date: today(), startedAt: Date.now(), step: 0, warm: [], cool: [], moves: b.main.map((s) => ({ ex: s.ex, sets: null, effort: null })), done: false };
      ui.plan = k; // a new session opens on its plan
    }
    else if (!isStarted(S.logs[k])) ui.plan = k;
    S.active = k; ui.tab = 'today'; ui.summary = false; ui.viewLog = null;
  },
  begin() { const log = S.logs[S.active]; startClock(log); ui.plan = null; }, // Start workout: the clock runs from here
  clock() { // start, pause, or resume
    const log = S.logs[S.active];
    if (log.t0 && log.runFrom) { log.acc = elapsed(log); log.runFrom = null; } else startClock(log);
    return true;
  },
  viewLog(el) { ui.viewLog = el.dataset.k; ui.tab = 'today'; },
  closeView() { ui.viewLog = null; ui.tab = 'week'; },
  edit(el) { const log = S.logs[el.dataset.k]; log.done = false; log.editing = true; S.active = log.key; ui.viewLog = null; ui.tab = 'today'; ui.plan = log.key; ui.summary = false; },
  saveEdit() { const log = S.logs[S.active]; finishLog(log); ui.plan = null; ui.rest = null; S.active = null; ui.viewLog = log.key; },
  finishAs(el) { const log = S.logs[el.dataset.k]; finishLog(log); if (S.active === log.key) S.active = null; return true; },
  close() { // an opened session that was never started goes back to being not started
    const log = S.logs[S.active];
    if (log && !log.done && !isStarted(log)) S.active = null;
    ui.tab = 'week'; ui.rest = null;
  },
  closeSummary() { ui.summary = false; S.active = null; ui.tab = 'week'; },
  tick(el) { const log = S.logs[S.active]; const a = log[el.dataset.w]; a[+el.dataset.i] = !a[+el.dataset.i]; return true; },
  step(el) {
    const log = S.logs[S.active], b = bl(log), n = +el.dataset.n;
    ui.rest = null; ui.over = false; ui.confirmSwap = false;
    if (n > 0 && log.step === b.main.length + 1) {
      if (!log.editing && unlogged(log).length && !ui.confirmFinish) { ui.confirmFinish = true; return; } // name the moves with nothing logged first
      if (log.editing) return ACT.saveEdit();
      ui.confirmFinish = false; ui.plan = null; finishLog(log); ui.summary = true; return;
    }
    ui.confirmFinish = false;
    log.step = Math.max(0, log.step + n);
  },
  goto(el) { S.logs[S.active].step = +el.dataset.s; ui.plan = null; ui.confirmSwap = false; ui.confirmFinish = false; }, // the rest timer keeps running
  plan() { ui.plan = ui.plan === S.active ? null : S.active; ui.confirmSwap = false; ui.confirmFinish = false; },
  adj(el) {
    const { mv, slot } = activeCtx(), e = EX[mv.ex], k = +el.dataset.k, s = mv.sets[k], dir = +el.dataset.n;
    if (el.dataset.f === 'w') { s.w = Math.max(0, Math.round(((s.w || 0) + dir * e.step) * 100) / 100); for (let j = k + 1; j < mv.sets.length; j++) if (!mv.sets[j].done) mv.sets[j].w = s.w; }
    else { s.r = Math.max(1, s.r + dir * (e.kind === 'time' ? 5 : 1)); if (!slot.fixed) for (let j = k + 1; j < mv.sets.length; j++) if (!mv.sets[j].done) mv.sets[j].r = s.r; }
    return true;
  },
  set(el) {
    const { mv, slot } = activeCtx(), k = +el.dataset.k, s = mv.sets[k];
    const log = S.logs[S.active];
    s.done = !s.done; ui.over = false;
    if (s.done) startClock(log); // a logged set starts the clock, or resumes it after a pause
    ui.rest = s.done && !log.editing && mv.sets.some((x) => !x.done) ? Date.now() + slot.rest * 1000 : null;
    return true;
  },
  effort(el) { const { mv } = activeCtx(); mv.effort = mv.effort === el.dataset.v ? null : el.dataset.v; return true; },
  skiprest() { ui.rest = null; ui.over = false; return true; },
  swap() {
    const { mv, slot } = activeCtx();
    if (mv.sets && mv.sets.some((s) => s.done) && !ui.confirmSwap) { ui.confirmSwap = true; return true; }
    const order = [slot.ex].concat(ALTS[slot.ex]);
    mv.ex = order[(order.indexOf(mv.ex) + 1) % order.length]; mv.sets = null; mv.effort = null; ui.confirmSwap = false; ui.rest = null;
    return true;
  },
  base(el) { S.baseline = Math.min(10, Math.max(0, S.baseline + +el.dataset.n)); return true; },
  backup() {
    const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'gym-plan-backup-' + today() + '.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return true;
  },
  reset() { if (!ui.confirmReset) { ui.confirmReset = true; return true; } S = fresh(); ui.confirmReset = false; ui.view = null; ui.sel = null; },
};
function readForm() { // keep what was typed in the custom-session form across a redraw
  const n = document.getElementById('cname'), r = document.getElementById('crep');
  if (n) ui.form.name = n.value.trim().slice(0, 24);
  if (r) ui.form.rep = r.value;
}
document.addEventListener('click', (ev) => {
  if (drag.block && Date.now() - drag.block < 500) { ev.preventDefault(); return; } // the tap that ends a drag
  const el = ev.target.closest('[data-a]');
  if (!el || el.disabled) return;
  const keep = ACT[el.dataset.a](el);
  save(); render(keep === true);
});
document.addEventListener('focusin', (ev) => { if (ev.target.classList && ev.target.classList.contains('wt')) ev.target.select(); });
document.addEventListener('change', (ev) => {
  const el = ev.target, c = el.dataset.c;
  if (!c) return;
  if (c === 'w') { // a typed weight: update in place without a redraw, so the next tap is not lost
    const { mv } = activeCtx(), k = +el.dataset.k, v = parseFloat(el.value), w = isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : mv.sets[k].w || 0;
    mv.sets[k].w = w;
    for (let j = k + 1; j < mv.sets.length; j++) if (!mv.sets[j].done) mv.sets[j].w = w;
    document.querySelectorAll('input.wt[data-c=w]').forEach((x) => { x.value = mv.sets[+x.dataset.k].w; });
    const b = document.querySelector('.dose b'); if (b) b.textContent = kg((mv.sets.find((x) => !x.done) || mv.sets[mv.sets.length - 1]).w);
    save();
    return;
  }
  if (c === 'len') { // a typed track length, updated in place like a typed weight
    const { mv } = activeCtx(), v = Math.round(parseFloat(el.value)), len = isFinite(v) && v >= 1 ? v : lenOf(mv.sets[0]);
    setLen(mv, len); el.value = len;
    document.querySelectorAll('.set .fixed').forEach((x) => { x.textContent = len + ' m'; });
    const dz = document.querySelector('.dose'); if (dz) dz.innerHTML = dz.innerHTML.replace(/× \d+ m/, '× ' + len + ' m');
    save();
    return;
  }
  if (c === 'frep') { ui.fform.rep[el.dataset.k] = el.checked; return; }
  if (c === 'cw' || c === 'cr') { // typed straight into a custom session: save without redrawing, so the keyboard stays open
    const s = S.logs[S.active].moves[+el.dataset.i].sets[+el.dataset.k], v = parseFloat(el.value), ok = isFinite(v) && v >= 0;
    if (c === 'cw') s.w = ok ? v : 0; else s.r = ok ? Math.round(v) : 0;
    save();
    return;
  }
  if (c === 'pattern' || c === 'layout') {
    const w = wk(ui.view);
    if (w.moved && Object.keys(w.moved).length) {
      if (!window.confirm('This puts back the sessions you moved by hand this week. Continue?')) { render(true); return; }
      delete w.moved;
    }
    if (c === 'pattern') w.pattern = el.value; else { w.layout = el.value; S.layout = el.value; }
    ui.sel = null;
  }
  else if (c === 'off') wk(ui.view).off = el.checked;
  else if (c === 'start') { if (el.value) { S.start = el.value; ui.view = null; ui.sel = null; } }
  else if (c === 'restore') {
    const f = el.files[0]; if (!f) return;
    f.text().then((txt) => {
      try { const d = JSON.parse(txt); if (!d || d.v !== 1 || !d.logs) throw new Error('bad'); S = Object.assign(fresh(), d); fixes(); ui.view = null; ui.sel = null; save(); ui.msg = 'Backup restored.'; }
      catch (e) { ui.msg = 'That file is not a gym plan backup. Nothing was changed.'; }
      render(); alertMsg();
    });
    return;
  }
  save(); render(true);
});
function alertMsg() {
  if (!ui.msg) return;
  const p = document.createElement('p'); p.className = 'banner'; p.setAttribute('role', 'status'); p.textContent = ui.msg; ui.msg = null;
  app.insertBefore(p, app.children[1] || null);
}

/* ---------- Drag a session to another day ---------- */
const drag = { timer: null, key: null, on: false, ghost: null, src: null, col: null, x: 0, y: 0, block: 0 };
function dragPlace(x, y) {
  const g = drag.ghost;
  g.style.transform = 'translate(' + (x - g.offsetWidth / 2) + 'px,' + (y - g.offsetHeight * 0.7) + 'px)';
  const el = document.elementFromPoint(x, y), col = el && el.closest('.col');
  document.querySelectorAll('.col.drop').forEach((e) => e.classList.remove('drop'));
  if (col) col.classList.add('drop');
  drag.col = col ? +col.dataset.d : null;
}
function dragEnd(drop) {
  clearTimeout(drag.timer);
  if (drag.on) {
    drag.ghost.remove();
    document.body.classList.remove('dragging');
    drag.block = Date.now();
    if (drop && drag.col !== null) { moveItem(drag.key, drag.col); ui.fromD = ui.sel ? ui.sel.d : undefined; ui.sel = { c: ui.view, d: drag.col }; ui.moving = null; save(); }
    render(true);
  }
  drag.on = false; drag.key = null; drag.ghost = null; drag.col = null;
}
document.addEventListener('pointerdown', (ev) => {
  const b = ev.target.closest('.grid .blk[data-k]');
  if (!b || ui.tab !== 'week' || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
  drag.key = b.dataset.k; drag.x = ev.clientX; drag.y = ev.clientY;
  drag.timer = setTimeout(() => { // a held press lifts the block; a quick tap still selects the day
    const r = b.getBoundingClientRect(), g = b.cloneNode(true);
    g.classList.add('ghost-blk'); g.style.width = r.width + 'px'; g.style.height = r.height + 'px';
    document.body.appendChild(g); b.classList.add('lifting'); document.body.classList.add('dragging');
    drag.ghost = g; drag.on = true;
    dragPlace(drag.x, drag.y);
    try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) { /* no vibration */ }
  }, ev.pointerType === 'mouse' ? 160 : 350);
});
document.addEventListener('pointermove', (ev) => {
  if (!drag.key) return;
  if (!drag.on) { if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) > 10) { clearTimeout(drag.timer); drag.key = null; } return; }
  drag.x = ev.clientX; drag.y = ev.clientY;
  dragPlace(ev.clientX, ev.clientY);
});
document.addEventListener('pointerup', () => { if (drag.key) dragEnd(true); });
document.addEventListener('pointercancel', () => { if (drag.key) dragEnd(false); });
document.addEventListener('touchmove', (ev) => { if (drag.on) ev.preventDefault(); }, { passive: false }); // stop the page scrolling under a drag
document.addEventListener('contextmenu', (ev) => { if (ev.target.closest('.grid')) ev.preventDefault(); });

// Coming back to the app on a new day: jump to today, unless a session is on screen.
let shownOn = today();
document.addEventListener('visibilitychange', () => {
  if (document.hidden || shownOn === today()) return;
  shownOn = today();
  if (ui.tab === 'today' && S.active && S.logs[S.active] && !S.logs[S.active].done) return;
  ui.view = null; ui.sel = null; render();
});

render();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
