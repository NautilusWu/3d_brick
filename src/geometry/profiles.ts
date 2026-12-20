import { tr } from '../i18n/language';
import type { ExtrudeParams, Point2, SolidParams } from '../types/scene';

export const SOLIDS = {
  rounded: ['圆角方块', 2, 1.3, 1.5, '圆角比例 %', 22, 1, 49],
  dome: ['半球', 2, 1, 2],
  oval: ['椭球', 2.4, 1.3, 1.5],
  capsule: ['胶囊体', 1, 2.4, 1, '直段比例 %', 58, 1, 98],
  ring: ['圆环', 2, 2, 0.5, '环宽 %', 25, 2, 95],
  tube: ['空心圆柱', 1.6, 1.5, 1.6, '壁厚 %', 20, 1, 95],
  frustum: ['圆台', 2, 1.4, 2, '顶宽 %', 55, 1, 100],
  triangle: ['三棱柱', 2, 1.5, 1.8, '顶点位置 %', 50, 0, 100],
  wedge: ['楔形体', 2.6, 1, 1.5, '前端高度 %', 15, 1, 99],
  trapezoid: ['梯形体', 2.4, 1.2, 1.5, '顶宽 %', 58, 1, 99],
  arch: ['拱门', 2, 2.4, 0.6, '墙厚 %', 25, 2, 90],
  elbow: ['弯管', 2, 2, 0.7, '管径 %', 35, 5, 95],
  polygon: ['多边形柱', 1.8, 1.5, 1.8, '边数', 6, 3, 48],
  star: ['星形体', 2, 2, 0.5, '角数', 5, 3, 24],
  gear: ['齿轮', 2, 2, 0.55, '齿数', 12, 5, 48],
} as const;
export type SolidType = keyof typeof SOLIDS;
export const solidTypes = Object.keys(SOLIDS) as SolidType[];

export function solidParams(type: SolidType, raw: Partial<SolidParams> = {}): SolidParams {
  const [, width, height, depth, , value = 0, min = 0, max = 0] = SOLIDS[type];
  const bound = (n: number | undefined, fallback: number, lo = 0.05, hi = 2000) =>
    Number.isFinite(n) ? Math.min(hi, Math.max(lo, n!)) : fallback;
  return {
    kind: 'solid',
    type,
    width: bound(raw.width, width),
    height: bound(raw.height, height),
    depth: bound(raw.depth, depth),
    detail: Math.round(bound(raw.detail, value, min, max)),
  };
}

export const MAX_POINTS = 100;
export function profileError(points: Point2[]): string | null {
  const n = points.length;
  if (n < 3) return tr('至少画三个点，工坊会自动闭合轮廓。');
  if (n > MAX_POINTS) return tr('轮廓最多有 {0} 个点。', MAX_POINTS);
  if (
    !points.every(
      (p) => Array.isArray(p) && p.length === 2 && p.every((x) => Number.isFinite(x) && Math.abs(x) <= 1000),
    )
  )
    return tr('坐标需要在 −1000 到 1000 之间。');
  const side = ([x, y]: Point2, b: Point2, c: Point2) => (b[0] - x) * (c[1] - y) - (b[1] - y) * (c[0] - x);
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i],
      b = points[(i + 1) % n],
      prev = points[(i + n - 1) % n];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.001) return tr('相邻点太近，请移开或删除一个。');
    if (Math.abs(side(prev, a, b)) < 1e-9 && (prev[0] - a[0]) * (b[0] - a[0]) + (prev[1] - a[1]) * (b[1] - a[1]) > 0)
      return tr('边线重叠，请移动拐点。');
    area += a[0] * b[1] - a[1] * b[0];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = points[j],
        d = points[(j + 1) % n];
      if (
        [0, 1].some((k) => Math.max(a[k], b[k]) < Math.min(c[k], d[k]) || Math.max(c[k], d[k]) < Math.min(a[k], b[k]))
      )
        continue;
      if (side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0)
        return tr('轮廓线相交了，请拖动控制点分开。');
    }
  }
  return Math.abs(area) < 1e-5 ? tr('轮廓太窄，请拉开控制点。') : null;
}

export function readProfile(raw: Partial<ExtrudeParams>): ExtrudeParams {
  const points = raw.points;
  if (!Array.isArray(points)) throw new Error(tr('缺少轮廓坐标。'));
  const error = profileError(points);
  if (error) throw new Error(error);
  if (!Number.isFinite(raw.depth) || raw.depth! < 0.05 || raw.depth! > 2000) throw new Error(tr('拉伸厚度无效。'));
  return {
    kind: 'extrude',
    points: points.map(([x, y]) => [x, y]),
    depth: raw.depth!,
    round: Number.isFinite(raw.round) ? Math.max(0, Math.min(49, raw.round!)) : 0,
  };
}

export function dimensions(p: SolidParams | ExtrudeParams): [number, number, number] {
  if (p.kind === 'solid') return [p.width, p.height, p.depth];
  const xs = p.points.map((v) => v[0]),
    ys = p.points.map((v) => v[1]);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), p.depth];
}
