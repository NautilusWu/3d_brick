import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject } from '../src/scene/factory';
import { planBrowserSave } from '../src/storage/projectIO';
import { claimDraftWindow } from '../src/storage/draftWindow';

describe('浏览器作品的写入目标', () => {
  const project = createEmptyProject('环湾');
  const existing = { id: project.meta.id, updatedAt: Date.now() + 10000 };

  it('切换作品或从磁盘导入同 ID 作品时保留原记录', () => {
    for (const plan of [
      planBrowserSave(project, existing, existing, true),
      planBrowserSave(project, undefined, existing, false),
    ]) {
      expect(plan.copy).toBe(true);
      expect(plan.update).toBe(false);
      expect(plan.data.meta.id).not.toBe(project.meta.id);
      expect(plan.data.meta.name).toBe(project.meta.name);
    }
  });

  it('明确保存当前版本时，更新同一条记录并推进版本号', () => {
    const first = planBrowserSave(project, undefined, undefined, false);
    expect(first.copy || first.update).toBe(false);
    expect(first.data.meta.id).toBe(project.meta.id);
    const next = planBrowserSave(project, existing, existing, false);
    expect(next.update).toBe(true);
    expect(next.data.meta.id).toBe(existing.id);
    expect(next.data.meta.updatedAt).toBeGreaterThan(existing.updatedAt);
  });

  it('打开后记录被删除或在另一窗口被更新，自动另存副本', () => {
    for (const current of [undefined, { ...existing, updatedAt: existing.updatedAt + 1 }]) {
      const plan = planBrowserSave(project, existing, current, false);
      expect(plan.copy).toBe(true);
      expect(plan.data.meta.id).not.toBe(existing.id);
      expect(plan.update).toBe(false);
    }
  });

  it('磁盘作品重复保存到浏览器副本时保持两个 ID 独立', () => {
    const source = { ...existing, id: 'browser-copy' };
    const plan = planBrowserSave(project, source, source, false);
    expect(plan.data.meta.id).toBe(source.id);
    expect(project.meta.id).toBe(existing.id);
  });
});

describe('窗口草稿', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('复制的标签页获取独立位置，原窗口刷新后仍认领原来的草稿', async () => {
    let session = '';
    const held = new Set<string>();
    vi.stubGlobal('sessionStorage', {
      getItem: () => session,
      setItem: (_key: string, value: string) => { session = value; },
    });
    vi.stubGlobal('navigator', { locks: {
      request: async (name: string, _: unknown, cb: (lock: object | null) => void) => {
        if (held.has(name)) return cb(null);
        held.add(name);
        return cb({});
      },
    } });
    const a = await claimDraftWindow();
    expect(session).toBe(a.key);
    const duplicate = await claimDraftWindow(a.key);
    expect(duplicate.key).not.toBe(a.key);
    expect(duplicate.inherit).toBe(a.key);
    session = '';
    const blank = await claimDraftWindow(a.key);
    expect(blank.key).not.toBe(a.key);
    expect(blank.inherit).toBeUndefined();
    held.clear();
    session = a.key;
    expect((await claimDraftWindow(duplicate.key)).key).toBe(a.key);
  });
  it('没有浏览器锁时，复制已有内容到独立位置', async () => {
    vi.stubGlobal('sessionStorage', { getItem: () => 'old', setItem: vi.fn() });
    vi.stubGlobal('navigator', {});
    const next = await claimDraftWindow('another');
    expect(next.key).not.toBe('old');
    expect(next.inherit).toBe('old');
  });
});
