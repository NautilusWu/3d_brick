/**
 * 程序生成的贴纸与表情（不依赖任何远程图片）。
 * 所有绘制都基于 512×512 的画布坐标。
 */

export const TEXTURE_SIZE = 512;

type Ctx = CanvasRenderingContext2D;

function eye(ctx: Ctx, x: number, y: number, r: number, look: [number, number] = [0, 0]) {
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#222';
  ctx.lineWidth = r * 0.12;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#222';
  ctx.beginPath();
  ctx.arc(x + look[0] * r * 0.35, y + look[1] * r * 0.35, r * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(x + look[0] * r * 0.35 - r * 0.18, y + look[1] * r * 0.35 - r * 0.2, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
}

function smileMouth(ctx: Ctx, x: number, y: number, w: number) {
  ctx.strokeStyle = '#222';
  ctx.lineWidth = w * 0.09;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(x, y - w * 0.25, w * 0.5, Math.PI * 0.18, Math.PI * 0.82);
  ctx.stroke();
}

function openMouth(ctx: Ctx, x: number, y: number, w: number) {
  ctx.fillStyle = '#7a1f2b';
  ctx.strokeStyle = '#222';
  ctx.lineWidth = w * 0.06;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.5, y - w * 0.1);
  ctx.quadraticCurveTo(x, y + w * 0.75, x + w * 0.5, y - w * 0.1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ff7a8a';
  ctx.beginPath();
  ctx.ellipse(x, y + w * 0.2, w * 0.2, w * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();
}

function blush(ctx: Ctx, x: number, y: number, r: number) {
  ctx.fillStyle = 'rgba(255, 110, 140, 0.55)';
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.6, 0, 0, Math.PI * 2);
  ctx.fill();
}

function happyEye(ctx: Ctx, x: number, y: number, r: number) {
  ctx.strokeStyle = '#222';
  ctx.lineWidth = r * 0.3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(x, y + r * 0.4, r * 0.8, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
}

function brow(ctx: Ctx, x: number, y: number, w: number, angle: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = '#222';
  ctx.beginPath();
  ctx.roundRect(-w / 2, -w * 0.12, w, w * 0.24, w * 0.12);
  ctx.fill();
  ctx.restore();
}

function heart(ctx: Ctx, x: number, y: number, s: number, color = '#ff4d6d') {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.35);
  ctx.bezierCurveTo(x - s * 0.6, y - s * 0.1, x - s * 0.35, y - s * 0.6, x, y - s * 0.25);
  ctx.bezierCurveTo(x + s * 0.35, y - s * 0.6, x + s * 0.6, y - s * 0.1, x, y + s * 0.35);
  ctx.fill();
}

function star(ctx: Ctx, x: number, y: number, s: number, color = '#ffc93c') {
  ctx.fillStyle = color;
  ctx.strokeStyle = '#e09b00';
  ctx.lineWidth = s * 0.04;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? s * 0.5 : s * 0.22;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

/* ------------------------------ 小贴纸 ------------------------------ */

export interface StickerDef {
  id: string;
  label: string;
  emoji: string;
  draw: (ctx: Ctx, x: number, y: number, size: number) => void;
}

export const STICKERS: StickerDef[] = [
  {
    id: 'eyes',
    label: '眼睛',
    emoji: '👀',
    draw: (ctx, x, y, s) => {
      eye(ctx, x - s * 0.28, y, s * 0.2);
      eye(ctx, x + s * 0.28, y, s * 0.2);
    },
  },
  { id: 'eye', label: '一只眼', emoji: '👁️', draw: (ctx, x, y, s) => eye(ctx, x, y, s * 0.3) },
  { id: 'smile', label: '微笑', emoji: '🙂', draw: (ctx, x, y, s) => smileMouth(ctx, x, y, s * 0.7) },
  { id: 'mouth', label: '张嘴笑', emoji: '😃', draw: (ctx, x, y, s) => openMouth(ctx, x, y, s * 0.6) },
  {
    id: 'blush',
    label: '害羞红晕',
    emoji: '😊',
    draw: (ctx, x, y, s) => {
      blush(ctx, x - s * 0.32, y, s * 0.13);
      blush(ctx, x + s * 0.32, y, s * 0.13);
    },
  },
  {
    id: 'angry',
    label: '生气眉毛',
    emoji: '😠',
    draw: (ctx, x, y, s) => {
      brow(ctx, x - s * 0.25, y, s * 0.3, 0.45);
      brow(ctx, x + s * 0.25, y, s * 0.3, -0.45);
    },
  },
  { id: 'heart', label: '爱心', emoji: '❤️', draw: (ctx, x, y, s) => heart(ctx, x, y, s * 0.6) },
  { id: 'star', label: '星星', emoji: '⭐', draw: (ctx, x, y, s) => star(ctx, x, y, s * 0.6) },
];

/* ------------------------------ 整张表情 ------------------------------ */

export interface ExpressionDef {
  id: string;
  label: string;
  emoji: string;
  draw: (ctx: Ctx) => void;
}

const S = TEXTURE_SIZE;

export const EXPRESSIONS: ExpressionDef[] = [
  {
    id: 'smile',
    label: '微笑',
    emoji: '🙂',
    draw: (ctx) => {
      eye(ctx, S * 0.32, S * 0.38, S * 0.1);
      eye(ctx, S * 0.68, S * 0.38, S * 0.1);
      blush(ctx, S * 0.2, S * 0.58, S * 0.06);
      blush(ctx, S * 0.8, S * 0.58, S * 0.06);
      smileMouth(ctx, S * 0.5, S * 0.68, S * 0.36);
    },
  },
  {
    id: 'happy',
    label: '开心',
    emoji: '😆',
    draw: (ctx) => {
      happyEye(ctx, S * 0.32, S * 0.38, S * 0.1);
      happyEye(ctx, S * 0.68, S * 0.38, S * 0.1);
      blush(ctx, S * 0.2, S * 0.56, S * 0.07);
      blush(ctx, S * 0.8, S * 0.56, S * 0.07);
      openMouth(ctx, S * 0.5, S * 0.62, S * 0.3);
    },
  },
  {
    id: 'shy',
    label: '害羞',
    emoji: '😳',
    draw: (ctx) => {
      eye(ctx, S * 0.33, S * 0.4, S * 0.08, [0.4, 0.8]);
      eye(ctx, S * 0.67, S * 0.4, S * 0.08, [-0.4, 0.8]);
      blush(ctx, S * 0.22, S * 0.56, S * 0.1);
      blush(ctx, S * 0.78, S * 0.56, S * 0.1);
      ctx.strokeStyle = '#222';
      ctx.lineWidth = S * 0.025;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(S * 0.42, S * 0.68);
      ctx.quadraticCurveTo(S * 0.46, S * 0.64, S * 0.5, S * 0.68);
      ctx.quadraticCurveTo(S * 0.54, S * 0.72, S * 0.58, S * 0.68);
      ctx.stroke();
    },
  },
  {
    id: 'angry',
    label: '生气',
    emoji: '😠',
    draw: (ctx) => {
      eye(ctx, S * 0.32, S * 0.42, S * 0.09, [0.3, 0]);
      eye(ctx, S * 0.68, S * 0.42, S * 0.09, [-0.3, 0]);
      brow(ctx, S * 0.32, S * 0.26, S * 0.22, 0.4);
      brow(ctx, S * 0.68, S * 0.26, S * 0.22, -0.4);
      ctx.strokeStyle = '#222';
      ctx.lineWidth = S * 0.03;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(S * 0.5, S * 0.82, S * 0.16, Math.PI * 1.2, Math.PI * 1.8);
      ctx.stroke();
    },
  },
  {
    id: 'surprised',
    label: '惊讶',
    emoji: '😮',
    draw: (ctx) => {
      eye(ctx, S * 0.32, S * 0.36, S * 0.12);
      eye(ctx, S * 0.68, S * 0.36, S * 0.12);
      ctx.fillStyle = '#7a1f2b';
      ctx.strokeStyle = '#222';
      ctx.lineWidth = S * 0.02;
      ctx.beginPath();
      ctx.ellipse(S * 0.5, S * 0.7, S * 0.07, S * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    },
  },
  {
    id: 'sleepy',
    label: '困了',
    emoji: '😴',
    draw: (ctx) => {
      ctx.strokeStyle = '#222';
      ctx.lineWidth = S * 0.025;
      ctx.lineCap = 'round';
      for (const x of [0.32, 0.68]) {
        ctx.beginPath();
        ctx.arc(S * x, S * 0.38, S * 0.07, Math.PI * 0.1, Math.PI * 0.9);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.ellipse(S * 0.5, S * 0.68, S * 0.05, S * 0.035, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#4a6cf7';
      ctx.font = `bold ${S * 0.1}px sans-serif`;
      ctx.fillText('Z', S * 0.74, S * 0.2);
      ctx.font = `bold ${S * 0.07}px sans-serif`;
      ctx.fillText('z', S * 0.85, S * 0.12);
    },
  },
  {
    id: 'love',
    label: '喜欢',
    emoji: '😍',
    draw: (ctx) => {
      heart(ctx, S * 0.32, S * 0.4, S * 0.24);
      heart(ctx, S * 0.68, S * 0.4, S * 0.24);
      smileMouth(ctx, S * 0.5, S * 0.68, S * 0.36);
    },
  },
];

export function getExpression(id: string): ExpressionDef | undefined {
  return EXPRESSIONS.find((e) => e.id === id);
}

const expressionCache = new Map<string, string>();

/** 生成表情的透明 PNG（dataURL），结果会缓存 */
export function expressionDataURL(id: string): string | null {
  const cached = expressionCache.get(id);
  if (cached) return cached;
  const def = getExpression(id);
  if (!def || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEXTURE_SIZE;
  const ctx = canvas.getContext('2d')!;
  def.draw(ctx);
  const url = canvas.toDataURL('image/png');
  expressionCache.set(id, url);
  return url;
}
