import { describe, expect, it } from 'vitest';
import { createEmptyProject, createObject } from '../src/scene/factory';
import { importProjectFile, normalizeProject, projectBlob } from '../src/storage/projectIO';
import { packProject } from '../src/storage/projectImages';

const a = 'data:image/png;base64,QQ==';
const b = 'data:image/png;base64,Qg==';

describe('作品图片表', () => {
  it('单张图片维持原格式，重复的面、曲面和表情可无损往返，积木里的文本保持原样', async () => {
    const p = createEmptyProject();
    const box = createObject('box', { faces: { front: a, top: b }, script: { workspace: { text: a } } });
    p.objects.push(box);
    expect(packProject(p)).toBe(p);
    expect(await importProjectFile(projectBlob(p))).toEqual(p);
    box.expressions = [{ id: 'smile', name: '笑脸', data: a }];
    p.objects.push(createObject('sphere', { faces: { surface: b } }));
    const before = structuredClone(p);
    const file = projectBlob(p);
    expect(JSON.parse(await file.text())).toMatchObject({
      version: 2, images: [a, b], objects: [
        { faces: { front: 0, top: 1 }, expressions: [{ data: 0 }], script: { workspace: { text: a } } },
        { faces: { surface: 1 } },
      ],
    });
    expect(p).toEqual(before);
    expect(await importProjectFile(file)).toEqual(before);
    expect(normalizeProject(structuredClone(packProject(p)))).toEqual(before);
  });

  it('精简存档中的单张绘画和独立表情也能恢复', async () => {
    const project = createEmptyProject();
    project.objects = Array.from({ length: 2000 }, () => createObject('box'));
    project.objects[0].faces = { front: a };
    project.objects[1].expressions = [{ id: 'test', name: 'smile', data: b }];
    const file = projectBlob(project);
    const back = await importProjectFile(file);
    expect(back.objects.slice(0, 2)).toEqual(project.objects.slice(0, 2));
    expect(normalizeProject(structuredClone(packProject(project))).objects[0].faces?.front).toBe(a);
  });

  it('图片去重后再检查文件大小，重复使用同一大图可以正常保存', async () => {
    const p = createEmptyProject();
    const front = 'data:image/png;base64,' + 'A'.repeat(512 * 1024);
    p.objects = Array.from({ length: 42 }, () => createObject('box', { faces: { front } }));
    const file = projectBlob(p);
    expect(file.size).toBeLessThan(600 * 1024);
    const back = await importProjectFile(file);
    expect(back.objects).toHaveLength(42);
    expect(back.objects.every((o) => o.faces?.front === front)).toBe(true);
  });

  it('拒绝无效的版本、图片表和越界引用，空白面仍能读取', () => {
    const raw = { version: 2, images: [a], objects: [{ kind: 'box', faces: { front: 0, left: null } }] };
    expect(normalizeProject(raw).objects[0].faces).toEqual({ front: a });
    expect(() => normalizeProject({ ...raw, version: 1.5 })).toThrow(/版本/);
    expect(() => normalizeProject({ ...raw, images: ['https://invalid.local/test'] })).toThrow(/图片表/);
    for (const front of [-1, 0.5, 1, '0']) {
      const objects = [{ kind: 'box', faces: { front } }];
      expect(() => normalizeProject({ ...raw, objects })).toThrow(/图片引用/);
    }
    const objects = [{ kind: 'box', expressions: [{ data: 1 }] }];
    expect(() => normalizeProject({ ...raw, objects })).toThrow(/图片引用/);
  });
});
