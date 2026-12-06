import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Vector3 } from 'three';
import type { PolylineParams } from '../types/scene';

/** Extrude a cross-section along the same spline the cars drive. */
export function buildRoadGeometry(params: PolylineParams, road: NonNullable<PolylineParams['road']>) {
  const curve = new CatmullRomCurve3(params.points.map(p => new Vector3(...p)), params.closed, 'centripetal');
  const spans = params.points.length - (params.closed ? 0 : 1);
  const from = road.from / spans;
  const to = road.to / spans;
  const steps = Math.max(8, Math.min(2400, Math.ceil((to - from) * curve.getLength() / 1.8)));
  const half = road.width / 2;
  const edge = Math.min(0.35, half * 0.12);
  const stripe = Math.min(0.12, half * 0.12);
  const sections = [
    [-half, -road.depth], [-half, 0], [-half + edge, 0],
    [-half + edge + stripe, 0], [half - edge - stripe, 0],
    [half - edge, 0], [half, 0], [half, -road.depth],
  ];
  const geometry = new BufferGeometry();
  const positions: number[] = [];
  const bands = [2, 3, 1, 0, 1, 3, 2, 2];
  const rows = Array.from({ length: steps + 1 }, (_, i) => {
    const t = from + (to - from) * i / steps;
    const center = curve.getPoint(t);
    const forward = curve.getTangent(t);
    const right = new Vector3(forward.z, 0, -forward.x).normalize();
    return sections.map(([x, y]) => [center.x + right.x * x, center.y + y, center.z + right.z * x]);
  });
  for (let band = 0; band < sections.length; band++) {
    const start = positions.length / 3;
    const next = (band + 1) % sections.length;
    for (let i = 0; i < steps; i++) {
      positions.push(...rows[i][band], ...rows[i + 1][band], ...rows[i][next],
        ...rows[i][next], ...rows[i + 1][band], ...rows[i + 1][next]);
    }
    geometry.addGroup(start, positions.length / 3 - start, bands[band]);
  }
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}
