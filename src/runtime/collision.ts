import * as THREE from 'three';
import { OBB } from 'three/examples/jsm/math/OBB.js';

/**
 * 碰撞检测：每个零件（网格）用一个“跟着它一起旋转的盒子”(OBB) 来近似。
 * 比整个角色一个大的轴对齐包围盒准确得多：斜放的物体不会再“隔空碰到”，
 * 组合角色的零件之间的空隙也不会被算成碰到。
 */

/** 只是挨着不算碰到：每个盒子各缩小这么多 */
const SHRINK = 0.03;

export interface Hull {
  /** 整个角色的轴对齐包围盒，用于快速排除 */
  aabb: THREE.Box3;
  parts: OBB[];
}

interface PartBounds {
  local: THREE.Box3;
  world: THREE.Matrix4;
  aabb: THREE.Box3;
  obb: OBB;
}

// 每次试玩独立一份。用实际网格的世界矩阵判断变化，父级移动也会使缓存失效。
export type HullCache = WeakMap<THREE.Mesh, PartBounds>;

function boundsOf(mesh: THREE.Mesh, box: THREE.Box3, cache?: HullCache): PartBounds {
  const stored = cache?.get(mesh);
  if (stored && stored.world.equals(mesh.matrixWorld) && stored.local.equals(box)) return stored;
  const part = stored ?? {
    local: new THREE.Box3(), world: new THREE.Matrix4(), aabb: new THREE.Box3(), obb: new OBB(),
  };
  part.local.copy(box);
  part.world.copy(mesh.matrixWorld);
  part.aabb.copy(box).applyMatrix4(mesh.matrixWorld);
  part.obb.fromBox3(box).applyMatrix4(mesh.matrixWorld);
  part.obb.halfSize.subScalar(SHRINK).clampScalar(0.001, Infinity);
  if (!stored) cache?.set(mesh, part);
  return part;
}

/** 收集一个角色所有可见零件的 OBB。传入缓存时结果仅供当帧使用。 */
export function buildHull(root: THREE.Object3D, cache?: HullCache): Hull | null {
  root.updateWorldMatrix(true, true);
  const parts: OBB[] = [];
  const aabb = new THREE.Box3();
  const visit = (o: THREE.Object3D) => {
    if (!o.visible || o.userData.noCollision) return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      const g = mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      if (g.boundingBox && !g.boundingBox.isEmpty()) {
        const part = boundsOf(mesh, g.boundingBox, cache);
        parts.push(part.obb);
        aabb.union(part.aabb);
      }
    }
    for (const c of o.children) visit(c);
  };
  visit(root);
  return parts.length ? { aabb, parts } : null;
}

/** 两个角色是否有零件互相碰到 */
export function hullsTouch(a: Hull, b: Hull): boolean {
  if (!a.aabb.intersectsBox(b.aabb)) return false;
  for (const pa of a.parts) for (const pb of b.parts) if (pa.intersectsOBB(pb)) return true;
  return false;
}

interface ActorHull {
  id: string;
  hull: Hull;
}

/** 避免一整排角色沿同一轴排列时的两两检查。 */
function sweepAxis(hulls: ActorHull[]) {
  const range = new THREE.Box3();
  const center = new THREE.Vector3();
  for (const { hull } of hulls) range.expandByPoint(hull.aabb.getCenter(center));
  const { x, y, z } = range.getSize(center);
  return x >= y && x >= z ? 'x' : y > z ? 'y' : 'z';
}

/** 逐一报告接触的角色对，每对只报告一次。 */
export function forEachTouch(hulls: ActorHull[], owners: ReadonlySet<string> | undefined, visit: (a: string, b: string) => void) {
  // 只有少量角色关心碰撞时，直接从这些角色出发，避免同列的大量静态物体两两配对。
  if (owners && owners.size <= Math.log2(hulls.length + 1)) {
    for (const a of hulls) {
      if (!owners.has(a.id)) continue;
      for (const b of hulls) {
        if (a === b || (a.id > b.id && owners.has(b.id))) continue;
        if (hullsTouch(a.hull, b.hull)) visit(a.id, b.id);
      }
    }
    return;
  }
  // 监听者较多时按分布最宽的轴排序，越过右端即可停止。
  const axis = sweepAxis(hulls);
  const sorted = hulls.slice().sort((a, b) => a.hull.aabb.min[axis] - b.hull.aabb.min[axis]);
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    const watch = !owners || owners.has(a.id);
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      if (b.hull.aabb.min[axis] > a.hull.aabb.max[axis]) break;
      if (!watch && !owners?.has(b.id)) continue;
      if (hullsTouch(a.hull, b.hull)) visit(a.id, b.id);
    }
  }
}

/** 返回所有正在接触的角色对 "idA|idB"（idA < idB） */
export function touchingPairsOf(hulls: ActorHull[], owners?: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  forEachTouch(hulls, owners, (a, b) => out.add([a, b].sort().join('|')));
  return out;
}
