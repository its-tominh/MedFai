// Âm thanh ngắn của trang Study, tổng hợp bằng Web Audio nên không có tệp âm thanh nào. Dùng chung nút tắt tiếng với
// màn chúc mừng (qlv_sound). Mỗi tiếng dưới một giây và nhỏ, để học lâu không mệt tai.
import { isSoundOn } from './celebrate.js';
import { storage } from './app.js';

const VOLUME = 1.3;
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];   // Đô Rê Mi Sol La Đô: đúng liên tiếp thì tiếng cao dần
let ctx = null;
let out = null;

function output() {
  if (!isSoundOn()) return null;
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      out = ctx.createGain();
      out.gain.value = VOLUME;
      out.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;   // trình duyệt chặn âm thanh: bài học vẫn chạy bình thường
  }
}

function note(f, { after = 0, d = 0.3, g = 0.16, type = 'sine', to } = {}) {
  const at = ctx.currentTime + 0.01 + after;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, at);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, at + d * 0.8);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(g, at + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + d);
  osc.connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + d + 0.02);
}

const SOUNDS = {
  open: () => note(392, { d: 0.12, g: 0.07, to: 523 }),
  flip: () => { note(300, { d: 0.09, g: 0.09, type: 'triangle', to: 620 }); note(880, { after: 0.08, d: 0.12, g: 0.04 }); },
  right: (run = 1) => {
    const f = SCALE[Math.min(run - 1, SCALE.length - 1)];
    note(f, { d: 0.35 });
    note(f * 1.5, { after: 0.09, d: 0.45, g: 0.12 });
  },
  wrong: () => { note(247, { d: 0.22, g: 0.1, type: 'triangle' }); note(208, { after: 0.12, d: 0.32, g: 0.1, type: 'triangle' }); },
  done: () => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => note(f, { after: i * 0.1, d: 0.55, g: 0.13 })),
};

export function playSound(name, value) {
  if (output()) SOUNDS[name](value);
}

export function toggleSound() {
  storage.set('qlv_sound', !isSoundOn());
  playSound('open');
  return isSoundOn();
}

export { isSoundOn };
