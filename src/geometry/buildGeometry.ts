import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GeometryParams, Vec3 } from '../types/scene';
import { sampleCurve } from './curves';

const v3 = (p: Vec3) => new THREE.Vector3(p[0], p[1], p[2]);

/** 用一串点生成“粗线”：每段是一根管子，拐角放一个小球 */
export function buildPolylineGeometry(points: Vec3[], thickness: number, closed: boolean): THREE.BufferGeometry {
  const r = Math.max(0.01, thickness);
  const parts: THREE.BufferGeometry[] = [];
  const pts = points.map(v3);
  const segs = closed && pts.length > 2 ? pts.length : pts.length - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (a.distanceTo(b) < 1e-6) continue;
    parts.push(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, r, 12, false));
  }
  for (const p of pts) {
    const s = new THREE.SphereGeometry(r, 12, 8);
    s.translate(p.x, p.y, p.z);
    parts.push(s);
  }
  if (parts.length === 0) return new THREE.SphereGeometry(r, 12, 8);
  const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()), false);
  parts.forEach((g) => g.dispose());
  return merged ?? new THREE.SphereGeometry(r, 12, 8);
}

export interface BuiltGeometry {
  geometry: THREE.BufferGeometry | null;
  /** 细线模式的曲线：直接画线 */
  linePoints?: Vec3[];
  error?: string | null;
}

export function buildGeometry(params: GeometryParams): BuiltGeometry {
  switch (params.kind) {
    case 'box':
      return { geometry: new THREE.BoxGeometry(params.width, params.height, params.depth) };
    case 'sphere':
      return { geometry: new THREE.SphereGeometry(params.radius, 40, 28) };
    case 'cylinder':
      return {
        geometry: new THREE.CylinderGeometry(params.radiusTop, params.radiusBottom, params.height, 40),
      };
    case 'cone':
      return { geometry: new THREE.ConeGeometry(params.radius, params.height, 40) };
    case 'line':
      return { geometry: buildPolylineGeometry([params.start, params.end], params.thickness, false) };
    case 'polyline':
      return { geometry: buildPolylineGeometry(params.points, params.thickness, params.closed) };
    case 'curve': {
      const { points, error } = sampleCurve(params);
      if (error || points.length < 2) return { geometry: null, error: error ?? '曲线为空' };
      if (!params.tube) return { geometry: null, linePoints: params.closed ? [...points, points[0]] : points, error: null };
      const curve = new THREE.CatmullRomCurve3(points.map(v3), params.closed, 'centripetal');
      const segments = Math.min(1200, Math.max(32, points.length * 2));
      const radius = Math.max(0.01, Math.min(2, params.tubeRadius));
      return { geometry: new THREE.TubeGeometry(curve, segments, radius, 14, params.closed), error: null };
    }
    case 'group':
      return { geometry: null };
  }
}

/** 物体最低点到原点的距离（用于新物体放到地面上） */
export function bottomOffset(params: GeometryParams): number {
  switch (params.kind) {
    case 'box':
      return params.height / 2;
    case 'sphere':
      return params.radius;
    case 'cylinder':
    case 'cone':
      return params.height / 2;
    case 'line':
      return Math.max(0, -Math.min(params.start[1], params.end[1])) + params.thickness;
    case 'polyline':
      return Math.max(0, -Math.min(...params.points.map((p) => p[1]))) + params.thickness;
    case 'curve': {
      const { points } = sampleCurve(params);
      if (!points.length) return 0;
      return Math.max(0, -Math.min(...points.map((p) => p[1]))) + (params.tube ? params.tubeRadius : 0);
    }
    case 'group':
      return 0;
  }
}
