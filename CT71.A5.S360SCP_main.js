/* CT71.A5.S360SCP — main: the frame loop, the right-hand controls, keys, pointer, MIDI (CT45 layer) and the movie recorder (CT55/CT65).
 * (c) 2026 Michael Wahrman. All rights reserved.
 */
'use strict';
(function () {
const LABEL = 'CT71.A5.S360SCP';
const qs = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const M = window.CT71M;
M.init();
const canvas = $('gl'), stage = $('stage');
const G = CT71GL.create(canvas, M);
const synth = new CT71Sound.Synth(), speaker = new CT71Sound.Speaker(synth);
const S = { recording: false, sound: qs.get('sound') !== '0' };
synth.muted = !S.sound;

// ------------------------------------------------------------------ sizing
let PW = 0, PH = 0;
function fit() {
  if (S.recording) return;
  const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight), pr = Math.min(window.devicePixelRatio || 1, 2);
  G.resize(w, h, pr); PW = canvas.width; PH = canvas.height;
  prepareRecorder();
}
new ResizeObserver(() => fit()).observe(stage);

// ------------------------------------------------------------------ toast
let toastT = 0;
function toast(msg, ms = 3500) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }

// ------------------------------------------------------------------ recording (the CT55.A7 / CT58 / CT65 recorder: WebCodecs H.264 + AAC, constant frame rate)
let FPS = qs.get('fps') === '30' ? 30 : 60;
let take = null, recBusy = false, recReady = '', lastMovie = null;
/** the movie is the picture at its real pixel size, made even, at most 3840 x 2160 */
function recSize() {
  const s = Math.min(1, 3840 / PW, 2160 / PH);
  return [Math.max(320, Math.floor(PW * s / 2) * 2), Math.max(180, Math.floor(PH * s / 2) * 2)];
}
let prepT = 0;
function prepareRecorder() {
  clearTimeout(prepT);
  prepT = setTimeout(async () => {
    if (!CT61Rec.supported()) { recReady = 'this browser cannot make movies (use Chrome or Edge)'; syncUI(); return; }
    recReady = 'preparing…'; syncUI();
    const [w, h] = recSize(), f = FPS;
    const pk = await CT61Rec.prepare(w, h, f, CT71Sound.SR);
    if (w === recSize()[0] && h === recSize()[1] && f === FPS) recReady = pk ? `${pk.name}${CT61Rec.audioPick ? ' + ' + (CT61Rec.audioPick.mux === 'aac' ? 'AAC' : 'Opus') + ' sound' : ' (no sound encoder)'}` : 'no video encoder works at this size';
    syncUI();
  }, 600);
}
async function startRecording() {
  if (recBusy || S.recording) return;
  if (!CT61Rec.supported()) { toast('This browser cannot make movies — use Chrome or Edge. Everything else works.'); return; }
  recBusy = true;
  toast('Starting the recorder…');
  const [w, h] = recSize();
  let pk = CT61Rec.cached(w, h, FPS);
  if (pk === undefined) pk = await CT61Rec.prepare(w, h, FPS, CT71Sound.SR);
  recBusy = false;
  if (!pk) { toast('No video encoder works at ' + w + '×' + h + ' here. (' + CT61Rec.tried.slice(-3).join('; ') + ')', 8000); return; }
  // the picture is drawn at exactly the movie's size while recording (CSS scales it to the window); fit() puts it back afterwards
  if (w !== canvas.width || h !== canvas.height) G.sizeExact(w, h);
  try { take = CT61Rec.Take(canvas, w, h, FPS, CT71Sound.SR, pk, CT61Rec.audioPick); }
  catch (e) { toast('The recorder could not start: ' + (e && e.message || e)); fit(); return; }
  S.recording = true; speaker.start(); speaker.setMode('film'); document.body.classList.add('recording');
  toast(`● Recording ${w}×${h}, ${FPS} fps, ${pk.name}, sound ${take.audio}${S.sound ? '' : ' (sound is off: silent track)'}. Press Record again to stop; the MP4 downloads.`, 5000);
  syncUI();
}
async function stopRecording() {
  if (!S.recording || !take) return;
  const t = take; take = null; S.recording = false; speaker.setMode('live'); document.body.classList.remove('recording'); syncUI();
  if (t.frames === 0) { t.abort(); toast('Nothing was recorded.'); fit(); return; }
  toast(`Finishing the movie (${t.frames} frames)…`, 60000);
  let blob;
  try { blob = await t.finish(); } catch (e) { toast('The movie failed in the browser encoder: ' + (e && e.message || e), 12000); fit(); return; }
  const name = `${LABEL}_movie_${stamp()}.mp4`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120000);
  lastMovie = { name, bytes: blob.size, frames: t.frames, seconds: t.seconds, w: t.w, h: t.h, fps: t.fps, codec: t.codec, audio: t.audio, mbps: t.mbps };
  $('toast').innerHTML = `Movie downloaded: <b>${name}</b> — ${t.seconds.toFixed(1)} s, ${t.w}×${t.h}, ${t.fps} fps, ${(blob.size / 1048576).toFixed(1)} MB (in your Downloads folder)`;
  $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 12000);
  fit();
}
function stamp() { const d = new Date(), p2 = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`; }
/** a still: drawn and read in the same task (no preserveDrawingBuffer needed). With tools/serve_dev.js it is saved into images/. */
async function savePicture(name) {
  G.render(0); const url = canvas.toDataURL('image/jpeg', 0.92);
  name = name || `${LABEL}_${stamp()}.jpg`;
  if (location.protocol.startsWith('http') && location.port === '8775') {
    try { const r = await fetch('/save/' + name, { method: 'POST', body: url }); toast(await r.text()); return; } catch { /* fall through to a download */ }
  }
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast('Picture saved: ' + name);
}

// ------------------------------------------------------------------ actions (buttons, keys and MIDI all come here)
function soundOn(v) { S.sound = v === undefined ? !S.sound : v; synth.muted = !S.sound; if (S.sound) speaker.start(); syncUI(); }
const ACT = {
  restart: () => { M.restart(); G.setView('front'); G.refreshFilters(); synth.setPower(true); toast('Reset: back to the start (IPL sweep).'); },
  record: () => (S.recording ? stopRecording() : startRecording()),
  sound: () => soundOn(),
  info: () => { document.body.classList.toggle('info'); },
  start: M.doStart, stop: M.doStop, wait: M.doWait, load: M.doLoad, sysreset: M.systemReset, burst: () => M.burst(),
  power: () => M.setPower(!M.S.power),
  test: () => { M.lampTest(true); setTimeout(() => M.lampTest(false), 1200); },
  picture: () => savePicture(),
  midi: () => startMidi(),
  bar: () => { document.body.classList.toggle('nobar'); },
  // A5: halt (item 15); ramps for tempo (item 14) and activity (item 16)
  halt: () => M.halt(),
  tempoDown: () => M.rampTo('tempo', 0), tempoUp: () => M.rampTo('tempo', 1),
  actDown: () => M.rampTo('activity', 0), actUp: () => M.rampTo('activity', 1),
};
document.querySelectorAll('[data-a]').forEach(b => b.addEventListener('click', () => { speaker.start(); ACT[b.dataset.a](); syncUI(); }));
$('barBtn').onclick = () => ACT.bar();

// ------------------------------------------------------------------ the right-hand column
const SLIDERS = ['speed', 'dwell', 'bright', 'glow', 'density', 'halo', 'volume', 'fan'];
$('pat').innerHTML = M.PATTERNS.map(p => `<option value="${p}">${M.PATTERN_NAMES[p]}</option>`).join('');
$('filt').innerHTML = M.FILTERS.map(p => `<option value="${p}">${M.FILTER_NAMES[p]}</option>`).join('');
$('sliders').innerHTML = SLIDERS.map(k => `<label class="sl">${M.NAMES[k]} <output id="o_${k}"></output><input type="range" id="s_${k}" min="0" max="1" step="0.001"></label>`).join('');
for (const k of SLIDERS) $('s_' + k).oninput = (e) => { M.setNorm(k, +e.target.value); };
// A5: Tempo and Activity sliders set where the ramp goes; Ramp time is set at once
const RAMPED = ['tempo', 'activity'];
for (const k of RAMPED) $('s_' + k).oninput = (e) => { M.rampTo(k, +e.target.value); };
$('s_ramp').oninput = (e) => { M.setNorm('ramp', +e.target.value); };
$('pat').onchange = (e) => M.setPattern(e.target.value);
$('filt').onchange = (e) => M.setFilter(e.target.value);
$('tone').onchange = (e) => { M.st.tone = e.target.value; G.paintFace(); };
$('view').onchange = (e) => { if (e.target.value) G.setView(e.target.value); };
$('fps').value = String(FPS); $('fps').onchange = (e) => { FPS = +e.target.value; prepareRecorder(); };
function fmt(k) { const v = M.P[k]; return k === 'tempo' ? '×' + v.toFixed(2) : k === 'ramp' ? v.toFixed(1) + ' s' : k === 'speed' ? v.toFixed(1) + ' Hz' : k === 'glow' ? Math.round(v * 1000) + ' ms' : k === 'dwell' ? v.toFixed(1) + ' s' : k === 'bright' ? Math.round(v * 100) + ' %' : v.toFixed(2); }
let lastFilter = M.st.filter, lastSync = 0;
function syncUI() {
  for (const k of SLIDERS) { const s = $('s_' + k); if (document.activeElement !== s) s.value = M.norm(k); $('o_' + k).textContent = fmt(k); }
  for (const k of RAMPED) { const s = $('s_' + k), r = M.ramps.find(q => q.k === k); if (document.activeElement !== s) s.value = M.rampTarget(k);
    $('o_' + k).textContent = fmt(k) + (r ? ' → ' + (k === 'tempo' ? '×' + (0.1 * Math.pow(40, r.to)).toFixed(2) : r.to.toFixed(2)) : ''); }
  { const s = $('s_ramp'); if (document.activeElement !== s) s.value = M.norm('ramp'); $('o_ramp').textContent = fmt('ramp'); }
  $('b_halt').classList.toggle('on', M.S.halt); $('b_halt').textContent = M.S.halt ? 'HALTED — press to go on' : 'HALT';
  $('pat').value = M.st.pattern; $('filt').value = M.st.filter; $('tone').value = M.st.tone; $('view').value = G.viewName;
  $('b_record').classList.toggle('on', S.recording); $('b_record').textContent = S.recording ? 'Stop rec' : 'Record';
  $('b_sound').classList.toggle('off', !S.sound);
  $('recSt').textContent = S.recording && take ? `● ${take.w}×${take.h} @ ${take.fps} · ${take.codec}` : `Movie: ${recSize().join('×')} @ ${FPS} fps · ${recReady}`;
  $('midiSt').textContent = midi.status;
  synth.volume = M.P.volume; synth.fanTarget = M.P.fan;
  if (M.st.filter !== lastFilter) { lastFilter = M.st.filter; G.refreshFilters(); }
}
M.onChange = () => { const now = performance.now(); if (now - lastSync > 50) { lastSync = now; syncUI(); } else setTimeout(syncUI, 60); };

// ------------------------------------------------------------------ pointer: the panel's own controls, else look around
const pointers = new Map(); let drag = null, pinch = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  speaker.start();
  canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) }; drag = null; return; }
  const p = G.pick(e.clientX, e.clientY), h = p && M.hitAt(p);
  drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, shift: e.shiftKey, pan: e.button === 2 || e.shiftKey, hit: h };
  if (h && h.knob && h.knob.set) { drag.knob = h.knob; drag.v0 = h.knob.get(); }
});
canvas.addEventListener('pointermove', (e) => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pointers.size === 2) { const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y); G.zoom(pinch.d / d); pinch.d = d; return; }
  if (!drag) { const p = G.pick(e.clientX, e.clientY), h = p && M.hitAt(p); canvas.style.cursor = h ? 'pointer' : 'grab'; canvas.title = h ? h.tip || '' : ''; return; }
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 5) drag.moved = true;
  if (drag.knob) { if (drag.moved) drag.knob.set(Math.max(0, Math.min(1, drag.v0 - dy / 150 + dx / 300))); return; }
  if (drag.moved) { const mx = e.clientX - drag.lx, my = e.clientY - drag.ly; if (drag.pan) G.pan(mx, my); else G.orbit(mx, my); canvas.style.cursor = 'grabbing'; syncUI(); }
  drag.lx = e.clientX; drag.ly = e.clientY;
});
function endPointer(e) {
  pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null;
  if (drag && !drag.moved && drag.hit) drag.hit.fn({ shiftKey: drag.shift });
  if (drag && drag.hit && drag.hit.up) drag.hit.up();
  drag = null;
}
canvas.addEventListener('pointerup', endPointer); canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); G.zoom(Math.exp(e.deltaY * 0.0012)); syncUI(); }, { passive: false });
canvas.addEventListener('dblclick', (e) => { const p = G.pick(e.clientX, e.clientY); if (p && M.hitAt(p)) return; G.setView('front'); syncUI(); });

// ------------------------------------------------------------------ keys
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
  speaker.start();
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); M.S.mode === 'run' ? M.doStop() : M.doStart(); }
  else if (k === 'l') M.doLoad(); else if (k === 't') { if (!e.repeat) M.lampTest(true); } else if (k === 'w') M.doWait();
  else if (k === 's') M.singleStep(); else if (k === 'b') M.burst(); else if (k === 'p') M.nextPattern(); else if (k === 'c') M.nextFilter();
  else if (k === 'o') M.setPower(!M.S.power); else if (k === 'r') ACT.restart(); else if (k === 'v') ACT.record(); else if (k === 'm') ACT.sound();
  else if (k === 'h') ACT.bar(); else if (k === 'i' || k === '?') ACT.info();
  else if (k >= '1' && k <= '4') G.setView(G.VIEWS[+k - 1]);
  else if (k === 'f') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); }
  else if (k === 'arrowup') M.setNorm('speed', M.norm('speed') + 0.05); else if (k === 'arrowdown') M.setNorm('speed', M.norm('speed') - 0.05);
  else if (k === 'arrowright') M.rampTo('activity', M.rampTarget('activity') + 0.1); else if (k === 'arrowleft') M.rampTo('activity', M.rampTarget('activity') - 0.1);
  else if (k === ']') M.rampTo('tempo', M.rampTarget('tempo') + 0.1); else if (k === '[') M.rampTo('tempo', M.rampTarget('tempo') - 0.1);
  else if (k === 'x') ACT.halt();
  else return;
  syncUI();
});
addEventListener('keyup', (e) => { if (e.key.toLowerCase() === 't') M.lampTest(false); });

// ------------------------------------------------------------------ MIDI (the CT45 layer)
const midi = { hub: null, status: 'MIDI off', order: new Map() };
const KNOB_PARAMS = ['tempo', 'activity', 'speed', 'bright', 'glow', 'density', 'halo', 'volume', 'orbit'];
const KNOB_NAMES = { orbit: 'Camera angle' };
const BUTTON_ACTIONS = [['Halt / go on', () => M.halt()], ['Start / stop', () => (M.S.mode === 'run' ? M.doStop() : M.doStart())], ['Load (IPL)', M.doLoad], ['Lamp test (hold)', () => M.lampTest(true)], ['System reset', M.systemReset],
  ['Next pattern', M.nextPattern], ['Next filter', M.nextFilter], ['Burst', () => M.burst()], ['Wait', M.doWait],
  ['Record', ACT.record], ['Next view', () => G.setView(G.VIEWS[(G.VIEWS.indexOf(G.viewName) + 1) % G.VIEWS.length])], ['Sound on/off', ACT.sound], ['Reset', ACT.restart]];
$('midiHelp').innerHTML = `Knobs, encoders, faders (in the order the device lists them): ${KNOB_PARAMS.map(k => KNOB_NAMES[k] || M.NAMES[k]).join(', ')}, then round again.<br>
  Pads: a burst of light in one panel section each. Keys: a sweep along one lamp row (the note picks the row, velocity the brightness).<br>
  Buttons, in order: ${BUTTON_ACTIONS.map(a => a[0]).join(', ')}.`;
function ctlIndex(dev, ctl, types) {
  const key = dev.id + '|' + types.join(',');
  let list = midi.order.get(key);
  if (!list || !list.includes(ctl)) { list = (dev.profile.controls || []).filter(c => types.includes(c.type) && !c.parent).map(c => c.id); if (!list.includes(ctl)) list.push(ctl); midi.order.set(key, list); }
  return list.indexOf(ctl);
}
function setKnob(k, v) {
  v = Math.max(0, Math.min(1, v));
  if (k === 'orbit') { G.orbit(-(v - getKnob('orbit')) * 2.2 / 0.005, 0); return; }
  M.setNorm(k, v);
}
const getKnob = (k) => (k === 'orbit' ? G.goal.az / 2.2 + 0.5 : M.norm(k));
function onMidi(e) {
  const d = e.device;
  speaker.start();
  if (['encoder', 'knob', 'fader', 'bender'].includes(e.type)) {
    const k = KNOB_PARAMS[ctlIndex(d, e.control, ['encoder', 'knob', 'fader', 'bender']) % KNOB_PARAMS.length];
    if (e.type === 'encoder' && e.delta !== undefined) setKnob(k, getKnob(k) + e.delta * 0.02);
    else if (e.type === 'bender') setKnob(k, (e.value + 1) / 2);
    else setKnob(k, e.value);
  } else if (e.type === 'key') {
    if (e.action === 'press') M.flashRow((e.note || 0) * 7, 0.6 + (e.velocity || 0.8) * 0.5);
  } else if (e.type === 'pad') {
    const secs = M.sections.filter(s => !s.blank && s.id !== 'D').map(s => s.id), i = ctlIndex(d, e.control, ['pad']);
    if (e.action === 'press') { M.burst(secs[i % secs.length], 0.6 + (e.velocity || 0.8) * 0.5); try { d.setLight(e.control, '#ffb030'); } catch (_) { /* */ } }
    else if (e.action === 'release') { try { d.setLight(e.control, 0); } catch (_) { /* */ } }
  } else if (e.type === 'button') {
    const a = BUTTON_ACTIONS[ctlIndex(d, e.control, ['button']) % BUTTON_ACTIONS.length];
    if (e.action === 'press') a[1](); else if (e.action === 'release' && a[0].startsWith('Lamp test')) M.lampTest(false);
  }
  syncUI();
}
async function startMidi() {
  if (!window.CT45 || !navigator.requestMIDIAccess) { midi.status = 'No Web MIDI in this browser (use Chrome or Edge)'; syncUI(); return; }
  makeHub();
  try { const r = await midi.hub.start(); midi.status = r.ok ? ('MIDI on: ' + (midiNames() || 'no devices yet, plug one in')) : ('MIDI: ' + r.error); }
  catch (err) { midi.status = 'MIDI: ' + err.message; }
  syncUI();
}
function makeHub() {
  if (!midi.hub) { midi.hub = new CT45.MidiHub(); midi.hub.on('input', onMidi);
    midi.hub.on('connect', () => { midi.status = 'MIDI: ' + midiNames(); syncUI(); }); midi.hub.on('disconnect', () => { midi.status = 'MIDI: ' + (midiNames() || 'no devices'); syncUI(); }); }
  return midi.hub;
}
function midiNames() { try { return [...midi.hub.devices.values()].map(d => d.name).join(', '); } catch (_) { return ''; } }

// ------------------------------------------------------------------ the frame loop
const perf = { fps: 0, acc: 0, n: 0 };
let lastTick = 0, wasPower = M.S.power;
let rampWas = false, rampSync = 0;
function syncUIthrottled() { const now = performance.now(); if (now - rampSync > 100 || !rampWas) { rampSync = now; syncUI(); } }
function frame(dt) {
  M.events.length = 0;
  M.step(dt);
  if (M.S.power !== wasPower) { wasPower = M.S.power; synth.setPower(wasPower); }
  synth.push(M.events);
  G.render(dt);
  if (M.ramps.length || rampWas) { rampWas = M.ramps.length > 0; syncUIthrottled(); }   // A5: the ramp readouts move while a ramp runs
}
function tick(now) {
  requestAnimationFrame(tick);
  if (S.recording && take) {
    if (now - lastTick < 1000 / FPS - 2) return;
    if (take.busy()) return;
    lastTick = now;
    frame(1 / FPS);
    const audio = synth.render(take.samplesForNextFrame());
    take.add(audio); speaker.feed(audio);
    $('recTime').textContent = `${Math.floor(take.seconds / 60)}:${String(Math.floor(take.seconds) % 60).padStart(2, '0')}`;
  } else {
    const dt = lastTick ? Math.min(0.1, Math.max(0.001, (now - lastTick) / 1000)) : 1 / 60;
    lastTick = now; frame(dt);
  }
  perf.acc += 1; if (now - perf.n > 500) { perf.fps = perf.acc * 1000 / (now - perf.n || 1); perf.acc = 0; perf.n = now;
    if (document.body.classList.contains('info')) $('hud').textContent = `${LABEL}  ·  ${M.S.power ? M.S.mode.toUpperCase() : 'POWER OFF'}  ·  ${M.PATTERN_NAMES[M.st.pattern]}  ·  ${M.FILTER_NAMES[M.st.filter]}  ·  ${M.P.speed.toFixed(1)} Hz\n${perf.fps.toFixed(0)} fps · ${canvas.width}×${canvas.height} px · ${M.lamps.length} lamps in ${M.blocks.length} boxes (${M.blocks.filter(b => b.state === 2).length} live, ${M.blocks.filter(b => b.state === 1).length} frozen)${M.S.halt ? ' · HALTED' : ''} · tempo ×${M.P.tempo.toFixed(2)} · filters ${Math.round(M.filterShare.clear * 100)}/${Math.round(M.filterShare.red * 100)}/${Math.round(M.filterShare.amber * 100)} · ${G.renderer.info.render.calls} draws\n${midi.status}`; }
}
// the sound starts with the first click or key (browsers do not allow it before)
document.addEventListener('visibilitychange', () => { if (document.hidden && !S.recording) speaker.suspend(); else if (!document.hidden && speaker.ctx) speaker.start(); });

// ------------------------------------------------------------------ start
if (innerWidth < 760 || qs.get('bar') === '0') document.body.classList.add('nobar');
if (qs.get('info') === '1') document.body.classList.add('info');
fit(); syncUI();
if (qs.get('midi') !== '0') startMidi();
requestAnimationFrame(tick);
window.CT71 = { M, G, S, synth, speaker, act: ACT, syncUI, makeHub, savePicture, get take() { return take; }, get lastMovie() { return lastMovie; }, get recReady() { return recReady; }, frame };
})();
