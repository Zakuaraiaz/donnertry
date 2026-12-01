// Pad16 Mini — motor de síntesis de sonidos (100 % offline, sin samples externos).
// Cada sonido se renderiza una sola vez con OfflineAudioContext a un AudioBuffer
// para que el disparo sea instantáneo y con latencia mínima.

const SR = 44100;

/* ---------- utilidades ---------- */
function noiseSrc(ctx, dur) {
  const len = Math.max(1, Math.ceil(ctx.sampleRate * dur));
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource();
  s.buffer = b;
  return s;
}
function envGain(ctx, t0, attack, peak, decay) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + Math.max(attack, 0.0005));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  return g;
}
function filt(ctx, type, freq, Q = 0.7) {
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = Q;
  return f;
}
function shaper(ctx, amount) {
  const ws = ctx.createWaveShaper();
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * amount) / Math.tanh(amount); }
  ws.curve = c;
  return ws;
}
function osc(ctx, type, f) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; return o; }
// Banco metálico tipo TR-808 (6 cuadradas inarmónicas)
function metallic(ctx, out, dur, mult = 1) {
  [205.3, 304.4, 369.6, 522.7, 540, 800].forEach(f => {
    const o = osc(ctx, 'square', f * mult);
    o.connect(out); o.start(0); o.stop(dur);
  });
}

/* ---------- generadores ---------- */
const B = {
  kick: {
    dur: p => p.decay + 0.1,
    build(ctx, out, p) {
      const o = osc(ctx, 'sine', p.f0);
      o.frequency.setValueAtTime(p.f0, 0);
      o.frequency.exponentialRampToValueAtTime(p.f1, p.sweep);
      const g = envGain(ctx, 0, 0.002, 1, p.decay);
      let node = o;
      if (p.drive) { const ws = shaper(ctx, p.drive); o.connect(ws); node = ws; }
      node.connect(g); g.connect(out);
      o.start(0); o.stop(p.decay + 0.1);
      if (p.click) {
        const n = noiseSrc(ctx, 0.03), hp = filt(ctx, 'highpass', 2500);
        const cg = envGain(ctx, 0, 0.0005, p.click, 0.012);
        n.connect(hp); hp.connect(cg); cg.connect(out); n.start(0);
      }
      if (p.thump) {
        const n = noiseSrc(ctx, 0.12), lp = filt(ctx, 'lowpass', 400);
        const tg = envGain(ctx, 0, 0.001, 0.6 * p.thump, 0.08);
        n.connect(lp); lp.connect(tg); tg.connect(out); n.start(0);
      }
    }
  },
  snare: {
    dur: p => Math.max(p.toneDecay, p.noiseDecay) + 0.1,
    build(ctx, out, p) {
      [p.tone, p.tone2].filter(Boolean).forEach((f, i) => {
        const o = osc(ctx, i ? 'sine' : 'triangle', f * 1.3);
        o.frequency.setValueAtTime(f * 1.3, 0);
        o.frequency.exponentialRampToValueAtTime(f, 0.03);
        const g = envGain(ctx, 0, 0.001, p.toneLevel * (i ? 0.5 : 1), p.toneDecay);
        o.connect(g); g.connect(out); o.start(0); o.stop(p.toneDecay + 0.05);
      });
      const n = noiseSrc(ctx, p.noiseDecay + 0.05);
      const hp = filt(ctx, 'highpass', p.hp), lp = filt(ctx, 'lowpass', 11000);
      const g = envGain(ctx, 0, 0.001, p.noiseLevel, p.noiseDecay);
      n.connect(hp); hp.connect(lp); lp.connect(g); g.connect(out); n.start(0);
    }
  },
  clap: {
    dur: p => p.decay + 0.1,
    build(ctx, out, p) {
      const n = noiseSrc(ctx, p.decay + 0.1);
      const bp = filt(ctx, 'bandpass', p.freq, 1.1), hp = filt(ctx, 'highpass', 700);
      const g = ctx.createGain();
      const gg = g.gain;
      gg.setValueAtTime(0.0001, 0);
      [0, 0.011, 0.022].forEach(t => {
        gg.setValueAtTime(1, t);
        gg.exponentialRampToValueAtTime(0.12, t + 0.009);
      });
      gg.setValueAtTime(0.9, 0.031);
      gg.exponentialRampToValueAtTime(0.0001, 0.031 + p.decay);
      n.connect(bp); bp.connect(hp); hp.connect(g); g.connect(out); n.start(0);
    }
  },
  hat: {
    dur: p => p.decay + 0.08,
    build(ctx, out, p) {
      const bp = filt(ctx, 'bandpass', 10000, 0.8), hp = filt(ctx, 'highpass', p.hp);
      const g = envGain(ctx, 0, 0.001, p.level || 1, p.decay);
      metallic(ctx, bp, p.decay + 0.08, p.mult || 1);
      const n = noiseSrc(ctx, p.decay + 0.08), ng = ctx.createGain(); ng.gain.value = p.noise ?? 0.35;
      n.connect(ng); ng.connect(bp); n.start(0);
      bp.connect(hp); hp.connect(g); g.connect(out);
    }
  },
  cym: {
    dur: p => p.decay + 0.1,
    build(ctx, out, p) {
      const hp = filt(ctx, 'highpass', p.hp), g = envGain(ctx, 0, 0.002, 1, p.decay);
      const m = ctx.createGain(); m.gain.value = 0.6;
      metallic(ctx, m, p.decay + 0.1, 1.45);
      const n = noiseSrc(ctx, p.decay + 0.1), ng = ctx.createGain(); ng.gain.value = 0.7;
      n.connect(ng); ng.connect(hp); m.connect(hp); n.start(0);
      hp.connect(g); g.connect(out);
    }
  },
  ride: {
    dur: p => p.decay + 0.1,
    build(ctx, out, p) {
      const bp = filt(ctx, 'bandpass', 7000, 1.2), g = envGain(ctx, 0, 0.001, 1, p.decay);
      metallic(ctx, bp, p.decay + 0.1, 2.1);
      bp.connect(g); g.connect(out);
      const ping = osc(ctx, 'sine', 3200), pg = envGain(ctx, 0, 0.001, 0.25, 0.5);
      ping.connect(pg); pg.connect(out); ping.start(0); ping.stop(0.6);
    }
  },
  tom: {
    dur: p => p.decay + 0.1,
    build(ctx, out, p) {
      const o = osc(ctx, 'sine', p.f * 1.6);
      o.frequency.setValueAtTime(p.f * 1.6, 0);
      o.frequency.exponentialRampToValueAtTime(p.f, p.pure ? 0.12 : 0.06);
      const g = envGain(ctx, 0, 0.002, 1, p.decay);
      o.connect(g); g.connect(out); o.start(0); o.stop(p.decay + 0.1);
      if (!p.pure) {
        const n = noiseSrc(ctx, 0.1), lp = filt(ctx, 'lowpass', p.f * 8), ng = envGain(ctx, 0, 0.001, 0.3, 0.05);
        n.connect(lp); lp.connect(ng); ng.connect(out); n.start(0);
      }
    }
  },
  cowbell: {
    dur: () => 0.45,
    build(ctx, out) {
      const bp = filt(ctx, 'bandpass', 900, 1.5), g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, 0);
      g.gain.exponentialRampToValueAtTime(1, 0.002);
      g.gain.exponentialRampToValueAtTime(0.25, 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, 0.4);
      [540, 800].forEach(f => { const o = osc(ctx, 'square', f); o.connect(bp); o.start(0); o.stop(0.45); });
      bp.connect(g); g.connect(out);
    }
  },
  clave: {
    dur: () => 0.15,
    build(ctx, out, p) {
      const o = osc(ctx, 'sine', p.f || 2500), g = envGain(ctx, 0, 0.0005, 1, 0.07);
      o.connect(g); g.connect(out); o.start(0); o.stop(0.15);
    }
  },
  rim: {
    dur: () => 0.12,
    build(ctx, out) {
      const o = osc(ctx, 'triangle', 1700), g = envGain(ctx, 0, 0.0005, 0.8, 0.03);
      const o2 = osc(ctx, 'square', 450), g2 = envGain(ctx, 0, 0.0005, 0.3, 0.02);
      o.connect(g); o2.connect(g2); g.connect(out); g2.connect(out);
      o.start(0); o.stop(0.1); o2.start(0); o2.stop(0.1);
      const n = noiseSrc(ctx, 0.05), hp = filt(ctx, 'highpass', 3000), ng = envGain(ctx, 0, 0.0005, 0.5, 0.025);
      n.connect(hp); hp.connect(ng); ng.connect(out); n.start(0);
    }
  },
  shaker: {
    dur: () => 0.25,
    build(ctx, out) {
      const n = noiseSrc(ctx, 0.25), bp = filt(ctx, 'bandpass', 6500, 1.4);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, 0);
      g.gain.exponentialRampToValueAtTime(1, 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, 0.17);
      n.connect(bp); bp.connect(g); g.connect(out); n.start(0);
    }
  },
  tamb: {
    dur: () => 0.4,
    build(ctx, out) {
      const hp = filt(ctx, 'highpass', 7500), g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, 0);
      g.gain.exponentialRampToValueAtTime(1, 0.002);
      g.gain.exponentialRampToValueAtTime(0.3, 0.03);
      g.gain.setValueAtTime(0.8, 0.035);
      g.gain.exponentialRampToValueAtTime(0.0001, 0.33);
      metallic(ctx, hp, 0.4, 2.6);
      const n = noiseSrc(ctx, 0.4); n.connect(hp); n.start(0);
      hp.connect(g); g.connect(out);
    }
  },
  conga: {
    dur: p => p.decay + 0.1,
    build(ctx, out, p) {
      const o = osc(ctx, 'sine', p.f * 1.08);
      o.frequency.exponentialRampToValueAtTime(p.f, 0.03);
      const g = envGain(ctx, 0, 0.001, 1, p.decay);
      o.connect(g); g.connect(out); o.start(0); o.stop(p.decay + 0.1);
      const s = osc(ctx, 'triangle', p.f * 2.7), sg = envGain(ctx, 0, 0.0005, 0.25, 0.02);
      s.connect(sg); sg.connect(out); s.start(0); s.stop(0.06);
    }
  },
  bass808: {
    dur: p => (p.decay || 1.4) + 0.1,
    build(ctx, out, p) {
      const d = p.decay || 1.4;
      const o = osc(ctx, 'sine', p.f * 1.6);
      o.frequency.setValueAtTime(p.f * 1.6, 0);
      o.frequency.exponentialRampToValueAtTime(p.f, 0.05);
      const ws = shaper(ctx, 2.2), g = envGain(ctx, 0, 0.003, 1, d);
      o.connect(ws); ws.connect(g); g.connect(out); o.start(0); o.stop(d + 0.1);
    }
  },
  stab: {
    dur: () => 0.9,
    build(ctx, out, p) {
      const lp = filt(ctx, 'lowpass', 5000, 2);
      lp.frequency.setValueAtTime(5000, 0);
      lp.frequency.exponentialRampToValueAtTime(500, 0.35);
      const g = envGain(ctx, 0, 0.004, 0.5, 0.75);
      p.notes.forEach(f => [-7, 7].forEach(det => {
        const o = osc(ctx, 'sawtooth', f); o.detune.value = det;
        o.connect(lp); o.start(0); o.stop(0.9);
      }));
      lp.connect(g); g.connect(out);
    }
  },
  keys: {
    dur: () => 1.6,
    build(ctx, out, p) {
      const g = envGain(ctx, 0, 0.003, 0.8, 1.5);
      const c = osc(ctx, 'sine', p.f), m = osc(ctx, 'sine', p.f * 14);
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(p.f * 2.5, 0);
      mg.gain.exponentialRampToValueAtTime(1, 0.4);
      m.connect(mg); mg.connect(c.frequency);
      const h = osc(ctx, 'sine', p.f * 2), hg = ctx.createGain(); hg.gain.value = 0.25;
      c.connect(g); h.connect(hg); hg.connect(g); g.connect(out);
      [c, m, h].forEach(o => { o.start(0); o.stop(1.6); });
    }
  },
  pluck: {
    dur: () => 0.7,
    build(ctx, out, p) {
      const lp = filt(ctx, 'lowpass', 6000, 4);
      lp.frequency.setValueAtTime(6000, 0);
      lp.frequency.exponentialRampToValueAtTime(300, 0.3);
      const g = envGain(ctx, 0, 0.002, 0.7, 0.6);
      const o = osc(ctx, 'square', p.f), o2 = osc(ctx, 'sawtooth', p.f); o2.detune.value = 9;
      o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(out);
      o.start(0); o.stop(0.7); o2.start(0); o2.stop(0.7);
    }
  },
  bell: {
    dur: () => 2.0,
    build(ctx, out, p) {
      const c = osc(ctx, 'sine', p.f), m = osc(ctx, 'sine', p.f * 3.5), mg = ctx.createGain();
      mg.gain.setValueAtTime(p.f * 3, 0);
      mg.gain.exponentialRampToValueAtTime(p.f * 0.2, 1.5);
      m.connect(mg); mg.connect(c.frequency);
      const g = envGain(ctx, 0, 0.002, 0.8, 1.9);
      c.connect(g); g.connect(out);
      c.start(0); c.stop(2); m.start(0); m.stop(2);
    }
  },
  zap: {
    dur: () => 0.3,
    build(ctx, out) {
      const o = osc(ctx, 'sine', 3000);
      o.frequency.exponentialRampToValueAtTime(70, 0.18);
      const g = envGain(ctx, 0, 0.001, 1, 0.25);
      o.connect(g); g.connect(out); o.start(0); o.stop(0.3);
    }
  },
  blip: {
    dur: () => 0.2,
    build(ctx, out) {
      const o = osc(ctx, 'square', 1320), lp = filt(ctx, 'lowpass', 4000), g = envGain(ctx, 0, 0.001, 0.6, 0.12);
      o.frequency.setValueAtTime(1320, 0); o.frequency.setValueAtTime(1980, 0.04);
      o.connect(lp); lp.connect(g); g.connect(out); o.start(0); o.stop(0.2);
    }
  },
  sweep: {
    dur: () => 0.9,
    build(ctx, out) {
      const n = noiseSrc(ctx, 0.9), bp = filt(ctx, 'bandpass', 300, 6);
      bp.frequency.setValueAtTime(300, 0);
      bp.frequency.exponentialRampToValueAtTime(9000, 0.7);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, 0);
      g.gain.exponentialRampToValueAtTime(1, 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, 0.85);
      n.connect(bp); bp.connect(g); g.connect(out); n.start(0);
    }
  },
  click: {
    dur: () => 0.06,
    build(ctx, out, p) {
      const o = osc(ctx, 'sine', p.f || 1000), g = envGain(ctx, 0, 0.0005, 1, 0.035);
      o.connect(g); g.connect(out); o.start(0); o.stop(0.06);
    }
  }
};

/* ---------- biblioteca ---------- */
// cat: categoría para el editor · mel: sonido melódico (vibrato con aftertouch) · choke: grupo de corte
export const SOUNDS = {
  kick_punch: { n: 'Bombo', cat: 'Bombos', b: 'kick', p: { f0: 190, f1: 48, sweep: 0.06, decay: 0.45, click: 0.5 } },
  kick_808:   { n: 'Bombo 808', cat: 'Bombos', b: 'kick', p: { f0: 120, f1: 41, sweep: 0.09, decay: 1.1, click: 0.15, drive: 1.6 } },
  kick_ac:    { n: 'Bombo acústico', cat: 'Bombos', b: 'kick', p: { f0: 140, f1: 56, sweep: 0.04, decay: 0.32, click: 0.8, thump: 1 } },
  kick_hard:  { n: 'Bombo duro', cat: 'Bombos', b: 'kick', p: { f0: 260, f1: 52, sweep: 0.035, decay: 0.38, click: 0.9, drive: 3 } },

  snare:      { n: 'Caja', cat: 'Cajas y palmas', b: 'snare', p: { tone: 200, toneDecay: 0.1, noiseDecay: 0.22, hp: 1500, toneLevel: 0.6, noiseLevel: 0.8 } },
  snare_808:  { n: 'Caja 808', cat: 'Cajas y palmas', b: 'snare', p: { tone: 238, tone2: 476, toneDecay: 0.12, noiseDecay: 0.18, hp: 2500, toneLevel: 0.7, noiseLevel: 0.6 } },
  snare_ac:   { n: 'Caja acústica', cat: 'Cajas y palmas', b: 'snare', p: { tone: 180, toneDecay: 0.08, noiseDecay: 0.3, hp: 900, toneLevel: 0.5, noiseLevel: 1 } },
  clap:       { n: 'Palmas', cat: 'Cajas y palmas', b: 'clap', p: { decay: 0.25, freq: 1200 } },
  clap_808:   { n: 'Palmas 808', cat: 'Cajas y palmas', b: 'clap', p: { decay: 0.38, freq: 1000 } },
  rim:        { n: 'Aro', cat: 'Cajas y palmas', b: 'rim' },

  hh_c:       { n: 'Hi-hat cerrado', cat: 'Platos', b: 'hat', p: { decay: 0.05, hp: 7000 }, choke: 'hh' },
  hh_p:       { n: 'Hi-hat pedal', cat: 'Platos', b: 'hat', p: { decay: 0.09, hp: 5500, level: 0.6 }, choke: 'hh' },
  hh_o:       { n: 'Hi-hat abierto', cat: 'Platos', b: 'hat', p: { decay: 0.45, hp: 7000 }, choke: 'hh' },
  hh_c808:    { n: 'Hi-hat 808 cerr.', cat: 'Platos', b: 'hat', p: { decay: 0.04, hp: 8000, noise: 0.1 }, choke: 'hh' },
  hh_o808:    { n: 'Hi-hat 808 abierto', cat: 'Platos', b: 'hat', p: { decay: 0.6, hp: 8000, noise: 0.1 }, choke: 'hh' },
  crash:      { n: 'Crash', cat: 'Platos', b: 'cym', p: { decay: 1.8, hp: 4000 } },
  ride:       { n: 'Ride', cat: 'Platos', b: 'ride', p: { decay: 1.4 } },

  tom_l:      { n: 'Tom grave', cat: 'Toms', b: 'tom', p: { f: 90, decay: 0.45 } },
  tom_m:      { n: 'Tom medio', cat: 'Toms', b: 'tom', p: { f: 130, decay: 0.4 } },
  tom_h:      { n: 'Tom agudo', cat: 'Toms', b: 'tom', p: { f: 185, decay: 0.35 } },
  tom808_l:   { n: 'Tom 808 grave', cat: 'Toms', b: 'tom', p: { f: 80, decay: 0.7, pure: 1 } },
  tom808_m:   { n: 'Tom 808 medio', cat: 'Toms', b: 'tom', p: { f: 120, decay: 0.6, pure: 1 } },
  tom808_h:   { n: 'Tom 808 agudo', cat: 'Toms', b: 'tom', p: { f: 170, decay: 0.5, pure: 1 } },

  cowbell:    { n: 'Cencerro', cat: 'Percusión', b: 'cowbell' },
  clave:      { n: 'Clave', cat: 'Percusión', b: 'clave', p: { f: 2500 } },
  shaker:     { n: 'Shaker', cat: 'Percusión', b: 'shaker' },
  tamb:       { n: 'Pandereta', cat: 'Percusión', b: 'tamb' },
  conga_l:    { n: 'Conga grave', cat: 'Percusión', b: 'conga', p: { f: 180, decay: 0.3 } },
  conga_h:    { n: 'Conga aguda', cat: 'Percusión', b: 'conga', p: { f: 265, decay: 0.22 } },

  bass:       { n: 'Bajo 808', cat: 'Melódicos', b: 'bass808', p: { f: 65.41, decay: 1.4 }, mel: 1 },
  stab_min:   { n: 'Acorde menor', cat: 'Melódicos', b: 'stab', p: { notes: [261.63, 311.13, 392.0, 466.16] }, mel: 1 },
  stab_maj:   { n: 'Acorde mayor', cat: 'Melódicos', b: 'stab', p: { notes: [261.63, 329.63, 392.0, 493.88] }, mel: 1 },
  keys:       { n: 'Piano eléctrico', cat: 'Melódicos', b: 'keys', p: { f: 261.63 }, mel: 1 },
  pluck:      { n: 'Pluck', cat: 'Melódicos', b: 'pluck', p: { f: 261.63 }, mel: 1 },
  bell:       { n: 'Campana', cat: 'Melódicos', b: 'bell', p: { f: 523.25 }, mel: 1 },

  zap:        { n: 'Zap', cat: 'FX', b: 'zap' },
  blip:       { n: 'Blip', cat: 'FX', b: 'blip' },
  sweep:      { n: 'Barrido', cat: 'FX', b: 'sweep' },

  // Metrónomo (no seleccionables)
  _tick_hi:   { n: 'Clic', hidden: 1, b: 'click', p: { f: 1600 } },
  _tick_lo:   { n: 'Clic', hidden: 1, b: 'click', p: { f: 1000 } },

  // Controles asignables a pads (como en el Preset 4 del hardware)
  ctl_nr:     { n: 'Note Repeat', cat: 'Controles', ctl: 'nr' },
  ctl_rate_d: { n: 'Rate −', cat: 'Controles', ctl: 'rate-' },
  ctl_rate_u: { n: 'Rate +', cat: 'Controles', ctl: 'rate+' },
  ctl_sw_d:   { n: 'Swing −', cat: 'Controles', ctl: 'swing-' },
  ctl_sw_u:   { n: 'Swing +', cat: 'Controles', ctl: 'swing+' },
  ctl_bank_d: { n: 'Pad Bank −', cat: 'Controles', ctl: 'bank-' },
  ctl_bank_u: { n: 'Pad Bank +', cat: 'Controles', ctl: 'bank+' },
  ctl_latch:  { n: 'Latch', cat: 'Controles', ctl: 'latch' }
};

/** Renderiza todos los sonidos sintetizados a AudioBuffers normalizados. */
export async function renderAll(onProgress) {
  const ids = Object.keys(SOUNDS).filter(id => SOUNDS[id].b);
  const out = {};
  let done = 0;
  await Promise.all(ids.map(async id => {
    const def = SOUNDS[id], gen = B[def.b], p = def.p || {};
    const len = Math.ceil(gen.dur(p) * SR);
    const off = new OfflineAudioContext(1, len, SR);
    const bus = off.createGain();
    bus.connect(off.destination);
    gen.build(off, bus, p);
    const rendered = await off.startRendering();
    // normalización a -1 dBFS aprox.
    const d = rendered.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
    const k = peak > 0 ? 0.89 / peak : 1;
    const buf = new AudioBuffer({ numberOfChannels: 1, length: d.length, sampleRate: SR });
    const bd = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) bd[i] = d[i] * k;
    out[id] = buf;
    onProgress && onProgress(++done / ids.length);
  }));
  return out;
}
