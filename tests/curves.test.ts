import { describe, expect, it } from 'vitest';
import { detectCurveVariables, sampleCurve, MAX_CURVE_SAMPLES } from '../src/geometry/curves';
import { curveFromPreset } from '../src/scene/factory';
import { buildGeometry } from '../src/geometry/buildGeometry';

describe('参数曲线', () => {
  it('螺旋线预设：半径为 R，高度随 t 增加（z 朝上 → three 的 y）', () => {
    const p = curveFromPreset('helix');
    const { points, error } = sampleCurve(p);
    expect(error).toBeNull();
    expect(points.length).toBe(p.samples + 1);
    for (const [x, , z] of points) expect(Math.hypot(x, z)).toBeCloseTo(p.variables.R, 5);
    expect(points[points.length - 1][1]).toBeCloseTo(p.variables.h * 8 * Math.PI, 5);
  });

  it('修改参数会改变曲线', () => {
    const p = curveFromPreset('helix');
    const a = sampleCurve(p).points;
    const b = sampleCurve({ ...p, variables: { ...p.variables, R: 2 } }).points;
    expect(Math.hypot(b[0][0], b[0][2])).toBeCloseTo(2);
    expect(a[0][0]).not.toBeCloseTo(b[0][0]);
  });

  it('所有预设都能生成曲线与管状几何体', () => {
    for (const id of ['helix', 'circle', 'sine', 'heart', 'rose', 'knot']) {
      const p = { ...curveFromPreset(id), tube: true };
      expect(sampleCurve(p).error).toBeNull();
      const built = buildGeometry(p);
      expect(built.geometry).not.toBeNull();
      expect(built.geometry!.getAttribute('position').count).toBeGreaterThan(100);
    }
  });

  it('检测自定义参数', () => {
    expect(detectCurveVariables({ xExpr: 'R*cos(t)', yExpr: 'R*sin(t)', zExpr: 'h*t' })).toEqual(['R', 'h']);
  });

  it('错误的公式给出友好提示而不是崩溃', () => {
    const p = { ...curveFromPreset('circle'), xExpr: 'cos(t' };
    expect(sampleCurve(p).error).toMatch(/括号/);
    expect(buildGeometry(p).geometry).toBeNull();
  });

  it('限制采样点数量', () => {
    const p = { ...curveFromPreset('circle'), samples: 1e9, closed: false };
    expect(sampleCurve(p).points.length).toBeLessThanOrEqual(MAX_CURVE_SAMPLES + 1);
  });
});
