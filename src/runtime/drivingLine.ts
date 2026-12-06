import { CatmullRomCurve3, Vector3 } from 'three';
import type { PolylineParams, Vec3 } from '../types/scene';

const SAMPLES = 320;
const BRAKE = 11;
const ACCELERATE = 6;

export function drivingLine(points: Vec3[], topSpeed: number, limits: PolylineParams['speedLimits'] = []) {
  const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)), true, 'centripetal');
  curve.arcLengthDivisions = Math.max(SAMPLES * 4, points.length * 35);
  const length = curve.getLength();
  if (!Number.isFinite(length) || length < 0.1) return null;

  const count = Math.max(SAMPLES, Math.min(2400, Math.ceil(length / 0.9)));
  const step = length / count;
  const limitAt = (fraction: number) => limits.reduce((speed, zone) =>
    fraction * 100 >= zone.from && fraction * 100 <= zone.to ? Math.min(speed, zone.speed) : speed, topSpeed);
  const tangents = Array.from({ length: count }, (_, i) => curve.getTangentAt(i / count));
  const speeds = tangents.map((_, i) => {
    const before = tangents[(i + count - 1) % count];
    const after = tangents[(i + 1) % count];
    const curvature = before.angleTo(after) / (2 * step);
    // 窄弯限制速度，让车辆在同一条路线上自然地减速与加速。
    return Math.min(limitAt(i / count), Math.sqrt(13 / Math.max(0.0001, curvature)));
  });

  // 在闭合赛道上多扫一圈，把跨过起终点的刹车距离也算进去。
  for (let i = count * 2 - 1; i >= 0; i--) {
    const here = i % count;
    const next = speeds[(i + 1) % count];
    speeds[here] = Math.min(speeds[here], Math.sqrt(next * next + 2 * BRAKE * step));
  }
  for (let i = 0; i < count * 2; i++) {
    const here = (i + 1) % count;
    const previous = speeds[i % count];
    speeds[here] = Math.min(speeds[here], Math.sqrt(previous * previous + 2 * ACCELERATE * step));
  }

  const wrap = (distance: number) => ((distance % length) + length) % length;
  return {
    length,
    speed(distance: number) {
      const index = wrap(distance) / step;
      const i = Math.floor(index);
      return Math.min(limitAt(index / count), speeds[i % count] + (speeds[(i + 1) % count] - speeds[i % count]) * (index - i));
    },
    pose(distance: number, offset: number) {
      const progress = wrap(distance) / length;
      const point = curve.getPointAt(progress);
      const forward = curve.getTangentAt(progress);
      const yaw = Math.atan2(forward.x, forward.z);
      return {
        x: point.x + Math.cos(yaw) * offset,
        y: point.y,
        z: point.z - Math.sin(yaw) * offset,
        yaw: yaw * 180 / Math.PI,
        pitch: -Math.atan2(forward.y, Math.hypot(forward.x, forward.z)) * 180 / Math.PI,
      };
    },
  };
}
