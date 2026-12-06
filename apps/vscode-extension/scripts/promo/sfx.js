'use strict';
const fs = require('fs');
const { spawnSync } = require('child_process');

const RATE = 48000, LIGHT_GAIN = '14dB', ACCENT_GAIN = '8dB';
const STEM = { pop: 'light', whoosh: 'accent', shimmer: 'accent', swell: 'accent', chime: 'accent' };

function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let v = Math.imul(s ^ (s >>> 15), 1 | s);
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

function mixInto(buf, at, seconds, sample) {
  const start = Math.round(at * RATE), len = Math.round(seconds * RATE);
  for (let i = 0; i < len; i += 1) {
    const idx = start + i;
    if (idx >= 0 && idx < buf.length) buf[idx] += sample(i / RATE);
  }
}

const SOUNDS = {
  whoosh(buf, at, rng, level) {
    let low = 0;
    mixInto(buf, at - 0.12, 0.5, (t) => {
      const k = t / 0.5, cutoff = 250 + 2600 * Math.sin(Math.PI * Math.min(1, k * 1.1));
      low += (1 - Math.exp((-2 * Math.PI * cutoff) / RATE)) * (rng() * 2 - 1 - low);
      return level * low * Math.sin(Math.PI * k) ** 2;
    });
  },
  shimmer(buf, at, rng, level) {
    const parts = [1318.5, 1760, 2637, 3520].map((f, i) => [f + (rng() - 0.5) * 6, 1 / (i + 1)]);
    mixInto(buf, at, 1.4, (t) => {
      let sum = 0;
      for (const [f, g] of parts) sum += g * Math.sin(2 * Math.PI * f * t);
      return level * 0.45 * sum * Math.min(1, t / 0.04) * Math.exp(-t / 0.55) * (0.85 + 0.15 * Math.sin(12 * Math.PI * t));
    });
  },
  swell(buf, at, _rng, level) {
    const chord = [523.25, 659.25, 783.99, 1046.5];
    mixInto(buf, at, 1.2, (t) => {
      let sum = 0;
      chord.forEach((f, i) => { sum += Math.sin(2 * Math.PI * f * t + i) / (i + 1.5); });
      return level * 0.5 * sum * Math.min(1, t / 0.25) * Math.exp(-Math.max(0, t - 0.25) / 0.45);
    });
  },
  pop(buf, at, _rng, level, high) {
    const from = high ? 1500 : 900, to = high ? 950 : 320;
    let phase = 0;
    mixInto(buf, at, high ? 0.05 : 0.09, (t) => {
      phase += (2 * Math.PI * (to + (from - to) * Math.exp(-t / 0.018))) / RATE;
      return level * Math.sin(phase) * Math.min(1, t / 0.002) * Math.exp(-t / (high ? 0.015 : 0.035));
    });
  },
  chime(buf, at, _rng, level) {
    const ratios = [[1, 1, 1.6], [2, 0.45, 1.1], [2.76, 0.32, 0.8], [4.07, 0.18, 0.5], [5.4, 0.1, 0.35]];
    for (const [root, off] of [[1046.5, 0], [1568, 0.13]]) {
      mixInto(buf, at + off, 2.2, (t) => {
        let sum = 0;
        for (const [r, g, d] of ratios) sum += g * Math.sin(2 * Math.PI * root * r * t) * Math.exp(-t / d);
        return level * 0.5 * sum * Math.min(1, t / 0.003);
      });
    }
  },
};

const features = (s) => ({
  shot: s.shot, host: s.host, zoom: s.camera.zoom, focus: s.camera.focus,
  active: s.stage.threads?.active ?? null, slash: s.stage.slash ?? null,
  background: s.host === 'codex' ? s.stage.background !== false : s.stage.css !== 'plain',
  palette: s.stage.palette,
  userCss: s.host === 'codex' ? s.stage.userCss ?? '' : s.stage.effectsHash ?? '',
  end: Boolean(s.overlay.end),
});

function soundEvents(stateAt, from, to, fps) {
  const events = [];
  let prev = null, lastWhoosh = -Infinity;
  for (let frame = 0; from + frame / fps < to; frame += 1) {
    const t = frame / fps, now = features(stateAt(from + t));
    const add = (kind, at = t, extra = {}) => events.push({ kind, at, ...extra });
    if (prev) {
      const cut = now.shot !== prev.shot, zoomStep = Math.abs(now.zoom - prev.zoom);
      if (cut && t - lastWhoosh > 0.3) {
        add('whoosh', t, { level: 0.22 });
        lastWhoosh = t;
      } else if (!cut && zoomStep > 0.002 && prev.zoomStep <= 0.002 && t - lastWhoosh > 0.6) {
        add('whoosh', t, { level: 0.13 });
        lastWhoosh = t;
      }
      now.zoomStep = cut ? 0 : zoomStep;
      if (!cut) {
        if (now.active !== prev.active && now.focus === 'thread') add('shimmer', t, { level: 0.1 });
        if (now.slash !== null && prev.slash === null) add('pop', t, { level: 0.22 });
        else if (now.slash !== null && now.slash !== prev.slash) add('pop', t, { level: 0.06, high: true });
        if (now.background && !prev.background) add('swell', t, { level: 0.1 });
        if (now.userCss !== prev.userCss && now.userCss) add('swell', t, { level: 0.08 });
        if (now.palette !== prev.palette) add('pop', t, { level: 0.07, high: true });
      } else if (now.focus === 'thread') add('shimmer', t + 0.3, { level: 0.1 });
      if (now.end && !prev.end) add('chime', t + 0.15, { level: 0.2 });
    } else now.zoomStep = 0;
    prev = now;
  }
  return events;
}

function writeWav(file, samples) {
  const data = Buffer.alloc(samples.length * 2), h = Buffer.alloc(44);
  for (let i = 0; i < samples.length; i += 1) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), i * 2);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, data]));
}

function audioGraph(first, duration, fadeOut, loudnorm) {
  const [bgm, light, accent] = [first, first + 1, first + 2];
  const stereo = 'aformat=sample_rates=48000:channel_layouts=stereo';
  return [
    `[${bgm}:a]atrim=duration=${duration.toFixed(3)},${stereo}[bgm]`,
    `[${accent}:a]${stereo},volume=${ACCENT_GAIN},asplit=2[accent][key]`,
    '[bgm][key]sidechaincompress=threshold=0.03:ratio=3:attack=15:release=350[ducked]',
    `[${light}:a]${stereo},volume=${LIGHT_GAIN}[light]`,
    `[ducked][light][accent]amix=inputs=3:normalize=0:duration=first,afade=t=in:st=0:d=0.3,afade=t=out:st=${(duration - fadeOut).toFixed(2)}:d=${fadeOut},${loudnorm}[aout]`,
  ].join(';');
}

function prepareSoundtrack({ stateAt, from, to, fps, bgm, dir, fadeOut, first }) {
  const duration = to - from, events = soundEvents(stateAt, from, to, fps);
  const len = Math.ceil((duration + 3) * RATE);
  const stems = { light: new Float32Array(len), accent: new Float32Array(len) };
  const rng = random(0xc1a7);
  for (const e of events) SOUNDS[e.kind](stems[STEM[e.kind]], e.at, rng, e.level, e.high);
  const lightFile = `${dir}/sfx-light.wav`, accentFile = `${dir}/sfx-accent.wav`;
  writeWav(lightFile, stems.light);
  writeWav(accentFile, stems.accent);
  const inputs = ['-ss', String(from), '-i', bgm, '-i', lightFile, '-i', accentFile];
  const target = 'I=-14:TP=-2.5:LRA=11';
  const measure = spawnSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-nostats',
      ...inputs,
      '-filter_complex',
      audioGraph(0, duration, fadeOut, `loudnorm=${target}:print_format=json`),
      '-map',
      '[aout]',
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8' }
  );
  const json = /\{[\s\S]*"target_offset"[\s\S]*?\}/.exec(measure.stderr ?? '');
  if (measure.status !== 0 || !json) throw new Error(`could not measure the soundtrack loudness\n${measure.stderr}`);
  const m = JSON.parse(json[0]);
  const loudnorm = `loudnorm=${target}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  return { inputs, filter: audioGraph(first, duration, fadeOut, loudnorm), events };
}

module.exports = { prepareSoundtrack, soundEvents };
