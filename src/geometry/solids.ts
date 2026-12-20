import * as T from 'three';
import { dimensions } from './profiles';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { ExtrudeParams, Point2, SolidParams } from '../types/scene';

const TAU = Math.PI * 2;
function extrude(shape: T.Shape, depth = 1) {
  return new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });
}

function profile({ points, depth, round }: ExtrudeParams) {
  const shape = new T.Shape();
  const pts = points.map((p) => new T.Vector2(...p));
  pts.forEach((p, i) => {
    const a = p.clone().lerp(pts[(i + pts.length - 1) % pts.length], round / 100);
    const b = p.clone().lerp(pts[(i + 1) % pts.length], round / 100);
    if (i === 0) shape.moveTo(a.x, a.y);
    else shape.lineTo(a.x, a.y);
    if (round) shape.quadraticCurveTo(p.x, p.y, b.x, b.y);
  });
  shape.closePath();
  return extrude(shape, depth);
}

function primitive(p: SolidParams): T.BufferGeometry {
  const k = p.detail / 100;
  const polygon = (pts: Point2[]) => extrude(new T.Shape(pts.map((pt) => new T.Vector2(...pt))));
  switch (p.type) {
    case 'rounded':
      return new RoundedBoxGeometry(p.width, p.height, p.depth, 4, k * Math.min(p.width, p.height, p.depth));
    case 'oval':
      return new T.SphereGeometry(1, 40, 24);
    case 'dome': {
      // 旋转四分之一圆及底部半径，底面封口。
      const arc = Array.from(
        { length: 17 },
        (_, i) => new T.Vector2(Math.cos((i * TAU) / 64), Math.sin((i * TAU) / 64)),
      );
      return new T.LatheGeometry([new T.Vector2(0, 0), ...arc], 40);
    }
    case 'capsule':
      return new T.CapsuleGeometry(0.5, k / (1 - k), 8, 32);
    case 'ring':
      return new T.TorusGeometry(1 - k / 2, k / 2, 16, 48);
    case 'tube': {
      const s = new T.Shape();
      s.absarc(0, 0, 1, 0, TAU, false);
      const hole = new T.Path();
      hole.absarc(0, 0, 1 - k, 0, TAU, true);
      s.holes.push(hole);
      return new T.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 24 }).rotateX(-Math.PI / 2);
    }
    case 'frustum':
      return new T.CylinderGeometry(k, 1, 1, 40);
    case 'polygon':
      return new T.CylinderGeometry(1, 1, 1, p.detail);
    case 'triangle':
      return polygon([
        [0, 0],
        [1, 0],
        [k, 1],
      ]);
    case 'wedge':
      return polygon([
        [0, 0],
        [1, 0],
        [1, k],
        [0, 1],
      ]);
    case 'trapezoid':
      return polygon([
        [0, 0],
        [1, 0],
        [(1 + k) / 2, 1],
        [(1 - k) / 2, 1],
      ]);
    case 'arch': {
      const s = new T.Shape();
      s.moveTo(-1, 0).lineTo(-1, 1);
      s.absarc(0, 1, 1, Math.PI, 0, true);
      s.lineTo(1, 0)
        .lineTo(1 - k, 0)
        .lineTo(1 - k, 1);
      s.absarc(0, 1, 1 - k, 0, Math.PI, false);
      s.lineTo(k - 1, 0);
      return new T.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 16 });
    }
    case 'elbow': {
      const section = new T.Shape();
      const r = k / (2 - k);
      section.absarc(0, 0, r, 0, TAU, false);
      const hole = new T.Path();
      hole.absarc(0, 0, r * 0.72, 0, TAU, true);
      section.holes.push(hole);
      const path = new T.CatmullRomCurve3(
        Array.from({ length: 17 }, (_, i) => new T.Vector3(Math.cos((i * TAU) / 64), Math.sin((i * TAU) / 64), 0)),
      );
      return new T.ExtrudeGeometry(section, { extrudePath: path, steps: 20, curveSegments: 12, bevelEnabled: false });
    }
    case 'star':
    case 'gear': {
      const s = new T.Shape();
      const gear = p.type === 'gear';
      for (let i = 0; i < p.detail; i++) {
        const tooth = gear
          ? [
              [0, 0.82],
              [0.14, 1],
              [0.56, 1],
              [0.7, 0.82],
            ]
          : [
              [0, 1],
              [0.5, 0.47],
            ];
        for (const [phase, r] of tooth) {
          const a = ((i + phase) * TAU) / p.detail;
          const x = r * Math.sin(a),
            y = r * Math.cos(a);
          if (i || phase) s.lineTo(x, y);
          else s.moveTo(x, y);
        }
      }
      if (gear) {
        const hole = new T.Path();
        hole.absarc(0, 0, 0.28, 0, TAU, false);
        s.holes.push(hole);
      }
      return extrude(s);
    }
  }
}

// 按三角面朝向投影到 3×2 的独立画区，避免拉伸侧面 UV 超出画布。
function paintUV(g: T.BufferGeometry) {
  const { position, uv } = g.attributes;
  const size = g.boundingBox!.getSize(new T.Vector3());
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1).sub(a);
    c.fromBufferAttribute(position, i + 2).sub(a);
    const n = b.cross(c);
    const u = Math.abs(n.x),
      v = Math.abs(n.y),
      w = Math.abs(n.z);
    const axis = w >= u && w >= v ? 0 : u >= v ? 1 : 2;
    const sign = [n.z, n.x, n.y][axis] < 0 ? -1 : 1;
    for (let j = i; j < i + 3; j++) {
      const { x, y, z } = a.fromBufferAttribute(position, j).divide(size);
      const s = axis === 1 ? -z * sign : axis === 0 ? x * sign : x;
      const t = axis === 2 ? -z * sign : y;
      uv.setXY(j, (axis + 0.5 + s * 0.98) / 3, (sign > 0 ? 0.75 : 0.25) + t * 0.49);
    }
  }
}

export function buildSolid(p: SolidParams | ExtrudeParams) {
  const base = p.kind === 'extrude' ? profile(p) : primitive(p);
  const g = base.index ? base.toNonIndexed() : base;
  if (base !== g) base.dispose();
  g.clearGroups();
  g.center();
  const [width, height, depth] = dimensions(p);
  const size = g.boundingBox!.getSize(new T.Vector3());
  // 给轮廓倒圆后仍保持标注的外形尺寸和落地高度。
  g.scale(width / size.x, height / size.y, depth / size.z);
  paintUV(g);
  return g;
}
