import * as THREE from 'three';
import type { SceneObject, Vec3 } from '../types/scene';

const DEG = Math.PI / 180;

export function toMatrix(o: Pick<SceneObject, 'position' | 'rotation' | 'scale'>): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  m.compose(
    new THREE.Vector3(...o.position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rotation[0] * DEG, o.rotation[1] * DEG, o.rotation[2] * DEG)),
    new THREE.Vector3(...o.scale),
  );
  return m;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function fromMatrix(m: THREE.Matrix4): Pick<SceneObject, 'position' | 'rotation' | 'scale'> {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  m.decompose(p, q, s);
  const e = new THREE.Euler().setFromQuaternion(q);
  return {
    position: [r3(p.x), r3(p.y), r3(p.z)],
    rotation: [r3(e.x / DEG), r3(e.y / DEG), r3(e.z / DEG)],
    scale: [r3(s.x), r3(s.y), r3(s.z)],
  };
}

export function fromObject3D(obj: THREE.Object3D): Pick<SceneObject, 'position' | 'rotation' | 'scale'> {
  return {
    position: [r3(obj.position.x), r3(obj.position.y), r3(obj.position.z)],
    rotation: [r3(obj.rotation.x / DEG), r3(obj.rotation.y / DEG), r3(obj.rotation.z / DEG)],
    scale: [r3(obj.scale.x), r3(obj.scale.y), r3(obj.scale.z)],
  };
}

export function centroid(points: Vec3[]): Vec3 {
  const c: Vec3 = [0, 0, 0];
  for (const p of points) {
    c[0] += p[0];
    c[1] += p[1];
    c[2] += p[2];
  }
  const n = Math.max(1, points.length);
  return [r3(c[0] / n), r3(c[1] / n), r3(c[2] / n)];
}

export { DEG };

/* -------------------------- 世界坐标 ↔ 局部坐标 -------------------------- */

export type TRS = Pick<SceneObject, 'position' | 'rotation' | 'scale'>;

/** 父级链：从场景根部的祖先到这个物体自己 */
function chainOf(objects: SceneObject[], id: string): SceneObject[] {
  const map = new Map(objects.map((o) => [o.id, o]));
  const chain: SceneObject[] = [];
  let cur = map.get(id);
  let guard = 0;
  while (cur && guard++ < map.size) {
    chain.push(cur);
    cur = cur.parentId ? map.get(cur.parentId) : undefined;
  }
  return chain.reverse();
}

/** 父级在世界中的矩阵（根部物体的父级就是场景，得到单位矩阵） */
export function parentWorldMatrix(objects: SceneObject[], id: string): THREE.Matrix4 {
  const chain = chainOf(objects, id);
  const m = new THREE.Matrix4();
  for (const o of chain.slice(0, -1)) m.multiply(toMatrix(o));
  return m;
}

export function worldMatrixOf(objects: SceneObject[], id: string): THREE.Matrix4 {
  const chain = chainOf(objects, id);
  const m = new THREE.Matrix4();
  for (const o of chain) m.multiply(toMatrix(o));
  return m;
}

/** 物体在世界中的位置 / 旋转 / 缩放（以场景原点为参考） */
export function worldTransformOf(objects: SceneObject[], id: string): TRS {
  return fromMatrix(worldMatrixOf(objects, id));
}

/** 已知想要的世界变换，求出应该保存的局部变换 */
export function localFromWorld(objects: SceneObject[], id: string, world: TRS): TRS {
  const inv = parentWorldMatrix(objects, id).invert();
  return fromMatrix(inv.multiply(toMatrix(world)));
}

/** 只改世界位置：旋转和缩放保持不变 */
export function localPositionFromWorld(objects: SceneObject[], id: string, worldPos: Vec3): Vec3 {
  const p = new THREE.Vector3(...worldPos).applyMatrix4(parentWorldMatrix(objects, id).invert());
  return [r3(p.x), r3(p.y), r3(p.z)];
}

/** 把“世界里移动多少”换算成“局部坐标里移动多少”（考虑父级的旋转和缩放） */
export function worldDeltaToLocal(objects: SceneObject[], id: string, delta: Vec3): Vec3 {
  const inv = parentWorldMatrix(objects, id).invert();
  const a = new THREE.Vector3(0, 0, 0).applyMatrix4(inv);
  const b = new THREE.Vector3(...delta).applyMatrix4(inv);
  return [b.x - a.x, b.y - a.y, b.z - a.z];
}

/** 对齐网格 */
export function snapValue(v: number, size: number): number {
  if (!(size > 0)) return v;
  return r3(Math.round(v / size) * size);
}

export const round3 = r3;
