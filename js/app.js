// Pad16 Mini — lógica de la aplicación
import { SOUNDS, renderAll } from './sounds.js';

const VERSION = '1.0.0';

/* =====================================================================
   Datos: colores, divisiones de Note Repeat y presets de fábrica
   ===================================================================== */
const COLORS = ['#c77dff', '#2ff3f0', '#ffd166', '#7b7bff', '#ff5d73', '#5dff9b', '#ff8fd8', '#ff9f43', '#e8f1ff'];
const [V, C, A, BL, R, G, PK, O, W] = COLORS.map((_, i) => i);

const RATES = [
  { l: '1/4', s: 1 }, { l: '1/8', s: 2 }, { l: '1/8T', s: 3 },
  { l: '1/16', s: 4 }, { l: '1/16T', s: 6 }, { l: '1/32', s: 8 }
];
const SWING_MIN = 50, SWING_MAX = 75, SWING_STEP = 5;
const BANK_MIN = -2, BANK_MAX = 2;

// pad(sonido, color, afinación en semitonos)
const pad = (s, c, t = 0) => ({ s, c, t, v: 1, pan: 0, m: 'one' });

// Orden: índice 0 = PAD 1 (abajo izquierda) … índice 15 = PAD 16 (arriba derecha)
const KITS = [
  { name: 'DRUM RACK', pads: [
    pad('kick_punch', C), pad('snare', A), pad('clap', A), pad('rim', C),
    pad('hh_c', BL), pad('hh_p', A), pad('hh_o', A), pad('tom_l', BL),
    pad('tom_m', A), pad('tom_h', A), pad('crash', A), pad('ride', A),
    pad('bass', V, 0), pad('bass', V, 3), pad('bass', V, 7), pad('stab_min', C)
  ] },
  { name: 'FPC 808', pads: [
    pad('kick_808', R), pad('snare_808', O), pad('clap_808', O), pad('rim', R),
    pad('hh_c808', O), pad('hh_o808', O), pad('tom808_l', R), pad('tom808_h', R),
    pad('cowbell', PK), pad('clave', PK), pad('conga_l', PK), pad('conga_h', PK),
    pad('bass', V, 0), pad('bass', V, 5), pad('bass', V, 7), pad('bass', V, 10)
  ] },
  { name: 'GARAGE KIT', pads: [
    pad('kick_ac', G), pad('snare_ac', G), pad('rim', G), pad('clap', G),
    pad('hh_c', C), pad('hh_p', C), pad('hh_o', C), pad('crash', C),
    pad('tom_l', A), pad('tom_m', A), pad('tom_h', A), pad('tamb', A),
    pad('stab_maj', PK), pad('keys', PK), pad('pluck', BL), pad('bell', BL)
  ] },
  { name: 'CONTROL', pads: [
    pad('kick_hard', C), pad('snare', A), pad('clap', A), pad('hh_c', C),
    pad('hh_o', BL), pad('tom_m', A), pad('shaker', A), pad('zap', BL),
    pad('ctl_nr', W), pad('ctl_rate_d', W), pad('ctl_rate_u', W), pad('ctl_sw_d', W),
    pad('ctl_sw_u', W), pad('ctl_bank_d', W), pad('ctl_bank_u', W), pad('ctl_latch', W)
  ] }
];

/* =====================================================================
   Estado persistente
   ===================================================================== */
const STORE = 'pad16mini.v1';
const defaults = () => ({
  presets: KITS.map(k => k.pads.map(p => ({ ...p }))),
  cur: 0, bpm: 120, rate: 3, swing: 50, bank: 0,
  latch: false, velMode: 'pos', fixedVel: 110, metro: false, names: true, master: 0.9
});
function load() {
  const d = defaults();
  try {
    const o = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (o && Array.isArray(o.presets) && o.presets.length === 4 && o.presets.every(p => p.length === 16)) {
      o.presets = o.presets.map(pp => pp.map(p => (SOUNDS[p.s] ? { ...pad('kick_punch', 0), ...p } : { ...pad('kick_punch', 0) })));
      return { ...d, ...o };
    }
  } catch (e) { /* almacenamiento no disponible */ }
  return d;
}
let S = load();
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) {} }, 250);
}

// Estado volátil
const rt = {
  powered: false, nr: false, edit: false,
  shiftHeld: false, shiftSticky: false, shiftUsed: false,
  taps: []
};

/* =====================================================================
   Audio
   ===================================================================== */
let ctx = null, master = null, buffers = null;
const voices = new Set();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function ensureCtx() {
  if (!ctx) {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {} // suena con el interruptor de silencio del iPhone
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -8; comp.knee.value = 6; comp.ratio.value = 10;
    comp.attack.value = 0.002; comp.release.value = 0.12;
    master = ctx.createGain(); master.gain.value = S.master;
    master.connect(comp); comp.connect(ctx.destination);
    // desbloqueo en iOS: buffer silencioso dentro del gesto
    const b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource();
    s.buffer = b; s.connect(ctx.destination); s.start(0);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

function stopVoice(v, t, fade = 0.05) {
  if (v.stopped) return;
  v.stopped = true;
  t = Math.max(t ?? ctx.currentTime, ctx.currentTime);
  try {
    v.g.gain.setTargetAtTime(0, t, fade / 4);
    v.src.stop(t + fade + 0.03);
  } catch (e) {}
}

function trigger(i, vel, when = 0) {
  if (!ctx || !buffers) return null;
  const p = S.presets[S.cur][i], def = SOUNDS[p.s];
  if (!def || def.ctl) return null;
  const buf = buffers[p.s];
  if (!buf) return null;
  const t = Math.max(when, ctx.currentTime);

  if (def.choke) for (const v of voices) if (v.choke === def.choke) stopVoice(v, t, 0.015);
  if (voices.size > 40) { const first = voices.values().next().value; stopVoice(first); voices.delete(first); }

  const src = ctx.createBufferSource();
  src.buffer = buf;
  const semis = clamp(p.t + S.bank * 12, -36, 36);
  src.playbackRate.value = Math.pow(2, semis / 12);
  const g = ctx.createGain();
  const amp = Math.pow(clamp(vel, 1, 127) / 127, 1.6) * p.v;
  g.gain.setValueAtTime(amp, t);
  src.connect(g);
  let out = g;
  if (ctx.createStereoPanner && p.pan) { const pn = ctx.createStereoPanner(); pn.pan.value = p.pan; g.connect(pn); out = pn; }
  out.connect(master);

  const v = { src, g, pad: i, choke: def.choke, lfo: null, stopped: false };
  // Aftertouch → vibrato en sonidos melódicos
  if (def.mel && src.detune) {
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 5.5; lg.gain.value = 0;
    lfo.connect(lg); lg.connect(src.detune);
    lfo.start(t); lfo.stop(t + buf.duration / src.playbackRate.value + 0.1);
    v.lfo = lg;
  }
  src.onended = () => { voices.delete(v); try { out.disconnect(); g.disconnect(); } catch (e) {} };
  src.start(t);
  voices.add(v);
  return v;
}

function playTick(accent, t) {
  if (!buffers) return;
  const src = ctx.createBufferSource(), g = ctx.createGain();
  src.buffer = buffers[accent ? '_tick_hi' : '_tick_lo'];
  g.gain.value = accent ? 0.35 : 0.22;
  src.connect(g); g.connect(master); src.start(t);
}

/* =====================================================================
   Note Repeat + metrónomo (reloj interno con planificación anticipada)
   ===================================================================== */
let t0 = 0;           // origen de la rejilla
let metroBeat = 0;
const repeating = new Map(); // pad -> { vel, at, k }
const latched = new Set();

const stepDur = () => 60 / S.bpm / RATES[S.rate].s;
function stepTime(k) {
  const d = stepDur();
  return t0 + k * d + (k % 2 === 1 ? ((S.swing - 50) / 50) * d : 0);
}
function reanchor() {
  if (!ctx) return;
  t0 = ctx.currentTime + 0.02;
  for (const r of repeating.values()) r.k = 1;
  metroBeat = 1;
}
function startRepeat(i, vel) {
  const now = ctx.currentTime;
  const d = stepDur();
  let k = Math.floor((now - t0) / d) + 1;
  while (stepTime(k) - now < d * 0.35) k++;
  const existing = repeating.get(i);
  if (existing) { existing.vel = vel; return; }
  repeating.set(i, { vel, at: 0, k });
  trigger(i, vel);
  flash(i, vel);
}
function stopRepeat(i) { repeating.delete(i); latched.delete(i); refreshPadStates(); }
function clearRepeats() { repeating.clear(); latched.clear(); refreshPadStates(); }

function schedulerTick() {
  if (!ctx || !rt.powered || ctx.state !== 'running') return;
  const now = ctx.currentTime, ahead = now + 0.12;
  for (const [i, r] of repeating) {
    let t;
    while ((t = stepTime(r.k)) < ahead) {
      if (t >= now - 0.005) {
        const vel = clamp(Math.round(r.vel + r.at * 60), 1, 127);
        trigger(i, vel, t);
        scheduleFlash(i, vel, t);
      }
      r.k++;
    }
  }
  if (S.metro) {
    const beat = 60 / S.bpm;
    let t;
    while ((t = t0 + metroBeat * beat) < ahead) {
      if (t >= now - 0.005) playTick(metroBeat % 4 === 0, t);
      metroBeat++;
    }
  }
}
setInterval(schedulerTick, 20);

/* =====================================================================
   Interfaz
   ===================================================================== */
const $ = s => document.querySelector(s);
const app = $('#app'), grid = $('#grid');
const padEls = [];

function buildGrid() {
  grid.innerHTML = '';
  // filas de arriba a abajo: 13-16, 9-12, 5-8, 1-4
  for (let row = 3; row >= 0; row--) {
    for (let col = 0; col < 4; col++) {
      const i = row * 4 + col;
      const el = document.createElement('div');
      el.className = 'pad';
      el.setAttribute('role', 'button');
      el.dataset.i = i;
      el.innerHTML = `<span class="glow"></span><span class="lbl">${i >= 12 ? `<i>◦ PRESETS ${i - 11}</i>` : ''}PAD ${i + 1}</span><span class="snd"></span>`;
      if (i >= 12) el.classList.add('preset-slot');
      bindPad(el, i);
      grid.appendChild(el);
      padEls[i] = el;
    }
  }
}

function renderPads() {
  const pr = S.presets[S.cur];
  pr.forEach((p, i) => {
    const el = padEls[i], def = SOUNDS[p.s] || {};
    el.style.setProperty('--c', COLORS[p.c] || COLORS[2]);
    el.querySelector('.snd').textContent = def.n || '—';
    el.classList.toggle('ctlpad', !!def.ctl);
    el.classList.toggle('cur', i - 12 === S.cur);
    el.setAttribute('aria-label', `Pad ${i + 1}: ${def.n || ''}`);
  });
  refreshPadStates();
}

function refreshPadStates() {
  const pr = S.presets[S.cur];
  pr.forEach((p, i) => {
    const el = padEls[i], def = SOUNDS[p.s] || {};
    if (def.ctl) el.classList.toggle('active', (def.ctl === 'nr' && rt.nr) || (def.ctl === 'latch' && S.latch));
    el.classList.toggle('latched', latched.has(i));
  });
}

function flash(i, vel) {
  const el = padEls[i];
  if (!el) return;
  const o = 0.35 + 0.65 * (vel / 127);
  el.querySelector('.glow').animate([{ opacity: o }, { opacity: 0 }], { duration: 240, easing: 'cubic-bezier(.2,.7,.3,1)' });
}
function scheduleFlash(i, vel, t) {
  const ms = Math.max(0, (t - ctx.currentTime) * 1000);
  setTimeout(() => flash(i, vel), ms);
}

function renderStatus() {
  $('#lcdPreset').textContent = `P${S.cur + 1} ${KITS[S.cur].name}`;
  $('#lcdBpm').textContent = `♩${Math.round(S.bpm)}`;
  $('#lcdBank').textContent = `BANK ${S.bank > 0 ? '+' : ''}${S.bank}`;
  $('#lcdRate').textContent = RATES[S.rate].l;
  $('#lcdSwing').textContent = `SW ${S.swing}%`;
  $('#lcdNr').classList.toggle('on', rt.nr);
  $('#lcdLatch').classList.toggle('on', S.latch);
  $('#nrBtn').classList.toggle('on', rt.nr);
  $('#latchBtn').classList.toggle('on', S.latch);
  $('#editBtn').classList.toggle('on', rt.edit);
  $('#shiftBtn').classList.toggle('on', shiftActive());
  app.classList.toggle('shift', shiftActive());
  app.classList.toggle('editing', rt.edit);
  app.classList.toggle('nonames', !S.names);
  document.querySelectorAll('.preset').forEach((b, k) => {
    b.classList.toggle('cur', k === S.cur);
    b.style.setProperty('--pc', COLORS[KITS[k].pads[0].c]);
  });
  refreshPadStates();
}

let msgTimer;
function lcdMsg(text) {
  const m = $('#lcdMsg');
  m.textContent = text;
  m.classList.add('show');
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => m.classList.remove('show'), 900);
}

function buildPresetChips() {
  const nav = $('#presets');
  KITS.forEach((k, n) => {
    const b = document.createElement('button');
    b.className = 'preset';
    b.innerHTML = `<i></i>PRESET ${n + 1}`;
    b.addEventListener('click', () => selectPreset(n));
    nav.appendChild(b);
  });
}

/* ---------- acciones ---------- */
function selectPreset(n) {
  if (n === S.cur) { lcdMsg(`PRESET ${n + 1}`); return; }
  clearRepeats();
  for (const v of voices) stopVoice(v);
  S.cur = n; save();
  renderPads(); renderStatus();
  lcdMsg(`PRESET ${n + 1} · ${KITS[n].name}`);
}

function doControl(act) {
  switch (act) {
    case 'nr':
      rt.nr = !rt.nr;
      if (rt.nr) {
        if (ctx) reanchor();
        // los pads que ya se mantienen pulsados empiezan a repetir
        for (const h of held.values()) if (!h.ctl) startRepeat(h.i, h.vel);
      } else clearRepeats();
      lcdMsg(rt.nr ? `NOTE REPEAT ${RATES[S.rate].l}` : 'NOTE REPEAT OFF');
      break;
    case 'latch':
      S.latch = !S.latch;
      if (!S.latch) {
        for (const i of [...latched]) if (!isHeld(i)) repeating.delete(i);
        latched.clear();
      }
      lcdMsg(S.latch ? 'LATCH ON' : 'LATCH OFF');
      break;
    case 'rate-': case 'rate+':
      S.rate = clamp(S.rate + (act === 'rate+' ? 1 : -1), 0, RATES.length - 1);
      reanchor(); lcdMsg(`RATE ${RATES[S.rate].l}`);
      break;
    case 'swing-': case 'swing+':
      S.swing = clamp(S.swing + (act === 'swing+' ? SWING_STEP : -SWING_STEP), SWING_MIN, SWING_MAX);
      lcdMsg(`SWING ${S.swing}%`);
      break;
    case 'bank-': case 'bank+':
      S.bank = clamp(S.bank + (act === 'bank+' ? 1 : -1), BANK_MIN, BANK_MAX);
      lcdMsg(`PAD BANK ${S.bank > 0 ? '+' : ''}${S.bank} OCT`);
      break;
  }
  save(); renderStatus();
}

function setBpm(b) {
  S.bpm = clamp(Math.round(b), 40, 240);
  reanchor(); save(); renderStatus();
}
function tapTempo() {
  const now = performance.now();
  rt.taps = rt.taps.filter(t => now - t < 2000);
  rt.taps.push(now);
  if (rt.taps.length >= 2) {
    const iv = [];
    for (let k = 1; k < rt.taps.length; k++) iv.push(rt.taps[k] - rt.taps[k - 1]);
    const recent = iv.slice(-4), avg = recent.reduce((a, b) => a + b, 0) / recent.length;
    setBpm(60000 / avg);
  }
  if (rt.taps.length > 6) rt.taps.shift();
  lcdMsg(`TAP ♩${Math.round(S.bpm)}`);
}

/* ---------- SHIFT ---------- */
const shiftActive = () => rt.shiftHeld || rt.shiftSticky;
function bindShift() {
  const b = $('#shiftBtn');
  b.addEventListener('pointerdown', e => {
    e.preventDefault();
    rt.shiftHeld = true; rt.shiftUsed = false;
    renderStatus();
  });
  const up = () => {
    if (!rt.shiftHeld) return;
    rt.shiftHeld = false;
    if (!rt.shiftUsed) rt.shiftSticky = !rt.shiftSticky; // toque corto: SHIFT fijo para la siguiente acción
    renderStatus();
  };
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
  b.addEventListener('pointerleave', up);
}

/* ---------- Pads: toque, velocidad y aftertouch ---------- */
const held = new Map(); // pointerId -> { i, y0, vel, voice, ctl, skip }
const isHeld = i => [...held.values()].some(h => h.i === i && !h.skip);

function velocityFrom(e, el) {
  if (S.velMode === 'fixed') return S.fixedVel;
  if (S.velMode === 'human') return clamp(Math.round(S.fixedVel + (Math.random() * 2 - 1) * 14), 1, 127);
  // posición: centro del pad = fuerte, bordes = suave
  const r = el.getBoundingClientRect();
  const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
  const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
  const dist = clamp(Math.hypot(dx, dy) / 1.15, 0, 1);
  return clamp(Math.round(127 - dist * 85), 20, 127);
}

function bindPad(el, i) {
  el.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (!rt.powered) return;
    try { el.setPointerCapture(e.pointerId); } catch (err) {}
    ensureCtx();
    padDown(i, e, el);
  });
  el.addEventListener('pointermove', e => {
    const h = held.get(e.pointerId);
    if (!h || h.skip) return;
    // Aftertouch: deslizar el dedo hacia arriba mientras se mantiene el pad
    const at = clamp((h.y0 - e.clientY) / 70, 0, 1);
    h.at = at;
    const r = repeating.get(h.i);
    if (r) r.at = at;
    if (h.voice && h.voice.lfo && ctx) h.voice.lfo.gain.setTargetAtTime(at * 45, ctx.currentTime, 0.03);
    el.style.filter = at > 0 ? `brightness(${1.12 + at * 0.4}) saturate(1.2)` : '';
  });
  const up = e => {
    const h = held.get(e.pointerId);
    if (!h) return;
    held.delete(e.pointerId);
    el.style.filter = '';
    if (!isHeld(i)) el.classList.remove('down');
    if (h.skip || h.ctl) return;
    const p = S.presets[S.cur][i];
    if (p.m === 'gate' && h.voice) stopVoice(h.voice, undefined, 0.08);
    if (repeating.has(i) && !isHeld(i)) {
      if (S.latch && rt.nr) { latched.add(i); refreshPadStates(); }
      else repeating.delete(i);
    }
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
}

function padDown(i, e, el) {
  const p = S.presets[S.cur][i], def = SOUNDS[p.s] || {};
  const vel = velocityFrom(e, el);

  // SHIFT + PAD 13-16 → seleccionar preset (como mantener el pad al encender el hardware)
  if (shiftActive()) {
    rt.shiftUsed = true;
    if (i >= 12) selectPreset(i - 12);
    rt.shiftSticky = false;
    renderStatus();
    held.set(e.pointerId, { i, skip: true });
    return;
  }
  // Modo edición (equivalente a MIDI Suite)
  if (rt.edit) {
    held.set(e.pointerId, { i, skip: true });
    if (!def.ctl) { trigger(i, vel); flash(i, vel); }
    openPadEditor(i);
    return;
  }
  el.classList.add('down');
  // Pads de control
  if (def.ctl) {
    held.set(e.pointerId, { i, ctl: true });
    flash(i, 127);
    doControl(def.ctl);
    return;
  }
  // Note Repeat
  if (rt.nr) {
    if (latched.has(i) && !isHeld(i)) {          // tocar un pad enganchado lo libera
      stopRepeat(i);
      held.set(e.pointerId, { i, skip: true });
      return;
    }
    latched.delete(i);
    held.set(e.pointerId, { i, y0: e.clientY, vel, at: 0 });
    startRepeat(i, vel);
    refreshPadStates();
    return;
  }
  const voice = trigger(i, vel);
  flash(i, vel);
  held.set(e.pointerId, { i, y0: e.clientY, vel, at: 0, voice });
}

/* ---------- Botones de control ---------- */
function bindControls() {
  document.querySelectorAll('.ctl[data-act]').forEach(b => {
    b.addEventListener('pointerdown', e => { e.preventDefault(); ensureCtx(); doControl(b.dataset.act); });
  });
  $('#tapBtn').addEventListener('pointerdown', e => { e.preventDefault(); tapTempo(); });
  $('#editBtn').addEventListener('click', () => {
    rt.edit = !rt.edit;
    if (rt.edit) { rt.nr && doControl('nr'); lcdMsg('EDIT · TOCA UN PAD'); }
    renderStatus();
  });
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#powerBtn').addEventListener('click', () => (rt.powered ? powerOff() : powerOn()));
  bindShift();
}

/* =====================================================================
   Hoja inferior: editor de pad y ajustes
   ===================================================================== */
const sheet = $('#sheet'), sheetBody = $('#sheetBody');
let sheetOpenedAt = 0;
function openSheet(html, onMount) {
  sheetOpenedAt = performance.now();
  sheetBody.innerHTML = html;
  sheetBody.scrollTop = 0;
  sheet.classList.add('open');
  sheet.setAttribute('aria-hidden', 'false');
  onMount && onMount(sheetBody);
}
function closeSheet() { sheet.classList.remove('open'); sheet.setAttribute('aria-hidden', 'true'); }
// ignora el clic fantasma del mismo toque que abrió la hoja
sheet.addEventListener('click', e => { if (e.target === sheet && performance.now() - sheetOpenedAt > 450) closeSheet(); });

function soundOptions(sel) {
  const cats = {};
  Object.entries(SOUNDS).forEach(([id, d]) => { if (!d.hidden) (cats[d.cat] ||= []).push([id, d.n]); });
  return Object.entries(cats).map(([c, list]) =>
    `<optgroup label="${c}">${list.map(([id, n]) => `<option value="${id}"${id === sel ? ' selected' : ''}>${n}</option>`).join('')}</optgroup>`
  ).join('');
}

function openPadEditor(i) {
  const p = S.presets[S.cur][i];
  const fmtT = t => `${t > 0 ? '+' : ''}${t} st`;
  const fmtPan = v => (v === 0 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`);
  openSheet(`
    <h2><span class="sw" style="--c:${COLORS[p.c]}"></span>PAD ${i + 1} · PRESET ${S.cur + 1}</h2>
    <div class="row"><label>Sonido</label><select id="eSound">${soundOptions(p.s)}</select></div>
    <div class="row"><label>Color</label><div class="swatches" id="eColors">${COLORS.map((c, k) => `<button style="--c:${c}" data-k="${k}" class="${k === p.c ? 'on' : ''}" aria-label="Color ${k + 1}"></button>`).join('')}</div></div>
    <div class="row"><label>Afinación</label><input type="range" id="eTune" min="-24" max="24" step="1" value="${p.t}"><span class="val" id="eTuneV">${fmtT(p.t)}</span></div>
    <div class="row"><label>Volumen</label><input type="range" id="eVol" min="0" max="1.5" step="0.01" value="${p.v}"><span class="val" id="eVolV">${Math.round(p.v * 100)}%</span></div>
    <div class="row"><label>Panorama</label><input type="range" id="ePan" min="-1" max="1" step="0.05" value="${p.pan}"><span class="val" id="ePanV">${fmtPan(p.pan)}</span></div>
    <div class="row"><label>Modo</label><div class="seg" id="eMode">
      <button data-m="one" class="${p.m === 'one' ? 'on' : ''}">One-shot</button>
      <button data-m="gate" class="${p.m === 'gate' ? 'on' : ''}">Gate</button></div></div>
    <div class="btns">
      <button class="btn" id="eTest">▶ Probar</button>
      <button class="btn" id="eReset">Restablecer pad</button>
      <button class="btn primary" id="eDone">Listo</button>
    </div>`, body => {
    const commit = () => { save(); renderPads(); };
    body.querySelector('#eSound').addEventListener('change', e => { p.s = e.target.value; commit(); preview(); });
    body.querySelectorAll('#eColors button').forEach(b => b.addEventListener('click', () => {
      p.c = +b.dataset.k; commit();
      body.querySelectorAll('#eColors button').forEach(x => x.classList.toggle('on', x === b));
      body.querySelector('h2 .sw').style.setProperty('--c', COLORS[p.c]);
    }));
    const rng = (id, key, fmt) => {
      const inp = body.querySelector('#' + id), out = body.querySelector('#' + id + 'V');
      inp.addEventListener('input', () => { p[key] = +inp.value; out.textContent = fmt(p[key]); save(); });
      inp.addEventListener('change', preview);
    };
    rng('eTune', 't', fmtT);
    rng('eVol', 'v', v => `${Math.round(v * 100)}%`);
    rng('ePan', 'pan', fmtPan);
    body.querySelectorAll('#eMode button').forEach(b => b.addEventListener('click', () => {
      p.m = b.dataset.m; save();
      body.querySelectorAll('#eMode button').forEach(x => x.classList.toggle('on', x === b));
    }));
    function preview() { ensureCtx(); if (!SOUNDS[p.s].ctl) { trigger(i, 110); flash(i, 110); } }
    body.querySelector('#eTest').addEventListener('click', preview);
    body.querySelector('#eReset').addEventListener('click', () => {
      Object.assign(p, { ...KITS[S.cur].pads[i] }); commit(); openPadEditor(i);
    });
    body.querySelector('#eDone').addEventListener('click', closeSheet);
  });
}

function openSettings() {
  const velSeg = [['pos', 'Posición'], ['fixed', 'Fija'], ['human', 'Humanizada']];
  openSheet(`
    <h2>Ajustes</h2>
    <h3>Tempo</h3>
    <div class="row"><label>BPM</label><input type="range" id="sBpm" min="40" max="240" step="1" value="${S.bpm}"><span class="val" id="sBpmV">${S.bpm}</span></div>
    <div class="row"><label>Metrónomo</label><button class="toggle ${S.metro ? 'on' : ''}" id="sMetro" aria-label="Metrónomo"></button></div>
    <h3>Pads</h3>
    <div class="row"><label>Velocidad</label><div class="seg" id="sVel">${velSeg.map(([k, l]) => `<button data-v="${k}" class="${S.velMode === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="row" id="sFixRow"><label>Valor</label><input type="range" id="sFix" min="1" max="127" step="1" value="${S.fixedVel}"><span class="val" id="sFixV">${S.fixedVel}</span></div>
    <div class="row"><label>Nombres de sonido</label><button class="toggle ${S.names ? 'on' : ''}" id="sNames" aria-label="Nombres"></button></div>
    <div class="row"><label>Volumen general</label><input type="range" id="sMaster" min="0" max="1.2" step="0.01" value="${S.master}"><span class="val" id="sMasterV">${Math.round(S.master * 100)}%</span></div>
    <h3>Restablecer</h3>
    <div class="btns" style="margin-top:4px">
      <button class="btn danger" id="sResetP">Preset ${S.cur + 1} de fábrica</button>
      <button class="btn danger" id="sResetAll">Todo de fábrica</button>
    </div>
    <h3>Guía rápida</h3>
    <div class="help">
      <ul>
        <li><b>Pads</b>: sensibles a la velocidad. En modo <b>Posición</b>, el centro del pad suena más fuerte que los bordes.</li>
        <li><b>Aftertouch</b>: mantén un pad y desliza el dedo hacia arriba. Sube la intensidad del Note Repeat y añade vibrato a los sonidos melódicos.</li>
        <li><b>Presets</b>: mantén <b>SHIFT</b> y toca PAD 13–16 (o usa los botones PRESET). Un toque corto en SHIFT lo deja activo para la siguiente pulsación.</li>
        <li><b>Preset 4</b>: los PAD 9–16 son controles: Note Repeat, Rate −/+, Swing −/+, Pad Bank −/+ y Latch.</li>
        <li><b>Note Repeat</b>: mantén un pad para repetirlo al tempo. <b>Rate</b> cambia la división, <b>Swing</b> el balanceo y <b>Latch</b> deja la repetición enganchada (toca el pad de nuevo para soltarla).</li>
        <li><b>Pad Bank</b>: sube o baja una octava todos los pads.</li>
        <li><b>EDIT</b>: toca un pad para cambiar su sonido, color, afinación, volumen, panorama y modo.</li>
        <li><b>TAP</b>: toca al ritmo para fijar el tempo.</li>
      </ul>
      Si no oyes nada, sube el volumen del iPhone.
    </div>
    <p class="ver">Pad16 Mini v${VERSION} · funciona sin conexión</p>
  `, body => {
    const bpm = body.querySelector('#sBpm');
    bpm.addEventListener('input', () => { body.querySelector('#sBpmV').textContent = bpm.value; setBpm(+bpm.value); });
    const tg = (id, fn) => { const b = body.querySelector('#' + id); b.addEventListener('click', () => { b.classList.toggle('on', fn()); }); };
    tg('sMetro', () => { S.metro = !S.metro; if (S.metro) { ensureCtx(); reanchor(); metroBeat = 0; } save(); return S.metro; });
    tg('sNames', () => { S.names = !S.names; save(); renderStatus(); return S.names; });
    const fixRow = body.querySelector('#sFixRow');
    const syncFix = () => { fixRow.style.display = S.velMode === 'pos' ? 'none' : ''; };
    syncFix();
    body.querySelectorAll('#sVel button').forEach(b => b.addEventListener('click', () => {
      S.velMode = b.dataset.v; save(); syncFix();
      body.querySelectorAll('#sVel button').forEach(x => x.classList.toggle('on', x === b));
    }));
    const fix = body.querySelector('#sFix');
    fix.addEventListener('input', () => { S.fixedVel = +fix.value; body.querySelector('#sFixV').textContent = fix.value; save(); });
    const ms = body.querySelector('#sMaster');
    ms.addEventListener('input', () => {
      S.master = +ms.value; body.querySelector('#sMasterV').textContent = Math.round(S.master * 100) + '%';
      if (master) master.gain.setTargetAtTime(S.master, ctx.currentTime, 0.02);
      save();
    });
    // Confirmación con doble toque (sin diálogos del navegador)
    const armed = (id, action) => {
      const b = body.querySelector('#' + id); let t;
      b.addEventListener('click', () => {
        if (b.classList.contains('armed')) { clearTimeout(t); action(); closeSheet(); return; }
        const txt = b.textContent; b.classList.add('armed'); b.textContent = '¿Seguro? Toca otra vez';
        t = setTimeout(() => { b.classList.remove('armed'); b.textContent = txt; }, 2500);
      });
    };
    armed('sResetP', () => { S.presets[S.cur] = KITS[S.cur].pads.map(p => ({ ...p })); save(); renderPads(); lcdMsg('PRESET RESTABLECIDO'); });
    armed('sResetAll', () => {
      const keepPowered = rt.powered; clearRepeats(); S = defaults(); rt.nr = false; save();
      if (master) master.gain.value = S.master;
      renderPads(); renderStatus(); lcdMsg('VALORES DE FÁBRICA'); rt.powered = keepPowered;
    });
  });
}

/* =====================================================================
   Encendido / apagado
   ===================================================================== */
let wakeLock = null;
async function requestWakeLock() {
  try { if ('wakeLock' in navigator && rt.powered) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
}
function powerOn() {
  ensureCtx();
  rt.powered = true;
  app.classList.remove('off');
  $('#splash').classList.add('hide');
  reanchor(); metroBeat = 0;
  requestWakeLock();
  // animación de arranque: barrido de luces
  for (let i = 0; i < 16; i++) setTimeout(() => flash(i, 127), i * 28);
  renderStatus();
}
function powerOff() {
  clearRepeats();
  if (ctx) for (const v of voices) stopVoice(v);
  rt.powered = false; rt.nr = false; rt.edit = false;
  app.classList.add('off');
  try { wakeLock && wakeLock.release(); } catch (e) {}
  wakeLock = null;
  closeSheet(); renderStatus();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearRepeats();
    if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
  } else if (rt.powered) {
    if (ctx) ctx.resume().catch(() => {});
    requestWakeLock();
  }
});

/* =====================================================================
   Bloqueo de gestos del navegador: sin zoom, sin menú contextual,
   sin lupa/selección, sin rebote de scroll. La app nunca usa vibración.
   ===================================================================== */
['gesturestart', 'gesturechange', 'gestureend', 'dblclick', 'contextmenu', 'selectstart', 'dragstart']
  .forEach(ev => document.addEventListener(ev, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => {
  if (!e.target.closest('.scroll')) e.preventDefault();
}, { passive: false });
document.addEventListener('touchstart', e => {
  if (e.touches.length > 1 && !e.target.closest('.pad, .ctl, .scroll')) e.preventDefault();
}, { passive: false });

/* =====================================================================
   Arranque
   ===================================================================== */
buildGrid();
buildPresetChips();
bindControls();
renderPads();
renderStatus();

const isStandalone = window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (isIOS && !isStandalone) $('#installHint').hidden = false;

renderAll(p => { $('#splashMsg').textContent = `Cargando sonidos… ${Math.round(p * 100)}%`; })
  .then(b => {
    buffers = b;
    const btn = $('#splashBtn');
    btn.disabled = false;
    $('#splashMsg').textContent = 'Toca para encender';
    btn.addEventListener('click', powerOn);
  })
  .catch(err => {
    console.error(err);
    $('#splashMsg').textContent = 'Este navegador no admite Web Audio.';
  });

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
