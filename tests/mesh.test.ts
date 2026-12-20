import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { buildMesh, readMesh } from '../src/geometry/mesh';
import { createObject } from '../src/scene/factory';
import { footprintRadius } from '../src/scene/footprint';
import { normalizeProject } from '../src/storage/projectIO';
import { packProject } from '../src/storage/projectImages';

const params = readMesh({
  vertices: [0, 0, 0, 3, 0, 0, 0, -2, 0, 0, 0, 4],
  triangles: [0, 1, 2, 1, 0, 3],
  crease: 60,
});

describe('曲面网格', () => {
  it('拒绝越界索引、不完整三角面和无效顶点', () => {
    for (const triangles of [[0, 1], [0, 1, -1], [0, 1, 4], [0.1, 1, 2]]) {
      expect(() => readMesh({ ...params, triangles })).toThrow();
    }
    expect(() => readMesh({ ...params, vertices: [0, 1, NaN, ...params.vertices] })).toThrow();
  });

  it('零度和小角度保留硬边，大角度在共用顶点处平滑', () => {
    for (const crease of [0, 60, 100]) {
      const g = buildMesh({ ...params, crease });
      const n = new Vector3().fromBufferAttribute(g.attributes.normal, 0);
      expect(n.length()).toBeCloseTo(1);
      expect(n.z).toBeCloseTo(crease === 100 ? -Math.SQRT1_2 : -1);
      g.dispose();
    }
  });

  it('保留发光、摄影棚和网格数据，并用顶点计算落点和占地', () => {
    const obj = createObject('mesh', { params });
    obj.material.glow = 2.5;
    expect(obj.position[1]).toBe(2);
    expect(footprintRadius([obj], obj.id)).toBeGreaterThanOrEqual(4);
    const project = normalizeProject({ objects: [obj], stage: { backdrop: 'studio' } });
    const copy = normalizeProject(JSON.parse(JSON.stringify(packProject(project))));
    expect(copy.objects[0].params).toEqual(params);
    expect(copy.objects[0].material.glow).toBe(2.5);
    expect(copy.stage?.backdrop).toBe('studio');
  });
});
