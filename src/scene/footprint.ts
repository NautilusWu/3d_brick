import type { GeometryParams, SceneObject } from '../types/scene';
import { descendantIds } from './factory';
import { worldTransformOf } from './transforms';

/** 一个零件自己大约有多“宽”（半径，水平方向） */
function partRadius(p: GeometryParams): number {
  switch (p.kind) {
    case 'box':
      return Math.hypot(p.width, p.depth) / 2;
    case 'sphere':
    case 'cone':
      return p.radius;
    case 'cylinder':
      return Math.max(p.radiusTop, p.radiusBottom);
    case 'line':
      return Math.max(Math.hypot(p.start[0], p.start[2]), Math.hypot(p.end[0], p.end[2])) + p.thickness;
    case 'polyline':
      return Math.max(...p.points.map((q) => Math.hypot(q[0], q[2]))) + p.thickness;
    case 'curve':
      return 1.5;
    case 'group':
      return 0;
  }
}

/**
 * 一个角色（连同所有零件）在地面上大约占多大的圆（以它自己的位置为圆心）。
 * 用来给新放进来的东西找空地，避免和城堡这样的大模型叠在一起。
 */
export function footprintRadius(objects: SceneObject[], rootId: string): number {
  const root = objects.find((o) => o.id === rootId);
  if (!root) return 0;
  const center = worldTransformOf(objects, rootId).position;
  let r = 0.5;
  for (const id of [rootId, ...descendantIds(objects, rootId)]) {
    const o = objects.find((x) => x.id === id)!;
    if (o.kind === 'group') continue;
    const w = worldTransformOf(objects, id);
    const d = Math.hypot(w.position[0] - center[0], w.position[2] - center[2]);
    r = Math.max(r, d + partRadius(o.params) * Math.max(Math.abs(w.scale[0]), Math.abs(w.scale[2])));
  }
  return r;
}
