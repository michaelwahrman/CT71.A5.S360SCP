/* CT71.A5.S360SCP — the machine: panel layout (in panel units), the made-up CPU, lamp filaments, actions, and sound events.
 * No drawing here (CT71.A5.S360SCP_gl.js draws it with three.js). From CT71.A2.S360, with A3's changes:
 *  - twice as many lamps across every row, and more rows (the lamps now fill the panel down to a narrow control strip);
 *  - the switches, knobs and buttons are much smaller and sit in that strip;
 *  - lamp filters: 70 % clear, 15 % red, 15 % amber.
 * A4, matched to real footage of a running 360/91 panel (RESEARCH\2026-11-30_ibm-360-91-panel-footage_youtube):
 *  - each section is divided into outlined BOXES (one field between wide gaps, half or a third of the section's rows);
 *  - at any moment most boxes are DARK; a few are LIVE. A box goes live or dark all at once, and stays put for seconds;
 *  - inside a live box the lamps flicker with the data, many of them half-lit (fast switching seen through slow filaments);
 *  - red is the whole GENERAL REGISTERS section along the top (as in the footage), topped up with red boxes to 15 %.
 * A5 (Michael's items 13-16):
 *  - 13: activity across the broad expanses of lamps at all times: most boxes are LIVE, some are FROZEN (lit, not changing),
 *        only a few dark; every section always keeps at least one live box;
 *  - 14: TEMPO, one multiplier on the whole pace (CPU cycles, box changes, moving patterns), changed by a smooth ramp;
 *  - 15: HALT: everything stops where it is, lamps stay lit; press again to carry on;
 *  - 16: ACTIVITY is changed by a smooth ramp too (Ramp time), with ramp-up / ramp-down buttons.
 * Not an emulator: the lamps are driven by a made-up "CPU" (counters, addresses, data words with parity, shifts, flicker).
 * (c) 2026 Michael Wahrman. All rights reserved.
 */
'use strict';
(function (global) {
const W = 1726, H = 860;                       // panel units; 1 unit = 1 mm in the 3D scene
const FOLD = 470;                              // A3: the panel is flat; its two halves just meet here
const STRIP = 690;                             // the control strip starts here
const Q = new URLSearchParams(location.search);

// ------------------------------------------------------------------ parameters (UI, keys, MIDI and panel knobs all set these)
const DEFAULTS = {
  speed: 12,      // CPU "ticks" per second
  activity: 0.6,  // how busy, 0..1 (A4: also how many boxes are live at once: 12 % + 35 % x activity)
  bright: 1,      // lamp voltage, as a share of the rated voltage (lower = dimmer AND warmer, like a real bulb)
  glow: 0.07,     // filament cooling time constant at full heat, seconds (heating is fixed at 22 ms)
  density: 0.45,  // share of 1-bits in data words
  halo: 1,        // strength of the glow around lit lamps
  volume: 0.7,    // click volume
  fan: 0.15,      // blower hum volume
  dwell: 3,       // A4: how long a box stays live / dark, seconds (on average)
  tempo: 1,       // A5: pace of everything (CPU cycles, box changes, moving patterns), x
  ramp: 4,        // A5: how long a Tempo or Activity ramp takes, seconds
};
const P = {};
for (const k in DEFAULTS) P[k] = Q.has(k) ? +Q.get(k) : DEFAULTS[k];
const RANGES = { speed: [0.5, 60], activity: [0, 1], bright: [0.5, 1.2], glow: [0.02, 0.4], density: [0.1, 0.9], halo: [0, 2.5], volume: [0, 1], fan: [0, 1], dwell: [0.3, 15], tempo: [0.1, 4], ramp: [0, 30] };
const LOG = { speed: true, glow: true, dwell: true, tempo: true };
const NAMES = { speed: 'Speed', activity: 'Activity', bright: 'Lamp voltage', glow: 'Filament cooling', density: 'Data density', halo: 'Halo', volume: 'Click volume', fan: 'Blower hum', dwell: 'Box dwell', tempo: 'Tempo', ramp: 'Ramp time' };
const PATTERNS = ['program', 'chase', 'rain', 'sparkle', 'count'];
const PATTERN_NAMES = { program: 'PROGRAM', chase: 'CHASE', rain: 'RAIN', sparkle: 'SPARKLE', count: 'COUNT' };
const FILTERS = ['mixed', 'clear', 'red', 'amber'];
const FILTER_NAMES = { mixed: 'MIXED 70/15/15', clear: 'ALL CLEAR', red: 'ALL RED', amber: 'ALL AMBER' };
const st = {
  pattern: PATTERNS.includes(Q.get('pattern')) ? Q.get('pattern') : 'program',
  filter: FILTERS.includes(Q.get('filter')) ? Q.get('filter') : 'mixed',
  tone: Q.get('panel') === 'dark' ? 'dark' : 'light',
};

// machine state. mode: run | wait | stop | load
const S = { mode: 'load', power: true, halt: false, mt: 0, lampTest: false, loadT: 0, resetT: 0, tickAcc: 0, t: 0,
  hours: [Math.floor(Math.random() * 90000), Math.floor(Math.random() * 90000)], hoursFrac: 0, load: 0 };

// ------------------------------------------------------------------ geometry
const sections = [];   // {id, x, y, w, h, label, controls}
const lamps = [];      // {x, y, r, row, bit, sec, grp, block, drive?}
const rows = [];       // {sec, type, bits, lampIdx, rate, acc, parity, y}
const blocks = [];     // A4: outlined boxes {lamps: [], state: 0 dark | 1 frozen (A5) | 2 live, n, x0, y0, x1, y1, sec}
const toggles = [];    // {x, y, w, h, on, group}
const knobs = [];      // {x, y, r, label, get, set, big, pos, detents}
const buttons = [];    // {x, y, w, h, color, label, action, lit, release, down}
const hits = [];       // {x, y, w, h, fn, up, tip, knob?}
const meters = {};     // load meter, hour counters, key, emergency pull (filled in by buildLayout)
const events = [];     // sound events for this frame: {at (s from frame start), kind, gain, pan, n}
let frameT = 0;        // time within the current frame, for event stamps

function sec(id, x0, y0, x1, y1, label, controls) { const s = { id, x: x0, y: y0, w: x1 - x0, h: y1 - y0, label, controls: !!controls }; sections.push(s); return s; }
/** A3: twice as many lamps across: every group in a spec doubles ("4 4 | 9" -> "8 8 | 18"; an 18 is two 9-bit bytes, so parity still works) */
const D = (spec) => spec.replace(/\d+/g, (n) => String(2 * n));

/* A row of lamps from x0 to x1 at height y. spec: "9 9 9 | 9 9" — numbers are groups, '|' is a wider gap. */
function lampRow(s, y, x0, x1, spec, type, maxPitch = 7, rMax = 2.6) {
  const toks = spec.trim().split(/\s+/);
  let units = 0, n = 0, prev = null;
  for (const t of toks) {
    if (t === '|') { units += 1.6; prev = '|'; continue; }
    if (prev !== null && prev !== '|') units += 0.8;
    const k = +t; units += k; n += k; prev = t;
  }
  const pitch = Math.min(maxPitch, (x1 - x0) / units);
  const used = pitch * units; let x = x0 + (x1 - x0 - used) / 2 + pitch / 2;
  const r = Math.min(rMax, pitch * 0.38);
  const row = { sec: s, type, bits: new Uint8Array(n), lampIdx: [], rate: 0.35 + Math.random() * 0.65, acc: Math.random(), parity: toks.every(t => t === '|' || +t % 9 === 0), y };
  // A4: fld = the field (lamps between wide '|' gaps); a row with no '|' is split into fields of two groups
  const hasBar = toks.includes('|');
  prev = null; let bit = 0, grp = 0, fld = 0;
  for (const t of toks) {
    if (t === '|') { x += 1.6 * pitch; prev = '|'; fld++; continue; }
    if (prev !== null && prev !== '|') x += 0.8 * pitch;
    for (let i = 0; i < +t; i++) { row.lampIdx.push(lamps.length); lamps.push({ x, y, r, row: rows.length, bit: bit++, sec: s.id, grp, fld: hasBar ? fld : Math.floor(grp / 2), block: -1 }); x += pitch; }
    grp++; prev = t;
  }
  for (let i = 0; i < n; i++) row.bits[i] = Math.random() < 0.4 ? 1 : 0;
  rows.push(row); return row;
}
/** nRows rows; A4: every row of a section uses the same spec (the first), so the fields line up into boxes */
function lampBlock(s, nRows, specs, types, pad = [16, 22, 16, 10], maxPitch) {
  const [pl, pt, pr, pb] = pad, y0 = s.y + pt, y1 = s.y + s.h - pb;
  const step = nRows > 1 ? (y1 - y0) / (nRows - 1) : 0;
  specs = Array.isArray(specs) ? specs : [specs];
  for (let i = 0; i < nRows; i++) lampRow(s, nRows > 1 ? y0 + i * step : (y0 + y1) / 2, s.x + pl, s.x + s.w - pr, D(specs[0]), types[i % types.length], maxPitch);
}

function buildLayout() {
  // --- the lamp field (y 30 .. 690): the same sections in the same places as the photo; the old control band is lamps now
  const A = sec('A', 30, 30, 556, 200, 'STORAGE ADDRESS  ·  STORAGE DATA');
  const B = sec('B', 556, 30, 1086, 200, 'GENERAL REGISTERS');
  const C = sec('C', 1086, 30, 1552, 200, 'CHANNEL STATUS');
  const Dd = sec('D', 1552, 30, 1696, 200, 'EMERGENCY');
  const E = sec('E', 30, 200, 254, 520, 'PROGRAM STATUS');
  const F = sec('F', 254, 200, 850, 360, 'INSTRUCTION BUFFERS');
  const G = sec('G', 850, 200, 1330, 360, 'FLOATING POINT');
  const L = sec('L', 254, 360, 1330, 520, 'ADDER  ·  SHIFTER');
  const Hs = sec('H', 1330, 200, 1552, 520, 'INTERRUPTS');
  const J = sec('J', 1552, 200, 1696, 520, '');
  const K = sec('K', 30, 520, 254, STRIP, 'POWER STATUS');
  const M = sec('M', 254, 520, 1330, STRIP, 'STORAGE DATA  ·  ADDRESS COMPARE');
  const N = sec('N', 1330, 520, 1552, STRIP, 'CPU STATUS');
  const Pp = sec('P', 1552, 520, 1696, STRIP, 'CHANNEL TAGS');
  J.blank = true;
  // --- the control strip (y 690 .. 830)
  const KC = sec('KC', 30, STRIP, 254, 830, 'POWER', true);
  const QC = sec('QC', 254, STRIP, 816, 830, 'MAINTENANCE', true);
  const RC = sec('RC', 816, STRIP, 1330, 830, 'SYSTEM CONTROL', true);
  const NC = sec('NC', 1330, STRIP, 1552, 830, 'CPU CONTROL', true);
  const PC = sec('PC', 1552, STRIP, 1696, 830, 'METERS', true);

  const A1 = '4 4 4 | 4 4 4 | 4 4 4 4', A2 = '9 9 | 9 9';
  lampBlock(A, 12, [A1, A2, A1], ['address', 'address', 'data', 'counter', 'data', 'data', 'data', 'shift', 'address', 'counter', 'sparse', 'sparse']);
  lampBlock(B, 12, '4 4 4 4 | 4 4 4 4 | 4 4 4', ['data', 'data', 'shift', 'data', 'data', 'status']);
  lampBlock(C, 12, ['4 4 4 | 4 4 4 4 | 4 4 4', '4 4 | 4 4 4 | 4 4 4', '4 4 4 | 4 4 4 4 | 4 4 4'], ['sparse', 'status', 'data', 'address', 'counter', 'sparse']);
  lampBlock({ ...Dd, y: Dd.y + 92, h: Dd.h - 92 }, 8, '4 4', ['status', 'sparse', 'status', 'counter'], [16, 4, 16, 10]);
  lampBlock(E, 24, ['4 4', '4 4', '3 4'], ['status', 'sparse', 'status', 'counter', 'status', 'sparse']);
  lampBlock(F, 12, ['9 9 9 9 | 9', '9 9 9 9', '9 9 9 | 9 9'], ['data', 'shift', 'data', 'address', 'data', 'counter']);
  lampBlock(G, 12, ['4 4 4 | 4 4 4 | 4 4', '4 4 | 4 4 4 | 4 4', '4 4 4 | 4 4 4 | 4'], ['data', 'data', 'sparse', 'shift', 'status', 'data']);
  lampBlock(L, 12, ['9 9 9 | 9 9 9 9 9', '9 9 9 9 9 9 9 9', '9 9 9 9 | 9 9 9 9'], ['sparse', 'data', 'shift', 'counter']);
  lampBlock(Hs, 24, ['4 4', '3 4', '4 3'], ['status', 'sparse', 'status', 'status', 'sparse', 'counter']);
  lampBlock(K, 12, '4 4', ['sparse', 'status', 'counter', 'status']);
  lampBlock(M, 12, '9 9 9 9 9 9 9 9', ['address', 'data', 'data', 'echo']);
  lampBlock(N, 12, '4 4', ['status', 'sparse', 'status', 'counter']);
  lampBlock(Pp, 12, '4 4', ['sparse', 'status', 'counter', 'status']);

  // --- control strip contents: small switches, knobs and buttons
  // 64 storage-data switches across the middle of the strip (their settings show in M's 'echo' rows)
  { const n = 64, x0 = QC.x + 20, x1 = RC.x + RC.w - 20, y = STRIP + 24, pitch = (x1 - x0) / (n + 7 * 0.6);
    let x = x0 + pitch / 2; for (let i = 0; i < n; i++) { if (i && i % 8 === 0) x += 0.6 * pitch; addToggle(x, y, pitch * 0.55, 16, Math.random() < 0.3, 'M'); x += pitch; } }
  // KC: CPU-load meter, two small knobs, four buttons
  meters.load = { x: KC.x + 14, y: KC.y + 18, w: 72, h: 47, dw: 120, dh: 78 };
  addKnob(KC.x + 125, KC.y + 42, 9, 'COOLING', () => norm('glow'), v => setNorm('glow', v));
  addKnob(KC.x + 180, KC.y + 42, 9, 'DENSITY', () => norm('density'), v => setNorm('density', v));
  [['#2f9e55', 'POWER ON', () => setPower(true), () => S.power], ['#f2efe6', 'LAMP', () => lampTest(true), () => S.lampTest, () => lampTest(false)],
   ['#f2efe6', 'IPL', doLoad, () => S.mode === 'load'], ['#c9332b', 'POWER OFF', () => setPower(false), () => !S.power]]
    .forEach((b, i) => addButton(KC.x + 14 + i * 50, KC.y + 92, 40, 18, b[0], b[1], b[2], b[3], b[4]));
  // QC: four rotary switches, nine levers, a small lamp block, eight buttons
  for (let i = 0; i < 4; i++) { const k = addKnob(QC.x + 30 + i * 40, QC.y + 78, 8, ['ADDR', 'REG', 'STOR', 'CYCLE'][i], null, null); k.detents = 6; k.pos = Math.floor(Math.random() * 6); }
  for (let i = 0; i < 9; i++) addToggle(QC.x + 200 + i * 15, QC.y + 80, 8, 18, Math.random() < 0.4, 'Q');
  lampBlock({ ...QC, x: QC.x + 360, w: 190, y: QC.y + 50, h: 40 }, 4, '4 4 4', ['status', 'sparse', 'status', 'counter'], [6, 4, 6, 4]);
  const qcols = ['#c9332b', '#e8e2d2', '#2f6fb3', '#e8e2d2', '#d8b23a', '#e8e2d2', '#2f9e55', '#e8e2d2'];
  const qacts = [['STOP', doStop, () => S.mode === 'stop'], ['WAIT', doWait, () => S.mode === 'wait'], ['PATTERN', nextPattern, () => false], ['SINGLE', singleStep, () => false],
                 ['BURST', () => burst(), () => false], ['CHASE', () => setPattern('chase'), () => st.pattern === 'chase'], ['START', doStart, () => S.mode === 'run'], ['RAIN', () => setPattern('rain'), () => st.pattern === 'rain']];
  for (let i = 0; i < 8; i++) addButton(QC.x + 366 + (i % 4) * 46, QC.y + 98 + Math.floor(i / 4) * 19, 38, 15, qcols[i], qacts[i][0], qacts[i][1], qacts[i][2]);
  // RC: status lamps, a lamp row, 24 address switches, PATTERN and FILTER knobs, eight buttons
  const statusOn = [() => S.mode === 'stop', () => S.mode === 'wait', () => S.mode !== 'stop', () => S.lampTest || st.pattern !== 'program', () => S.mode === 'load'];
  ['MAN', 'WAIT', 'SYSTEM', 'TEST', 'LOAD'].forEach((lb, i) => lamps.push({ x: RC.x + 40 + i * 30, y: RC.y + 54, r: 3.4, row: -1, bit: 0, sec: 'RC', grp: 0, block: -1, drive: statusOn[i], label: lb }));
  lampRow(RC, RC.y + 54, RC.x + 200, RC.x + RC.w - 16, D('4 4 4 | 4'), 'status');
  for (let i = 0; i < 24; i++) addToggle(RC.x + 140 + i * 13 + Math.floor(i / 4) * 2, RC.y + 78, 7, 14, Math.random() < 0.35, 'R');
  addKnob(RC.x + 40, RC.y + 108, 11, 'PATTERN', () => PATTERNS.indexOf(st.pattern) / (PATTERNS.length - 1), null).onClick = nextPattern;
  addKnob(RC.x + RC.w - 36, RC.y + 108, 11, 'FILTER', () => FILTERS.indexOf(st.filter) / (FILTERS.length - 1), null).onClick = nextFilter;
  const rcols = ['#2f9e55', '#c9332b', '#e8e2d2', '#d8b23a', '#2f6fb3', '#e8e2d2', '#8a4fb0', '#e8e2d2'];
  const racts = [['START', doStart, () => S.mode === 'run'], ['STOP', doStop, () => S.mode === 'stop'], ['LOAD', doLoad, () => S.mode === 'load'], ['SYSTEM RESET', systemReset, () => S.resetT > 0],
                 ['INTERRUPT', () => burst('H'), () => false], ['SET IC', () => burst('A'), () => false], ['SPARKLE', () => setPattern('sparkle'), () => st.pattern === 'sparkle'], ['PROGRAM', () => setPattern('program'), () => st.pattern === 'program']];
  for (let i = 0; i < 8; i++) addButton(RC.x + 96 + (i % 4) * 76, RC.y + 96 + Math.floor(i / 4) * 20, 64, 16, rcols[i], racts[i][0], racts[i][1], racts[i][2]);
  // NC: three knobs and three buttons
  addKnob(NC.x + 40, NC.y + 54, 13, 'SPEED', () => norm('speed'), v => setNorm('speed', v), true);
  addKnob(NC.x + 111, NC.y + 54, 13, 'ACTIVITY', () => norm('activity'), v => setNorm('activity', v), true);
  addKnob(NC.x + 182, NC.y + 54, 13, 'VOLTAGE', () => norm('bright'), v => setNorm('bright', v), true);
  addButton(NC.x + 22, NC.y + 100, 50, 18, '#e8e2d2', 'LAMP TEST', () => lampTest(true), () => S.lampTest, () => lampTest(false));
  addButton(NC.x + 86, NC.y + 100, 50, 18, '#d8b23a', 'RESET', systemReset, () => S.resetT > 0);
  addButton(NC.x + 150, NC.y + 100, 50, 18, '#9fc6e8', 'FILTER', nextFilter, () => false);
  // PC: two hour meters and a key
  meters.hours = [{ x: PC.x + 26, y: PC.y + 30, w: 50, h: 15, dw: 88, dh: 26, label: 'USAGE' }, { x: PC.x + 26, y: PC.y + 90, w: 50, h: 15, dw: 88, dh: 26, label: 'CE' }];
  meters.key = { x: PC.x + 110, y: PC.y + 70, r: 6 };
  // D: the emergency pull knob (smaller), above D's lamps
  meters.emergency = { x: Dd.x + Dd.w / 2, y: Dd.y + 46, r: 17 };
  hits.push({ x: meters.emergency.x - 20, y: meters.emergency.y - 20, w: 40, h: 40, fn: () => setPower(!S.power), tip: 'Emergency pull: power off / on' });

  buildBlocks();
}

/** A4: outlined boxes, as on the real panel: one field wide (between wide gaps), and half (12-row sections) or a third
 *  (24-row sections) of the section deep; small lamp groups (8 rows or fewer) are one box per field. */
function buildBlocks() {
  const bySec = new Map();
  for (const r of rows) { const id = r.sec.id + '|' + r.sec.x + '|' + r.sec.y; if (!bySec.has(id)) bySec.set(id, []); bySec.get(id).push(r); }
  const key = new Map();
  for (const [sid, list] of bySec) {
    list.sort((a, b) => a.y - b.y);
    const band = list.length >= 24 ? 8 : list.length >= 12 ? 6 : list.length;
    list.forEach((r, ri) => {
      for (const li of r.lampIdx) {
        const l = lamps[li], k = sid + '|' + Math.floor(ri / band) + '|' + l.fld;
        if (!key.has(k)) { key.set(k, blocks.length); blocks.push({ lamps: [], state: 0, n: 0, sec: r.sec.id, x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 }); }
        const b = blocks[key.get(k)]; l.block = key.get(k); b.lamps.push(li);
        b.x0 = Math.min(b.x0, l.x - l.r); b.x1 = Math.max(b.x1, l.x + l.r); b.y0 = Math.min(b.y0, l.y - l.r); b.y1 = Math.max(b.y1, l.y + l.r);
      }
    });
  }
  for (const b of blocks) b.n = b.lamps.length;
}
/** A5: share of boxes live at once (item 13: activity across the broad expanses at all times) and frozen (lit, not changing) */
const busyShare = () => 0.45 + 0.4 * P.activity;
const frozenShare = () => Math.min(0.18, 1 - busyShare());
/** A5: a box takes a new state; a box that freezes keeps the lamps it shows now (dark lamps of a dark box take the current data) */
function setBlock(b, state) {
  if (state === 1 && b.state !== 1) for (const li of b.lamps) { const l = lamps[li]; froz[li] = rows[l.row].bits[l.bit] ? duty[li] : 0; }
  b.state = state;
}
function pickState() { const r = Math.random(), live = busyShare(); return r < live ? 2 : r < live + frozenShare() ? 1 : 0; }
let froz = null;  // A5: what a frozen box's lamps show
/** lamps switching faster than the filament can follow look half-lit; a lit lamp's brightness is re-picked as the data changes */
const DUTY = [1, 1, 1, 0.8, 0.6, 0.45, 0.3];
let duty = null;

function addToggle(x, y, w, h, on, group) {
  const t = { x, y, w, h, on, group, v: on ? 1 : 0 }; toggles.push(t);
  hits.push({ x: x - w / 2 - 1, y: y - h / 2 - 1, w: w + 2, h: h + 2, fn: () => { t.on = !t.on; sound('switch', 0.8, x); }, tip: 'switch' });
  return t;
}
function addKnob(x, y, r, label, get, set, big) {
  const k = { x, y, r, label, get, set, big, pos: 0, detents: 0 }; knobs.push(k);
  hits.push({ x: x - r - 3, y: y - r - 3, w: 2 * r + 6, h: 2 * r + 6, knob: k, fn: e => {
    sound('detent', 0.7, x);
    if (k.onClick) return k.onClick();
    if (k.set) { const v = k.get(); k.set(e && e.shiftKey ? Math.max(0, v - 0.1) : (v >= 0.999 ? 0 : Math.min(1, v + 0.1))); }
    else if (k.detents) k.pos = (k.pos + 1) % k.detents;
  }, tip: label });
  return k;
}
function addButton(x, y, w, h, color, label, action, lit, release) {
  const b = { x, y, w, h, color, label, action, lit, release, down: 0 }; buttons.push(b);
  hits.push({ x, y, w, h, fn: () => { b.down = 0.15; sound('button', 0.8, x + w / 2); action(); }, up: release ? () => { sound('button', 0.4, x + w / 2); release(); } : null, tip: label });
  return b;
}
function hitAt(p) { for (let i = hits.length - 1; i >= 0; i--) { const h = hits[i]; if (p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h) return h; } return null; }

// ------------------------------------------------------------------ parameters helpers
function norm(k) { const [a, b] = RANGES[k]; return LOG[k] ? Math.log(P[k] / a) / Math.log(b / a) : (P[k] - a) / (b - a); }
function setNorm(k, v) { v = Math.max(0, Math.min(1, v)); const [a, b] = RANGES[k]; P[k] = LOG[k] ? a * Math.pow(b / a, v) : a + v * (b - a); cancelRamp(k); onChange(); }
function fromNorm(k, v) { v = Math.max(0, Math.min(1, v)); const [a, b] = RANGES[k]; return LOG[k] ? a * Math.pow(b / a, v) : a + v * (b - a); }
/* A5 (items 14, 16): Tempo and Activity glide to a new value over Ramp time (smoothly, in the slider's own scale) */
const ramps = [];  // {k, from, to (normalized), t, dur}
function cancelRamp(k) { for (let i = ramps.length - 1; i >= 0; i--) if (ramps[i].k === k) ramps.splice(i, 1); }
function rampTo(k, v) {
  v = Math.max(0, Math.min(1, v)); cancelRamp(k);
  if (P.ramp < 0.05) { P[k] = fromNorm(k, v); onChange(); return; }
  ramps.push({ k, from: norm(k), to: v, t: 0, dur: P.ramp }); onChange();
}
/** where a ramp is headed (the value itself when none is running) */
function rampTarget(k) { const r = ramps.find(q => q.k === k); return r ? r.to : norm(k); }
function stepRamps(dt) {
  for (let i = ramps.length - 1; i >= 0; i--) {
    const r = ramps[i]; r.t += dt; const u = Math.min(1, r.t / r.dur), e = u * u * (3 - 2 * u);
    P[r.k] = fromNorm(r.k, r.from + (r.to - r.from) * e);
    if (u >= 1) ramps.splice(i, 1);
  }
}
/** A5 (item 15): HALT freezes everything where it is, lamps still lit; again to carry on */
function halt(on) { S.halt = on === undefined ? !S.halt : on; sound('relay', 0.7, 1070); onChange(); }
let onChange = () => {};

// ------------------------------------------------------------------ sound events (the clicks are made in CT71.A5.S360SCP_sound.js)
function sound(kind, gain, x, n) { events.push({ at: frameT, kind, gain, pan: x === undefined ? 0 : (x / W) * 1.6 - 0.8, n: n || 0 }); }

// ------------------------------------------------------------------ machine actions
function doStart() { S.halt = false; if (!S.power) setPower(true); if (S.mode !== 'run') sound('relay', 0.6, 1070); S.mode = 'run'; onChange(); }
function doStop() { if (S.mode !== 'stop') sound('relay', 0.6, 1070); S.mode = 'stop'; onChange(); }
function doWait() { S.mode = S.mode === 'wait' ? 'run' : 'wait'; sound('relay', 0.4, 1070); onChange(); }
function doLoad() { if (!S.power) setPower(true); S.mode = 'load'; S.loadT = 0; sound('relay', 0.8, 1070); onChange(); }
function lampTest(on) { S.lampTest = on; onChange(); }
function systemReset() { for (const r of rows) r.bits.fill(0); S.resetT = 0.6; sound('relay', 0.9, 1070); onChange(); }
function singleStep() { if (S.mode !== 'stop') S.mode = 'stop'; tick(true); Bset = false; onChange(); }
function setPower(on) { if (S.power === on) return; S.power = on; sound('power', 1, 1620); if (on) { S.mode = 'load'; S.loadT = 0; } onChange(); }
function nextPattern() { setPattern(PATTERNS[(PATTERNS.indexOf(st.pattern) + 1) % PATTERNS.length]); }
function setPattern(p) { st.pattern = p; if (S.mode !== 'run' && S.mode !== 'load') S.mode = 'run'; onChange(); }
function nextFilter() { setFilter(FILTERS[(FILTERS.indexOf(st.filter) + 1) % FILTERS.length]); }
function setFilter(f) { st.filter = f; assignFilters(); onChange(); }
/** back to how the page started: parameters, pattern, filter, lamps, power on, IPL sweep */
function restart() {
  Object.assign(P, DEFAULTS); st.pattern = 'program'; st.filter = 'mixed'; assignFilters();
  for (const r of rows) for (let i = 0; i < r.bits.length; i++) r.bits[i] = Math.random() < 0.4 ? 1 : 0;
  for (const b of blocks) setBlock(b, pickState());
  ramps.length = 0; S.halt = false;
  flashes.length = 0; S.power = true; S.lampTest = false; S.mode = 'load'; S.loadT = 0; S.mt = 0; Bset = false;
  sound('power', 0.8, 1620); onChange();
}
const flashes = []; // {idx, t, dur, gain, sweep, seed}
function burst(secId, gain = 1) {
  const pool = sections.filter(s => !s.blank && !s.controls && s.id !== 'D');
  const ids = secId ? [secId] : [pool[Math.floor(Math.random() * pool.length)].id];
  const idx = []; lamps.forEach((l, i) => { if (ids.includes(l.sec) && !l.drive) idx.push(i); });
  flashes.push({ idx, t: 0, dur: 0.5, gain, seed: Math.random() * 1000 });
  for (const r of rows) if (ids.includes(r.sec.id)) for (let i = 0; i < r.bits.length; i++) r.bits[i] = Math.random() < 0.7 ? 1 : 0;
  for (const li of idx) if (lamps[li].block >= 0) setBlock(blocks[lamps[li].block], 2);   // the section's boxes go live
  const s = sections.find(q => q.id === ids[0]); sound('burst', gain, s ? s.x + s.w / 2 : W / 2, idx.length);
}
function flashRow(rowIndex, gain) { const r = rows[rowIndex % rows.length]; flashes.push({ idx: r.lampIdx.slice(), t: 0, dur: 0.6, gain, sweep: true, seed: 0 }); sound('tick', 0.5 * gain, lamps[r.lampIdx[0]].x, r.lampIdx.length); }

// ------------------------------------------------------------------ the made-up CPU
function inc(bits, k) { let carry = k; for (let i = bits.length - 1; i >= 0 && carry; i--) { const v = bits[i] + (carry & 1); bits[i] = v & 1; carry = (carry >> 1) + (v >> 1); } }
function fillParity(r) { if (!r.parity) return; for (let g = 0; g + 9 <= r.bits.length; g += 9) { let p = 1; for (let i = 0; i < 8; i++) p ^= r.bits[g + i]; r.bits[g + 8] = p; } }
const prevBits = new Uint8Array(512);
function tickRow(r, force) {
  const a = P.activity, b = r.bits, n = b.length;
  switch (r.type) {
    case 'address':
      if (Math.random() < 0.12 * a + 0.02) { const k = Math.min(n, 4 + Math.floor(Math.random() * 14)); for (let i = n - k; i < n; i++) b[i] = Math.random() < 0.5 ? 1 : 0; }
      else inc(b, [2, 4, 4, 4, 6][Math.floor(Math.random() * 5)]);
      break;
    case 'counter': inc(b, 1); break;
    case 'data': if (force || Math.random() < 0.25 + 0.75 * a) { for (let i = 0; i < n; i++) b[i] = Math.random() < P.density ? 1 : 0; fillParity(r); } break;
    case 'shift': { const last = b[n - 1]; b.copyWithin(1, 0, n - 1); b[0] = Math.random() < 0.15 + 0.5 * a * P.density ? 1 - last : last; break; }
    case 'sparse': for (let i = 0; i < n; i++) if (Math.random() < 0.02 + 0.12 * a) b[i] ^= 1; break;
    case 'status': for (let i = 0; i < n; i++) if (Math.random() < 0.004 + 0.025 * a) b[i] ^= 1; break;
    case 'echo': { const sw = toggles.filter(t => t.group === 'M'); for (let i = 0; i < n; i++) { const s = sw[Math.floor(i * 64 / n)]; b[i] = s && s.on ? 1 : (Math.random() < 0.08 * a ? 1 : 0); } fillParity(r); break; }
  }
}
/** one CPU cycle: the rows that are due change; one click, as loud as the number of lamps that visibly changed (busy blocks only) */
function tick(force) {
  let changed = 0, xs = 0;
  for (const r of rows) {
    if (S.mode === 'wait' && r.type !== 'status' && r.type !== 'sparse') continue;
    r.acc += r.rate; if (!force && r.acc < 1) continue; r.acc -= Math.floor(r.acc);
    prevBits.set(r.bits);
    tickRow(r, force);
    // A4: a lit lamp's brightness is re-picked now and then (half-lit lamps, as in the footage)
    for (let i = 0; i < r.bits.length; i++) if (r.bits[i] && (r.bits[i] !== prevBits[i] || Math.random() < 0.25)) duty[r.lampIdx[i]] = DUTY[Math.floor(Math.random() * DUTY.length)];
    let c = 0; for (let i = 0; i < r.bits.length; i++) if (r.bits[i] !== prevBits[i]) { const b = lamps[r.lampIdx[i]].block; if (b < 0 || blocks[b].state === 2) c++; }
    if (c) { changed += c; xs += c * lamps[r.lampIdx[0]].x; }
  }
  const moving = st.pattern === 'program' || st.pattern === 'count' ? changed : Math.round(lamps.length * (0.01 + 0.03 * P.activity));
  if (moving > 0) sound('tick', Math.min(1, 0.25 + moving / (lamps.length * 0.06)), changed ? xs / changed + 30 : W / 2, Math.round(moving * 560 / lamps.length));
}

// ------------------------------------------------------------------ A4: boxes go live or dark, each all at once, every few seconds
function stepBlocks(dt) {
  if (!S.power || S.mode === 'stop' || S.halt) return;
  const p = dt * P.tempo / Math.max(0.05, P.dwell) * (S.mode === 'wait' ? 0.15 : 1);
  for (const b of blocks) {
    if (Math.random() >= p) continue;
    setBlock(b, pickState());
    // A5 (item 13): every section keeps at least one live box
    if (b.state !== 2 && !blocks.some(q => q.sec === b.sec && q.state === 2)) setBlock(b, 2);
  }
}

// ------------------------------------------------------------------ lamp targets and filaments
let I = null, T = null, B = null, Bset = false; // filament heat (1 = rated temperature), target, frozen base target
/** a live box shows its data (lit lamps at their own brightness); a dark box is all off */
function cpuLamp(l, i) {
  if (l.block >= 0) { const s = blocks[l.block].state; if (s === 0) return 0; if (s === 1) return froz[i]; }
  return rows[l.row].bits[l.bit] ? duty[i] : 0;
}
function patternTarget(l, i, t) {
  if (l.drive) return l.drive() ? 1 : 0;
  const sp = P.speed / 12;
  switch (st.pattern) {
    case 'chase': { const v = ((l.x / W) * 2.2 + (l.y / H) * 0.9 - t * 0.35 * sp) % 1; const w = (v + 1) % 1; return (w < 0.10 ? 1 : 0) || (rows[l.row].bits[l.bit] && Math.random() < 0.02 * P.activity ? 1 : 0); }
    case 'rain': { const col = Math.floor(l.x / 7); const ph = (Math.sin(col * 12.9898) * 43758.5453) % 1; const v = (l.y / H + Math.abs(ph) - t * 0.5 * sp * (0.6 + Math.abs(ph))) % 1; const w = (v + 1) % 1; return w < 0.06 ? 1 : (w < 0.12 ? 0.55 : 0); }
    case 'sparkle': if (S.mode === 'wait' && Math.random() < 0.85) return B[i]; return Math.random() < 0.015 + 0.08 * P.activity ? 1 : 0;
    default: return cpuLamp(l, i);
  }
}
function updateTargets(dt) {
  const n = lamps.length;
  if (!S.power) { T.fill(0); return; }
  if (S.lampTest) { T.fill(1); return; }
  if (S.halt && Bset) { T.set(B); for (let i = 0; i < n; i++) if (lamps[i].drive) T[i] = lamps[i].drive() ? 1 : 0; return; }   // A5: HALT, everything held
  if (S.mode === 'load') {
    const x = (S.loadT / 2.4) * (W + 300) - 150;
    for (let i = 0; i < n; i++) { const l = lamps[i]; if (l.drive) { T[i] = l.drive() ? 1 : 0; continue; } const d = l.x - x; T[i] = d < 0 && d > -160 ? 1 : (d < -160 ? cpuLamp(l, i) * 0.75 : 0); }
    B.set(T); Bset = true;
    return;
  }
  // STOP freezes the lamps where they are; WAIT slows the moving patterns (S.mt only runs while the machine runs)
  if ((S.mode !== 'stop' && !S.halt) || !Bset) { for (let i = 0; i < n; i++) B[i] = patternTarget(lamps[i], i, S.mt); Bset = true; }
  T.set(B);
  for (let i = 0; i < n; i++) if (lamps[i].drive) T[i] = lamps[i].drive() ? 1 : 0;
  for (let f = flashes.length - 1; f >= 0; f--) {
    const F = flashes[f]; F.t += dt; if (F.t > F.dur) { flashes.splice(f, 1); continue; }
    const k = 1 - F.t / F.dur;
    F.idx.forEach((li, j) => { const on = F.sweep ? (j / F.idx.length < F.t / F.dur * 2) : ((Math.sin(li * 7.3 + F.seed + F.t * 30) > -0.2)); if (on) T[li] = Math.max(T[li], Math.min(1.12, k * 1.12 * F.gain)); });
  }
}

// ------------------------------------------------------------------ filters: 70 % clear, 15 % red, 15 % amber, given out by block
const filterOf = new Uint8Array(16384); // 0 clear, 1 red, 2 amber
let filterShare = { clear: 0, red: 0, amber: 0 };
let seed = 71;
const srnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
function assignFilters() {
  const one = { clear: 0, red: 1, amber: 2 }[st.filter];
  if (st.filter !== 'mixed') { lamps.forEach((l, i) => { filterOf[i] = l.drive ? 0 : one; }); }
  else {
    // the same blocks get the same filters every time (fixed seed); blocks are dealt red until 15 % of lamps are red, then amber; the rest are clear
    seed = 71; const order = blocks.map((b, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(srnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    // A4: as in the footage, the whole GENERAL REGISTERS section (B, top middle) is red: its boxes are dealt first
    order.sort((a, b) => (blocks[b].sec === 'B') - (blocks[a].sec === 'B'));
    const total = lamps.length; let red = 0, amb = 0;
    lamps.forEach((l, i) => { filterOf[i] = 0; });
    for (const bi of order) {
      const b = blocks[bi]; let f = 0;
      if (red + b.n / 2 <= total * 0.15) { f = 1; red += b.n; } else if (amb + b.n / 2 <= total * 0.15) { f = 2; amb += b.n; }
      for (const li of b.lamps) filterOf[li] = f;
    }
  }
  const c = [0, 0, 0]; for (let i = 0; i < lamps.length; i++) c[filterOf[i]]++;
  filterShare = { clear: c[0] / lamps.length, red: c[1] / lamps.length, amber: c[2] / lamps.length };
}

// ------------------------------------------------------------------ one frame of the machine
/** advance by dt seconds; sound events for this frame go into `events` (the caller empties it) */
function step(dt) {
  S.t += dt;
  stepRamps(dt);
  if (S.power && !S.halt) {
    if (S.mode === 'load') { S.loadT += dt; if (S.loadT > 2.4) { S.mode = 'run'; onChange(); } }
    if (S.mode === 'run' || S.mode === 'wait' || S.mode === 'load') {
      // ticks land at their own time inside the frame, so the clicks keep exact time with the lamps
      const acc0 = S.tickAcc; S.tickAcc += dt * P.speed * P.tempo; let k = 0;
      while (S.tickAcc >= 1 && k < 8) { frameT = ((k + 1) - acc0) / (P.speed * P.tempo); S.tickAcc -= 1; k++; tick(false); }
      frameT = 0; if (S.tickAcc > 1) S.tickAcc = 0;
    }
    S.hoursFrac += dt * (S.mode === 'run' ? 1 + P.speed / 6 : 0.3); while (S.hoursFrac >= 1) { S.hoursFrac -= 1; S.hours[0] = (S.hours[0] + 1) % 1e6; if (Math.random() < 0.2) S.hours[1] = (S.hours[1] + 1) % 1e6; }
    S.mt += dt * P.tempo * (S.mode === 'run' || S.mode === 'load' ? 1 : S.mode === 'wait' ? 0.15 : 0);
  }
  stepBlocks(dt);
  S.resetT = Math.max(0, S.resetT - dt);
  for (const b of buttons) b.down = Math.max(0, b.down - dt);
  for (const t of toggles) t.v += ((t.on ? 1 : 0) - t.v) * Math.min(1, dt * 40);
  updateTargets(dt);
  // filament: heats fast (22 ms); cools by radiation, so the rate falls as the cube of the temperature (P.glow is the
  // time constant at full heat): the visible orange tail lasts longer than the first drop. The voltage sets how hot "on" is.
  const kOn = 1 - Math.exp(-dt / 0.022), gl = Math.max(0.01, P.glow), v = P.bright;
  let lit = 0;
  for (let i = 0; i < I.length; i++) {
    const tg = T[i] * v, h = I[i];
    if (tg > h) I[i] = h + (tg - h) * kOn;
    else { const tn = (300 + 2400 * h) / 2700; I[i] = h + (tg - h) * (1 - Math.exp(-dt * tn * tn * tn / gl)); }
    lit += I[i] > 0.6 ? 1 : 0;
  }
  S.load += ((S.power ? lit / I.length : 0) - S.load) * Math.min(1, dt * 3);
}

function init() {
  buildLayout();
  I = new Float32Array(lamps.length); T = new Float32Array(lamps.length); B = new Float32Array(lamps.length); duty = new Float32Array(lamps.length); froz = new Float32Array(lamps.length);
  for (let i = 0; i < lamps.length; i++) duty[i] = DUTY[Math.floor(Math.random() * DUTY.length)];
  for (const b of blocks) setBlock(b, pickState());
  assignFilters();
  if (Q.get('mode') && ['run', 'wait', 'stop', 'load'].includes(Q.get('mode'))) S.mode = Q.get('mode');
}

global.CT71M = {
  W, H, FOLD, STRIP, P, S, st, DEFAULTS, RANGES, NAMES, PATTERNS, PATTERN_NAMES, FILTERS, FILTER_NAMES,
  sections, lamps, rows, blocks, toggles, knobs, buttons, hits, meters, events, filterOf,
  init, step, hitAt, norm, setNorm, sound, rampTo, rampTarget, halt, get ramps() { return ramps; },
  doStart, doStop, doWait, doLoad, lampTest, systemReset, singleStep, setPower, nextPattern, setPattern, nextFilter, setFilter, burst, flashRow, restart,
  get I() { return I; }, get T() { return T; }, get filterShare() { return filterShare; },
  set onChange(f) { onChange = f; },
};
})(window);
