import { dimensions } from '../geometry/profiles';
import type { Matrix4 } from 'three';
import type { GeometryParams, SceneObject } from '../types/scene';
import { sampleCurve } from '../geometry/curves';
import { indexChildren } from './factory';
import { toMatrix, worldMatrixOf } from './transforms';
import { AUTO_PLACE_RINGS, WORLD_LIMIT } from './world';

// 半格取整时，两个轴各偏移最多 0.25 格。
const ROUNDING_MARGIN = Math.SQRT2 / 4;
const curveRadii = new WeakMap<GeometryParams, number>();

/** 零件在地面的投影半径。矩阵包含整条父级链，竖直方向的倾斜也会增加占地。 */
function partRadius(p: GeometryParams, matrix: Matrix4): number {
  const m = matrix.elements;
  // 水平投影的最大伸缩率（两行矩阵的最大奇异值）。
  const stretch = (includeY: boolean) => {
    const yx = includeY ? m[4] : 0;
    const yz = includeY ? m[6] : 0;
    const a = m[0] ** 2 + yx ** 2 + m[8] ** 2;
    const b = m[2] ** 2 + yz ** 2 + m[10] ** 2;
    const c = m[0] * m[2] + yx * yz + m[8] * m[10];
    return Math.sqrt((a + b + Math.hypot(a - b, 2 * c)) / 2);
  };
  switch (p.kind) {
    case 'mesh': {
      let max = 0;
      const v = p.vertices;
      for (let i = 0; i < v.length; i += 3) {
        const x = m[0] * v[i] + m[4] * v[i + 1] + m[8] * v[i + 2];
        const z = m[2] * v[i] + m[6] * v[i + 1] + m[10] * v[i + 2];
        max = Math.max(max, Math.hypot(x, z));
      }
      return max;
    }
    case 'solid':
    case 'extrude': {
      const [width,height,depth] = dimensions(p);
      return partRadius({kind: 'box', width,height,depth}, matrix);
    }
    case 'box': {
      // 对角顶点的距离相同，只看四个顶点。
      let max = 0;
      for (const y of [-p.height, p.height]) for (const z of [-p.depth, p.depth]) {
        const x1 = m[0] * p.width + m[4] * y + m[8] * z;
        const z1 = m[2] * p.width + m[6] * y + m[10] * z;
        max = Math.max(max, x1 * x1 + z1 * z1);
      }
      return Math.sqrt(max) / 2;
    }
    case 'sphere':
      return p.radius * stretch(true);
    case 'cone':
    case 'cylinder': {
      const radius = p.kind === 'cone' ? p.radius : Math.max(p.radiusTop, p.radiusBottom);
      return radius * stretch(false) + Math.hypot(m[4], m[6]) * p.height / 2;
    }
    case 'line':
    case 'polyline': {
      const points = p.kind === 'line' ? [p.start, p.end] : p.points;
      const road = p.kind === 'polyline' && p.road;
      const padding = road ? Math.hypot(road.width / 2, road.depth) : p.thickness;
      let max = 0;
      for (const [x, y, z] of points) {
        max = Math.max(max, Math.hypot(m[0] * x + m[4] * y + m[8] * z, m[2] * x + m[6] * y + m[10] * z));
      }
      return max + padding * stretch(true);
    }
    case 'curve': {
      let r = curveRadii.get(p);
      if (r === undefined) {
        r = 0;
        for (const point of sampleCurve(p).points) r = Math.max(r, Math.hypot(...point));
        curveRadii.set(p, r);
      }
      return (r + (p.tube ? p.tubeRadius : 0)) * stretch(true);
    }
    case 'group':
      return 0;
  }
}

/** 从根向下传递世界矩阵，每个零件只访问一次。 */
function radiusOf(root: SceneObject, children: ReturnType<typeof indexChildren>, matrix: Matrix4) {
  const center = matrix.elements;
  const stack = [{ obj: root, matrix }];
  let radius = 0.5;
  while (stack.length) {
    const item = stack.pop()!;
    const m = item.matrix.elements;
    const distance = Math.hypot(m[12] - center[12], m[14] - center[14]);
    if (item.obj.kind !== 'group') radius = Math.max(radius, distance + partRadius(item.obj.params, item.matrix));
    for (const obj of children.get(item.obj.id) ?? []) {
      stack.push({ obj, matrix: toMatrix(obj).premultiply(item.matrix) });
    }
  }
  return radius;
}

export function footprintRadius(objects: SceneObject[], rootId: string): number {
  const root = objects.find((o) => o.id === rootId);
  if (!root) return 0;
  return radiusOf(root, indexChildren(objects), root.parentId ? worldMatrixOf(objects, rootId) : toMatrix(root));
}

/** 优先在附近找空位。大底座或密集场景再向外搜索，绝不以原点作为失败值。 */
export function findFreeSpot(objects: SceneObject[], clearance = 0.6): [number, number] | null {
  const children = indexChildren(objects);
  const taken = (children.get(null) ?? []).map((o) => {
    const [x, , z] = o.position;
    const radius = Math.max(2.6, radiusOf(o, children, toMatrix(o)) + clearance + 0.8);
    const distance = Math.hypot(x, z);
    return { x, z, r2: radius * radius, near: distance - radius, far: distance + radius };
  });
  if (taken.some((d) => d.r2 >= (WORLD_LIMIT + Math.abs(d.x)) ** 2 + (WORLD_LIMIT + Math.abs(d.z)) ** 2)) {
    return null; // 一个角色就覆盖了世界四角
  }
  const step = Math.max(1.5, clearance);
  for (let ring = 0; ring < AUTO_PLACE_RINGS; ring++) {
    const r = ring * step;
    if (r > WORLD_LIMIT * Math.SQRT2) break;
    const nearby = taken.filter((d) => d.near <= r + ROUNDING_MARGIN && d.far >= r - ROUNDING_MARGIN);
    if (nearby.some((d) => -d.near >= r + ROUNDING_MARGIN)) continue; // 整圈被一个角色覆盖
    const steps = ring === 0 ? 1 : 8 + ring * 2;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2 + Math.PI / 2;
      const x = Math.round(Math.cos(a) * r * 2) / 2;
      const z = Math.round(Math.sin(a) * r * 2) / 2;
      if (Math.abs(x) > WORLD_LIMIT || Math.abs(z) > WORLD_LIMIT) continue;
      if (nearby.every((d) => (x - d.x) ** 2 + (z - d.z) ** 2 > d.r2)) return [x, z];
    }
  }

  // 在世界范围内逐列补查半格网格，遇到占地圆直接跳过被它覆盖的一段。
  for (let i = 0; i <= WORLD_LIMIT * 4; i++) {
    const x = (i % 2 ? -1 : 1) * Math.ceil(i / 2) / 2;
    const column = taken.filter((d) => (x - d.x) ** 2 <= d.r2);
    for (const sign of [-1, 1]) {
      let z = 0;
      while (z <= WORLD_LIMIT) {
        const hit = column.find((d) => (x - d.x) ** 2 + (sign * z - d.z) ** 2 <= d.r2);
        if (!hit) return [x, sign * z];
        const end = sign * hit.z + Math.sqrt(hit.r2 - (x - hit.x) ** 2);
        z = Math.max(z + 0.5, Math.floor(end * 2) / 2 + 0.5);
      }
    }
  }
  return null;
}
