/**
 * 用 Web Audio 实时合成的小音效 —— 不需要任何音频文件或网络资源。
 */

export const SOUNDS: { id: string; label: string }[] = [
  { id: 'boing', label: '🦘 弹跳' },
  { id: 'pop', label: '🫧 啵' },
  { id: 'ding', label: '🔔 叮' },
  { id: 'drum', label: '🥁 鼓' },
  { id: 'beep', label: '🤖 哔' },
  { id: 'tada', label: '🎉 胜利' },
  { id: 'magic', label: '✨ 魔法' },
  { id: 'laser', label: '🔫 激光' },
];

let ctx: AudioContext | null = null;
let muted = false;

export function setMuted(v: boolean) {
  muted = v;
}
export function isMuted() {
  return muted;
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** 一个带音量包络的音 */
function tone(
  ac: AudioContext,
  opts: { type?: OscillatorType; from: number; to?: number; start?: number; dur: number; vol?: number },
) {
  const t0 = ac.currentTime + (opts.start ?? 0);
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(opts.from, t0);
  if (opts.to) osc.frequency.exponentialRampToValueAtTime(opts.to, t0 + opts.dur);
  const vol = opts.vol ?? 0.25;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + opts.dur + 0.05);
}

function noise(ac: AudioContext, dur: number, vol = 0.3) {
  const len = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 900;
  const gain = ac.createGain();
  gain.gain.value = vol;
  src.connect(filter).connect(gain).connect(ac.destination);
  src.start();
}

export function playSound(id: string) {
  if (muted) return;
  const ac = audio();
  if (!ac) return;
  switch (id) {
    case 'boing':
      tone(ac, { from: 140, to: 620, dur: 0.18, vol: 0.3 });
      tone(ac, { from: 620, to: 260, start: 0.16, dur: 0.25, vol: 0.2 });
      break;
    case 'pop':
      tone(ac, { from: 420, to: 1100, dur: 0.08, vol: 0.3 });
      break;
    case 'ding':
      tone(ac, { type: 'triangle', from: 1046, dur: 0.9, vol: 0.25 });
      tone(ac, { type: 'sine', from: 2093, dur: 0.5, vol: 0.08 });
      break;
    case 'drum':
      tone(ac, { from: 150, to: 45, dur: 0.3, vol: 0.5 });
      noise(ac, 0.12, 0.25);
      break;
    case 'beep':
      tone(ac, { type: 'square', from: 880, dur: 0.12, vol: 0.12 });
      tone(ac, { type: 'square', from: 660, start: 0.13, dur: 0.12, vol: 0.12 });
      break;
    case 'tada':
      [523, 659, 784, 1046].forEach((f, i) =>
        tone(ac, { type: 'triangle', from: f, start: i * 0.1, dur: i === 3 ? 0.7 : 0.18, vol: 0.22 }),
      );
      break;
    case 'magic':
      [784, 880, 988, 1175, 1319, 1568, 1760].forEach((f, i) =>
        tone(ac, { type: 'sine', from: f, start: i * 0.06, dur: 0.3, vol: 0.12 }),
      );
      break;
    case 'laser':
      tone(ac, { type: 'sawtooth', from: 1400, to: 180, dur: 0.3, vol: 0.12 });
      break;
  }
}
