import { tr } from '../i18n/language';
import type { CurveParams, Vec3 } from '../types/scene';
import { collectVariables, compileMath, evalConstant, MathError, parseMath } from './mathParser';

export const MAX_CURVE_SAMPLES = 1000;
export const MIN_CURVE_SAMPLES = 8;

export interface CurvePreset {
  id: string;
  label: string;
  emoji: string;
  description: string;
  params: Omit<CurveParams, 'kind' | 'tube' | 'tubeRadius'> & { tube?: boolean; tubeRadius?: number };
}

export const CURVE_PRESETS: CurvePreset[] = [
  {
    id: 'helix',
    label: '螺旋线',
    emoji: '🌀',
    description: '一圈一圈往上爬，加上厚度就是弹簧！',
    params: {
      xExpr: 'R * cos(t)',
      yExpr: 'R * sin(t)',
      zExpr: 'h * t',
      tMin: '0',
      tMax: '8*pi',
      samples: 400,
      variables: { R: 1, h: 0.12 },
      closed: false,
      preset: 'helix',
      tube: true,
      tubeRadius: 0.12,
    },
  },
  {
    id: 'circle',
    label: '圆形',
    emoji: '⭕',
    description: '所有点到中心的距离都等于 R',
    params: {
      xExpr: 'R * cos(t)',
      yExpr: 'R * sin(t)',
      zExpr: '0',
      tMin: '0',
      tMax: '2*pi',
      samples: 120,
      variables: { R: 1.5 },
      closed: true,
      preset: 'circle',
    },
  },
  {
    id: 'sine',
    label: '正弦波',
    emoji: '🌊',
    description: '像海浪一样上下起伏，A 是浪高，k 决定浪有多密',
    params: {
      xExpr: 't',
      yExpr: '0',
      zExpr: 'A * sin(k * t)',
      tMin: '-2*pi',
      tMax: '2*pi',
      samples: 200,
      variables: { A: 1, k: 1 },
      closed: false,
      preset: 'sine',
    },
  },
  {
    id: 'heart',
    label: '心形',
    emoji: '💗',
    description: '一条会画爱心的神奇曲线，s 控制大小',
    params: {
      xExpr: 's * 16 * sin(t)^3',
      yExpr: '0',
      zExpr: 's * (13*cos(t) - 5*cos(2*t) - 2*cos(3*t) - cos(4*t))',
      tMin: '0',
      tMax: '2*pi',
      samples: 200,
      variables: { s: 0.1 },
      closed: true,
      preset: 'heart',
    },
  },
  {
    id: 'rose',
    label: '花朵',
    emoji: '🌸',
    description: '玫瑰线：改变 k 会长出不同数量的花瓣',
    params: {
      xExpr: 'R * cos(k*t) * cos(t)',
      yExpr: 'R * cos(k*t) * sin(t)',
      zExpr: '0',
      tMin: '0',
      tMax: '2*pi',
      samples: 300,
      variables: { R: 1.5, k: 4 },
      closed: true,
      preset: 'rose',
    },
  },
  {
    id: 'knot',
    label: '三叶结',
    emoji: '🪢',
    description: '一条自己打了结的绳子',
    params: {
      xExpr: 's * (sin(t) + 2*sin(2*t))',
      yExpr: 's * (cos(t) - 2*cos(2*t))',
      zExpr: '-s * sin(3*t)',
      tMin: '0',
      tMax: '2*pi',
      samples: 300,
      variables: { s: 0.5 },
      closed: true,
      preset: 'knot',
      tube: true,
      tubeRadius: 0.12,
    },
  },
];

export const RESERVED_VARS = ['t'];

/** 找出三条公式里用到的所有自定义参数（不含 t） */
export function detectCurveVariables(p: Pick<CurveParams, 'xExpr' | 'yExpr' | 'zExpr'>): string[] {
  const set = new Set<string>();
  for (const src of [p.xExpr, p.yExpr, p.zExpr]) {
    try {
      collectVariables(parseMath(src), set);
    } catch {
      /* 有错误的公式先忽略 */
    }
  }
  RESERVED_VARS.forEach((v) => set.delete(v));
  return [...set].sort();
}

export interface CurveSampleResult {
  points: Vec3[];
  error: string | null;
}

/**
 * 采样参数曲线，并把数学坐标 (x, y, z朝上) 转成 three.js 坐标 (x, y朝上, z)。
 * 映射：three = (x, z, -y)，保持右手坐标系。
 */
export function sampleCurve(p: CurveParams): CurveSampleResult {
  try {
    const fx = compileMath(p.xExpr);
    const fy = compileMath(p.yExpr);
    const fz = compileMath(p.zExpr);
    const t0 = evalConstant(p.tMin, NaN);
    const t1 = evalConstant(p.tMax, NaN);
    if (!Number.isFinite(t0) || !Number.isFinite(t1)) {
      return { points: [], error: tr('t 的范围写得不对') };
    }
    if (t0 === t1) return { points: [], error: tr('t 的起点和终点不能一样') };
    const n = Math.round(Math.min(MAX_CURVE_SAMPLES, Math.max(MIN_CURVE_SAMPLES, p.samples || 100)));
    const scope: Record<string, number> = { ...p.variables, t: 0 };
    const points: Vec3[] = [];
    const LIMIT = 1000;
    for (let i = 0; i <= n; i++) {
      // 闭合曲线最后一个点和起点重合，交给 closed 处理
      if (p.closed && i === n) break;
      const t = t0 + ((t1 - t0) * i) / n;
      scope.t = t;
      const x = fx(scope);
      const y = fy(scope);
      const z = fz(scope);
      if (![x, y, z].every(Number.isFinite)) continue;
      const clamp = (v: number) => Math.max(-LIMIT, Math.min(LIMIT, v));
      points.push([clamp(x), clamp(z), clamp(-y)]);
    }
    if (points.length < 2) return { points, error: tr('曲线上的点太少，检查一下公式？') };
    return { points, error: null };
  } catch (e) {
    return { points: [], error: e instanceof MathError || e instanceof Error ? e.message : String(e) };
  }
}
