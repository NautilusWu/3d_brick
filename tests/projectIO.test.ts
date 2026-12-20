import { describe, expect, it } from 'vitest';
import { importProjectFile, normalizeProject, projectBlob } from '../src/storage/projectIO';
import { createEmptyProject, createObject, curveFromPreset, MAX_OBJECTS } from '../src/scene/factory';

describe('项目数据读写', () => {
  it('保存再读取后数据保持不变（包含曲线公式、纹理、程序）', () => {
    const p = createEmptyProject('测试');
    const box = createObject('box', { faces: { front: 'data:image/png;base64,AAAA' } });
    box.expressions = [{ id: 'e1', name: '我的表情1', data: 'data:image/png;base64,BBBB' }];
    box.script = { workspace: { blocks: { blocks: [{ type: 'event_click' }] } } };
    const curve = createObject('curve', { params: { ...curveFromPreset('helix'), tube: true } });
    const group = createObject('group');
    const child = createObject('sphere', { parentId: group.id });
    p.objects = [box, curve, group, child];
    const back = normalizeProject(JSON.parse(JSON.stringify(p)));
    expect(back).toEqual(p);
  });

  it('修复损坏的数据', () => {
    const raw = {
      app: 'shapecraft-3d',
      version: 1,
      objects: [
        { id: 'a', kind: 'box', position: [1, 'x', 3], color: 'red', params: { width: -1 }, faces: { front: 'javascript:alert(1)' } },
        { id: 'a', kind: 'sphere' }, // 重复 id
        { id: 'b', kind: 'unknown' }, // 未知类型
        { id: 'c', kind: 'sphere', parentId: 'nope' }, // 父级不存在
        { id: 'g1', kind: 'group', parentId: 'g2' },
        { id: 'g2', kind: 'group', parentId: 'g1' }, // 循环
        null,
      ],
    };
    const p = normalizeProject(raw);
    expect(p.objects.map((o) => o.id)).toEqual(['a', 'c', 'g1', 'g2']);
    expect(p.objects[0].position).toEqual([1, 0, 3]);
    expect(p.objects[0].color).toMatch(/^#/);
    expect(p.objects[0].faces?.front).toBeUndefined();
    expect(p.objects[1].parentId).toBeNull();
    expect(p.objects.filter((o) => o.kind === 'group').some((o) => o.parentId === null)).toBe(true);
  });

  it('拒绝不是作品的文件', () => {
    expect(() => normalizeProject(null)).toThrow();
    expect(() => normalizeProject({ app: 'other', objects: [] })).toThrow();
    expect(() => normalizeProject({ app: 'shapecraft-3d', version: 99, objects: [] })).toThrow(/更新版本/);
  });

  it('达到场景上限的作品文件可完整载入，超限时拒绝载入', async () => {
    const p = createEmptyProject('大型场景');
    const parent = createObject('group');
    p.objects = Array.from({ length: MAX_OBJECTS - 1 }, () => createObject('box', { parentId: parent.id }));
    p.objects.push(parent);
    expect(MAX_OBJECTS).toBe(20_000);
    p.objects[0].material.glow = 2;
    p.objects[0].rotation[0] = 60;
    p.objects[1].scale[1] = 2;
    p.objects[1].visible = false;
    p.objects[2].faces = p.objects[3].faces = { front: 'data:image/png;base64,AA==' };
    const file = new File([JSON.stringify(p)], 'large.shapecraft.json');
    const packed = projectBlob(p);
    expect(packed.size).toBeLessThan(file.size * 0.75);
    const back = await importProjectFile(packed);
    expect(back.objects).toEqual(p.objects);

    expect(() => normalizeProject({ ...p, objects: [...p.objects, createObject('box')] })).toThrow(String(MAX_OBJECTS));
  });
});

describe('曲面绘画数据', () => {
  it('球的“表面”绘画会被保存，长方体不接受“表面”，线段不接受任何绘画', () => {
    const p = createEmptyProject('t');
    const ball = createObject('sphere', { faces: { surface: 'data:image/png;base64,QQ==' } });
    const raw = JSON.parse(JSON.stringify(p));
    raw.objects = [
      ball,
      { ...createObject('box'), faces: { surface: 'data:image/png;base64,QQ==', front: 'data:image/png;base64,Qg==' } },
      { ...createObject('line'), faces: { surface: 'data:image/png;base64,QQ==' } },
    ];
    const back = normalizeProject(raw);
    expect(back.objects[0].faces).toEqual({ surface: 'data:image/png;base64,QQ==' });
    expect(back.objects[1].faces).toEqual({ front: 'data:image/png;base64,Qg==' });
    expect(back.objects[2].faces).toBeUndefined();
  });
});
