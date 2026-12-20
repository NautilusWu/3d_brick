import { tr } from '../i18n/language';
import { buildMesh } from './mesh';
import { buildSolid } from './solids';
import { dimensions } from './profiles';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GeometryParams, Vec3 } from '../types/scene';
import { LOW_POLY_MAX, MIN_SEGMENTS, SMOOTH_SEGMENTS } from '../types/scene';
import { sampleCurve } from './curves';
import { buildRoadGeometry } from './road';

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

/**
 * 重新计算圆柱/圆锥上下底面的 UV，让底面画布“摆正”：
 * - 顶面：从上往下看、正面(+Z)朝向自己时，画布的上方在后面，右边在右边
 * - 底面：把物体往后翻、从下往上看底面时，画布的上方朝向正面
 * three.js 自带的底面 UV 是旋转过的，孩子在画布上画的字会歪。
 */
export function remapCapUVs(geometry: THREE.BufferGeometry, radiusTop: number, radiusBottom: number) {
  const index = geometry.index;
  const pos = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  if (!index || !pos || !uv) return;
  for (const g of geometry.groups) {
    if (g.materialIndex !== 1 && g.materialIndex !== 2) continue;
    const top = g.materialIndex === 1;
    const r = Math.max(1e-6, top ? radiusTop : radiusBottom);
    for (let i = g.start; i < g.start + g.count; i++) {
      const vi = index.getX(i);
      const x = pos.getX(vi);
      const z = pos.getZ(vi);
      uv.setXY(vi, 0.5 + x / (2 * r), top ? 0.5 - z / (2 * r) : 0.5 + z / (2 * r));
    }
  }
  uv.needsUpdate = true;
}

/** 边数：没写就是平滑的 48 边，限制在 3~64 */
export function segmentsOf(params: { segments?: number }): number {
  const n = params.segments;
  return typeof n === 'number' && Number.isFinite(n) ? Math.max(MIN_SEGMENTS, Math.min(64, Math.round(n))) : SMOOTH_SEGMENTS;
}

/** 低多边形：用平面着色，能看见一块块的面 */
export function isLowPoly(params: GeometryParams): boolean {
  return (params.kind === 'sphere' || params.kind === 'cylinder' || params.kind === 'cone') && segmentsOf(params) <= LOW_POLY_MAX;
}

export interface BuiltGeometry {
  geometry: THREE.BufferGeometry | null;
  /** 细线模式的曲线：直接画线 */
  linePoints?: Vec3[];
  error?: string | null;
}

export function buildGeometry(params: GeometryParams): BuiltGeometry {
  switch (params.kind) {
    case 'mesh': return { geometry: buildMesh(params) };
    case 'solid':
    case 'extrude': return { geometry: buildSolid(params) };
    case 'box':
      return { geometry: new THREE.BoxGeometry(params.width, params.height, params.depth) };
    case 'sphere':
      // phiStart = -π/2：纹理的水平中心正好落在 +Z（正面）
      {
        const n = segmentsOf(params);
        return { geometry: new THREE.SphereGeometry(params.radius, n, Math.max(2, Math.round((n * 2) / 3)), -Math.PI / 2) };
      }
    case 'cylinder': {
      // thetaStart = -π：侧面纹理的中心朝向 +Z（正面）
      const g = new THREE.CylinderGeometry(params.radiusTop, params.radiusBottom, params.height, segmentsOf(params), 1, false, -Math.PI);
      remapCapUVs(g, params.radiusTop, params.radiusBottom);
      return { geometry: g };
    }
    case 'cone': {
      const g = new THREE.ConeGeometry(params.radius, params.height, segmentsOf(params), 1, false, -Math.PI);
      remapCapUVs(g, 0, params.radius);
      return { geometry: g };
    }
    case 'line':
      return { geometry: buildPolylineGeometry([params.start, params.end], params.thickness, false) };
    case 'polyline':
      return { geometry: params.road ? buildRoadGeometry(params, params.road) : buildPolylineGeometry(params.points, params.thickness, params.closed) };
    case 'curve': {
      const { points, error } = sampleCurve(params);
      if (error || points.length < 2) return { geometry: null, error: error ?? tr('曲线为空') };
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
    case 'mesh': {
      let min = Infinity;
      for (let i = 1; i < params.vertices.length; i += 3) min = Math.min(min, params.vertices[i]);
      return -min;
    }
    case 'solid':
    case 'extrude': return dimensions(params)[1] / 2;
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
