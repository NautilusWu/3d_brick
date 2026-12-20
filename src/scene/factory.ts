import { tr } from '../i18n/language';
import { SOLIDS, solidParams } from '../geometry/profiles';
import { CURVE_PRESETS } from '../geometry/curves';
import { bottomOffset } from '../geometry/buildGeometry';
import type {
  CurveParams,
  GeometryParams,
  ObjectKind,
  Project,
  SceneObject,
  Vec3,
} from '../types/scene';
import { isPaintable, PROJECT_VERSION } from '../types/scene';

export const MAX_OBJECTS = 20_000;

let counter = 0;
export function uid(prefix = 'obj'): string {
  counter = (counter + 1) % 100000;
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}${counter}`;
}

export const KIND_LABELS: Record<ObjectKind, string> = {
  mesh: '曲面网格',
  solid: '立体形状', extrude: '拉伸形状',
  box: '方块',
  sphere: '球',
  cylinder: '圆柱',
  cone: '圆锥',
  line: '线段',
  polyline: '折线',
  curve: '魔法曲线',
  group: '组合',
};

export const KIND_EMOJI: Record<ObjectKind, string> = {
  mesh: '💠',
  solid: '🔷', extrude: '✏️',
  box: '🧊',
  sphere: '⚽',
  cylinder: '🥫',
  cone: '🍦',
  line: '📏',
  polyline: '〰️',
  curve: '🌀',
  group: '📦',
};

export const PALETTE = [
  '#ff6b6b',
  '#ffa94d',
  '#ffd43b',
  '#8ce99a',
  '#69db7c',
  '#4dabf7',
  '#748ffc',
  '#b197fc',
  '#f783ac',
  '#ffffff',
  '#adb5bd',
  '#343a40',
];

export function defaultParams(kind: ObjectKind, presetId = 'helix'): GeometryParams {
  switch (kind) {
    case 'mesh': return { kind, vertices: [-.5,0,0,.5,0,0,0,1,0], triangles: [0,1,2], crease: 35 };
    case 'solid': return solidParams('rounded');
    case 'extrude': return { kind, points: [[-1,0],[0,1],[1,0],[0,-1]], depth: 1, round: 0 };
    case 'box':
      return { kind, width: 1, height: 1, depth: 1 };
    case 'sphere':
      return { kind, radius: 0.6 };
    case 'cylinder':
      return { kind, radiusTop: 0.5, radiusBottom: 0.5, height: 1.2 };
    case 'cone':
      return { kind, radius: 0.6, height: 1.2 };
    case 'line':
      return { kind, start: [-1, 0, 0], end: [1, 1, 0], thickness: 0.06 };
    case 'polyline':
      return {
        kind,
        points: [
          [-1.5, 0, 0],
          [-0.5, 1, 0],
          [0.5, 0, 0],
          [1.5, 1, 0],
        ],
        thickness: 0.06,
        closed: false,
      };
    case 'curve':
      return curveFromPreset(presetId);
    case 'group':
      return { kind };
  }
}

export function curveFromPreset(presetId: string): CurveParams {
  const preset = CURVE_PRESETS.find((p) => p.id === presetId) ?? CURVE_PRESETS[0];
  return {
    kind: 'curve',
    tube: false,
    tubeRadius: 0.1,
    ...preset.params,
    variables: { ...preset.params.variables },
  };
}

export function createObject(
  kind: ObjectKind,
  opts: Partial<Omit<SceneObject, 'id' | 'kind'>> & { presetId?: string } = {},
): SceneObject {
  const params = opts.params ?? defaultParams(kind, opts.presetId);
  const colorIndex = Math.floor(Math.random() * 9);
  const y = bottomOffset(params);
  const position: Vec3 = opts.position ?? [0, Math.round(y * 1000) / 1000, 0];
  return {
    id: uid(kind),
    name: opts.name ?? tr(params.kind === 'solid' ? SOLIDS[params.type][0] : KIND_LABELS[kind]),
    kind,
    params,
    position,
    rotation: opts.rotation ?? [0, 0, 0],
    scale: opts.scale ?? [1, 1, 1],
    color: opts.color ?? (kind === 'curve' ? '#ff922b' : PALETTE[colorIndex]),
    material: opts.material ?? { roughness: 0.55, metalness: 0.05, opacity: 1 },
    visible: opts.visible ?? true,
    parentId: opts.parentId ?? null,
    faces: isPaintable(kind) ? (opts.faces ?? {}) : undefined,
    expressions: kind === 'box' ? (opts.expressions ?? []) : undefined,
    script: opts.script ?? null,
  };
}

export function createEmptyProject(name = tr('我的作品')): Project {
  const now = Date.now();
  return {
    version: PROJECT_VERSION,
    app: 'shapecraft-3d',
    meta: { id: uid('proj'), name, createdAt: now, updatedAt: now },
    objects: [],
  };
}

/* ----------------------------- 树结构工具 ----------------------------- */

export function indexChildren(objects: SceneObject[]) {
  const children = new Map<string | null, SceneObject[]>();
  for (const obj of objects) {
    const list = children.get(obj.parentId);
    if (list) list.push(obj);
    else children.set(obj.parentId, [obj]);
  }
  return children;
}

/** 建造和编程共用同一份按层级排列的列表。 */
export function objectTreeRows(objects: SceneObject[]) {
  const children = indexChildren(objects);
  const result: { obj: SceneObject; depth: number }[] = [];
  const stack = (children.get(null) ?? []).map(obj => ({ obj, depth: 0 })).reverse();
  while (stack.length) {
    const row = stack.pop()!;
    result.push(row);
    const kids = children.get(row.obj.id);
    if (!kids) continue;
    for (let i = kids.length - 1; i >= 0; i--) stack.push({ obj: kids[i], depth: row.depth + 1 });
  }
  return result;
}

export function childrenOf(objects: SceneObject[], parentId: string | null): SceneObject[] {
  return objects.filter((o) => o.parentId === parentId);
}

/** 多选只建一次父子索引。祖先和子级同时入选时，每个物体也只处理一次。 */
export function subtreeIds(objects: SceneObject[], roots: string[]): Set<string> {
  const out = new Set(roots);
  const children = indexChildren(objects);
  const stack = [...out];
  while (stack.length) {
    for (const o of children.get(stack.pop()!) ?? []) {
      if (out.has(o.id)) continue;
      out.add(o.id);
      stack.push(o.id);
    }
  }
  return out;
}

export function descendantIds(objects: SceneObject[], id: string): string[] {
  const ids = subtreeIds(objects, [id]);
  ids.delete(id);
  return [...ids];
}

export function rootOf(objects: SceneObject[], id: string): SceneObject | undefined {
  const map = new Map(objects.map((o) => [o.id, o]));
  let cur = map.get(id);
  let guard = 0;
  while (cur && cur.parentId && guard++ < map.size) {
    const p = map.get(cur.parentId);
    if (!p) break;
    cur = p;
  }
  return cur;
}

/** 找到角色身上的“脸”：自身是方块就是自己，否则按深度优先找第一个方块 */
export function findFaceBox(objects: SceneObject[], id: string): SceneObject | undefined {
  const self = objects.find((o) => o.id === id);
  if (!self) return undefined;
  if (self.kind === 'box') return self;
  const ids = subtreeIds(objects, [id]);
  const boxes = objects.filter((o) => o.kind === 'box' && ids.has(o.id));
  // 优先选画过正面的方块
  return boxes.find((b) => b.faces?.front) ?? boxes[0];
}
