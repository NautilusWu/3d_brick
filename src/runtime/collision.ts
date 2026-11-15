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

const tmpBox = new THREE.Box3();

/** 收集一个角色所有可见零件的 OBB（世界坐标） */
export function buildHull(root: THREE.Object3D): Hull | null {
  root.updateWorldMatrix(true, true);
  const parts: OBB[] = [];
  const aabb = new THREE.Box3();
  const visit = (o: THREE.Object3D) => {
    if (!o.visible) return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      const g = mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      if (g.boundingBox && !g.boundingBox.isEmpty()) {
        const obb = new OBB().fromBox3(g.boundingBox).applyMatrix4(mesh.matrixWorld);
        obb.halfSize.subScalar(SHRINK).max(new THREE.Vector3(0.001, 0.001, 0.001));
        parts.push(obb);
        tmpBox.copy(g.boundingBox).applyMatrix4(mesh.matrixWorld);
        aabb.union(tmpBox);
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

/** 返回所有正在接触的角色对 "idA|idB"（idA < idB） */
export function touchingPairsOf(hulls: { id: string; hull: Hull }[]): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < hulls.length; i++) {
    for (let j = i + 1; j < hulls.length; j++) {
      if (hullsTouch(hulls[i].hull, hulls[j].hull)) out.add([hulls[i].id, hulls[j].id].sort().join('|'));
    }
  }
  return out;
}
