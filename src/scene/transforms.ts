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
