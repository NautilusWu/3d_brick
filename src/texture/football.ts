import { Vector3 } from 'three';
import { paintCanvasSize } from '../types/scene';

let texture: string | undefined;

/** 把截角二十面体的 12 个五边形画到球的展开图上。 */
export function footballDataURL(): string | null {
  if (texture) return texture;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const [width, height] = paintCanvasSize('surface');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#182331';

  const phi = (1 + Math.sqrt(5)) / 2;
  const vertices: Vector3[] = [];
  for (const a of [-1, 1]) {
    for (const b of [-phi, phi]) {
      vertices.push(new Vector3(0, a, b), new Vector3(a, b, 0), new Vector3(b, 0, a));
    }
  }

  for (const center of vertices) {
    const outward = center.clone().normalize();
    const tangent = new Vector3(0, 1, 0).cross(outward).normalize();
    const bitangent = outward.clone().cross(tangent);
    const angle = (p: Vector3) => Math.atan2(p.dot(bitangent), p.dot(tangent));
    const corners = vertices.filter((p) => Math.abs(p.distanceToSquared(center) - 4) < 0.001)
      .sort((a, b) => angle(a) - angle(b))
      .map((p) => center.clone().lerp(p, 1 / 3).normalize());

    const centerU = (Math.atan2(center.z, -center.x) + Math.PI / 2) / (2 * Math.PI);
    const outline = corners.flatMap((corner, i) =>
      Array.from({ length: 8 }, (_, j) => {
        const point = corner.clone().lerp(corners[(i + 1) % corners.length], j / 8).normalize();
        const u = (Math.atan2(point.z, -point.x) + Math.PI / 2) / (2 * Math.PI);
        return [(u - Math.round(u - centerU)) * width, Math.acos(point.y) / Math.PI * height] as const;
      }),
    );
    for (const offset of [-width, 0, width]) {
      ctx.beginPath();
      outline.forEach(([x, y], i) => i ? ctx.lineTo(x + offset, y) : ctx.moveTo(x + offset, y));
      ctx.closePath();
      ctx.fill();
    }
  }
  texture = canvas.toDataURL('image/png');
  return texture;
}
