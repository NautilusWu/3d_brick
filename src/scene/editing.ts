import { tr } from '../i18n/language';
import type { SceneObject, Vec3 } from '../types/scene';
import { commit, getState, topLevelSelection, toast } from './store';
import { descendantIds } from './factory';
import {
  localFromWorld,
  localPositionFromWorld,
  round3,
  snapValue,
  worldDeltaToLocal,
  worldTransformOf,
  type TRS,
} from './transforms';

/**
 * 属性面板 / 键盘 对物体变换的修改。
 * 作品里保存的始终是“局部坐标”（相对父级）；世界坐标只是另一种显示和输入方式，
 * 在这里换算成局部坐标后再保存，所以切换显示方式不会让模型移动。
 */

export type TransformKind = 'position' | 'rotation' | 'scale';

/** 计算在给定坐标系下修改某一项变换后，物体应该保存的局部变换（纯函数，便于测试） */
export function transformPatch(
  objects: SceneObject[],
  id: string,
  space: 'world' | 'local',
  kind: TransformKind,
  value: Vec3,
): Partial<TRS> {
  const obj = objects.find((o) => o.id === id);
  if (!obj) return {};
  const v = value.map(round3) as Vec3;
  if (space === 'local' || !obj.parentId) return { [kind]: v };
  if (kind === 'position') return { position: localPositionFromWorld(objects, id, v) };
  const world = worldTransformOf(objects, id);
  const local = localFromWorld(objects, id, { ...world, [kind]: v });
  return { rotation: local.rotation, scale: local.scale };
}

/** 物体在某个坐标系下的变换（用于显示） */
export function transformIn(objects: SceneObject[], id: string, space: 'world' | 'local'): TRS | null {
  const obj = objects.find((o) => o.id === id);
  if (!obj) return null;
  if (space === 'local' || !obj.parentId) return { position: obj.position, rotation: obj.rotation, scale: obj.scale };
  return worldTransformOf(objects, id);
}

function patchObjects(ids: Set<string>, fn: (o: SceneObject, objects: SceneObject[]) => Partial<SceneObject>, coalesce?: string) {
  commit(
    (p) => ({ ...p, objects: p.objects.map((o) => (ids.has(o.id) ? { ...o, ...fn(o, p.objects) } : o)) }),
    coalesce ? { coalesce } : {},
  );
}

export function setTransform(id: string, kind: TransformKind, value: Vec3) {
  const { prefs } = getState();
  patchObjects(new Set([id]), (_o, objects) => transformPatch(objects, id, prefs.coordSpace, kind, value), `${kind}-${id}`);
}

/** 把所有选中的物体在世界里移动 delta（物体在组合里时自动换算） */
export function nudgeSelected(delta: Vec3) {
  const s = getState();
  const tops = topLevelSelection(s.project.objects, s.selectedIds);
  if (!tops.length) return;
  const localDeltas = new Map<string | null, Vec3>([[null, delta]]);
  patchObjects(
    new Set(tops),
    (o, objects) => {
      let d = localDeltas.get(o.parentId);
      if (!d) {
        d = worldDeltaToLocal(objects, o.id, delta);
        localDeltas.set(o.parentId, d);
      }
      return { position: [round3(o.position[0] + d[0]), round3(o.position[1] + d[1]), round3(o.position[2] + d[2])] };
    },
    'nudge-' + tops.join(','),
  );
}

/** 方向键 / WASD → 世界中的移动方向。返回 null 表示这个键不是移动键 */
export function nudgeVectorForKey(key: string, plane: 'xz' | 'xy', step: number, big: boolean): Vec3 | null {
  const k = key.length === 1 ? key.toLowerCase() : key;
  const s = big ? step * 10 : step;
  // 竖直面：上下键 / W S 改变高度
  const upDown: Vec3 = plane === 'xz' ? [0, 0, -s] : [0, s, 0];
  switch (k) {
    case 'ArrowLeft':
    case 'a':
      return [-s, 0, 0];
    case 'ArrowRight':
    case 'd':
      return [s, 0, 0];
    case 'ArrowUp':
    case 'w':
      return upDown;
    case 'ArrowDown':
    case 's':
      return upDown.map((v) => (v === 0 ? 0 : -v)) as Vec3;
    case 'PageUp':
      return [0, s, 0];
    case 'PageDown':
      return [0, -s, 0];
    default:
      return null;
  }
}

/** 移到世界原点 (0, 0, 0) */
export function moveSelectedToOrigin() {
  const s = getState();
  const tops = topLevelSelection(s.project.objects, s.selectedIds);
  if (!tops.length) return;
  patchObjects(new Set(tops), (o, objects) => ({ position: localPositionFromWorld(objects, o.id, [0, 0, 0]) }));
  toast(tr('移到了世界原点 (0, 0, 0)'));
}

/** 位置对齐到最近的网格点（按世界坐标对齐） */
export function snapSelectedToGrid() {
  const s = getState();
  const size = s.prefs.gridSize;
  const tops = topLevelSelection(s.project.objects, s.selectedIds);
  if (!tops.length) return;
  patchObjects(new Set(tops), (o, objects) => {
    const w = worldTransformOf(objects, o.id).position;
    return { position: localPositionFromWorld(objects, o.id, w.map((v) => snapValue(v, size)) as Vec3) };
  });
  toast(tr('对齐到了 {0} 格的网格', size));
}

export function resetRotation(id: string) {
  patchObjects(new Set([id]), () => ({ rotation: [0, 0, 0] }));
}
export function resetScale(id: string) {
  patchObjects(new Set([id]), () => ({ scale: [1, 1, 1] }));
}

/** 给组合里所有零件统一换颜色 */
export function colorizeGroup(id: string, color: string) {
  const ids = new Set(descendantIds(getState().project.objects, id));
  patchObjects(ids, (o) => (o.kind === 'group' ? {} : { color }), `group-color-${id}`);
}
