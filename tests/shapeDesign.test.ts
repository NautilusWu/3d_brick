import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { solidParams, solidTypes, profileError, readProfile } from '../src/geometry/profiles';
import { buildGeometry } from '../src/geometry/buildGeometry';
import { createEmptyProject, createObject } from '../src/scene/factory';
import { footprintRadius } from '../src/scene/footprint';
import { normalizeProject } from '../src/storage/projectIO';
import { shapeFile, validAssetName, normalizeAsset } from '../src/storage/assets';
import { instantiateTemplate, templateFromSelection } from '../src/templates/template';
import type { Point2 } from '../src/types/scene';

describe('形状设计', () => {
  it.each(solidTypes)('生成 %s、表面 UV、占地、重新载入', (type) => {
    const params = solidParams(type, { width: 4, height: 3, depth: 2 });
    const obj = createObject('solid', { params });
    const g = buildGeometry(params).geometry!;
    expect(obj.position[1]).toBeCloseTo(1.5);
    const size = g.boundingBox!.getSize(new Vector3());
    expect(size.distanceTo(new Vector3(4, 3, 2))).toBeLessThan(0.00001);
    expect(g.attributes.uv.array.every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(g.attributes.normal.array.every(Number.isFinite)).toBe(true);
    expect(footprintRadius([obj], obj.id)).toBeGreaterThanOrEqual(2);
    expect(normalizeProject({ objects: [obj] }).objects[0].params).toEqual(params);
    g.dispose();
  });

  it('设计、作品和模板均保留可编辑的控制点和厚度，形状副本不带脚本', () => {
    const params = readProfile({
      points: [
        [-2, -1],
        [2, -1],
        [1, 1],
        [0, 0],
        [-2, 1],
      ],
      depth: 2.25,
      round: 12,
    });
    const obj = createObject('extrude', {
      params,
      script: { workspace: {} },
      faces: { surface: 'data:image/png;base64,AA==' },
    });
    const file = shapeFile(obj, '车头');
    const saved = normalizeAsset('myshapes', JSON.parse(JSON.stringify(file)));
    expect(saved).toEqual(file);
    expect(file.object.script).toBeNull();
    const project = normalizeProject({ ...createEmptyProject(), objects: [obj] });
    const tpl = templateFromSelection(project.objects, [obj.id], '车头');
    const [copy] = instantiateTemplate(tpl);
    expect(copy.params).toEqual(params);
    expect(copy.params).not.toBe(params);
    expect(copy.script).toEqual(obj.script);
    expect(copy.faces).toEqual(obj.faces);
    expect(buildGeometry(params).geometry!.boundingBox!.max.z).toBeCloseTo(1.125);
  });

  it('拒绝无效轮廓、越界厚度和非法文件名', () => {
    const broken: Point2[][] = [
      [],
      [
        [0, 0],
        [1, 1],
        [2, 2],
      ],
      [
        [0, 0],
        [1, 1],
        [0, 1],
        [1, 0],
      ],
      [
        [0, 0],
        [1, 1],
        [1, 1],
      ],
      [
        [0, 0],
        [1, 1],
        [Infinity, 0],
      ],
      [
        [0, 0],
        [2, 0],
        [1, 0],
        [0, 1],
      ],
    ];
    for (const points of broken) {
      expect(profileError(points)).toBeTruthy();
      expect(() => readProfile({ points, depth: 1 })).toThrow();
    }
    expect(() =>
      readProfile({
        points: [
          [0, 0],
          [1, 0],
          [0, 1],
        ],
        depth: 0,
      }),
    ).toThrow();
    for (const name of ['../a.shape.json', 'NUL.shape.json', 'a.template.json', 'a:b.shape.json', '.shape.json']) {
      expect(validAssetName('myshapes', name)).toBe(false);
    }
  });
});
