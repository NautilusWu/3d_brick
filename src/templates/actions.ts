import { tr } from '../i18n/language';
import { flushPendingWorkspace } from '../blocks/pendingWorkspace';
import type { SceneObject } from '../types/scene';
import { commit, placementFor, getState, store, toast, topLevelSelection } from '../scene/store';
import { descendantIds, MAX_OBJECTS } from '../scene/factory';
import {
  instantiateTemplate,
  loadTemplate,
  rootOfTemplate,
  saveTemplate,
  templateFromSelection,
  templateRadius,
  type Template,
} from './template';

/**
 * 模板相关的操作（会修改场景，都可以撤销）。
 * 放入模板时只添加新物体，不会覆盖或改动场景里已有的物体。
 */

function tooMany(extra: number): boolean {
  const n = getState().project.objects.length;
  if (n + extra > MAX_OBJECTS) {
    toast(tr('物体太多啦：这个模板有 {0} 个零件，场景最多 {1} 个（现在有 {2} 个）', extra, MAX_OBJECTS, n), 'error');
    return true;
  }
  return false;
}

/** 把模板放进场景（自动找一块空地），返回新的根物体 id */
export function insertTemplate(t: Pick<Template, 'objects' | 'name'>): string | null {
  if (getState().runState !== 'idle') {
    toast(tr('程序运行中，先点“重置”再添加哦'), 'info');
    return null;
  }
  if (tooMany(t.objects.length)) return null;
  const spot = placementFor(templateRadius(t));
  if (!spot) return null;
  const objects = instantiateTemplate(t, spot);
  const rootId = objects.find((o) => !o.parentId)!.id;
  commit((p) => ({ ...p, objects: [...p.objects, ...objects] }));
  store.set({ selectedIds: [rootId], mode: 'build' });
  toast(tr('放进了“{0}”（{1} 个零件）。第一次点选中整体，再点进入零件', t.name, objects.length), 'success');
  return rootId;
}

/**
 * 用模板替换选中的零件：新零件放在原来的位置、朝向和所在组合里，原来的零件被删除。
 */
export function replaceSelectedWith(t: Template): string | null {
  const s = getState();
  if (s.selectedIds.length !== 1) {
    toast(tr('先选中一个要被替换的零件'), 'info');
    return null;
  }
  const target = s.project.objects.find((o) => o.id === s.selectedIds[0]);
  if (!target) return null;
  const removed = new Set([target.id, ...descendantIds(s.project.objects, target.id)]);
  if (tooMany(t.objects.length - removed.size)) return null;
  const fresh = instantiateTemplate(t);
  const root = fresh.find((o) => !o.parentId)!;
  root.parentId = target.parentId;
  root.position = [...target.position];
  root.rotation = [...target.rotation];
  commit((p) => {
    const index = p.objects.findIndex((o) => o.id === target.id);
    const kept = p.objects.filter((o) => !removed.has(o.id));
    const at = Math.min(index, kept.length);
    return { ...p, objects: [...kept.slice(0, at), ...fresh, ...kept.slice(at)] };
  });
  store.set({ selectedIds: [root.id] });
  toast(tr('把“{0}”换成了“{1}”', target.name, t.name), 'success');
  return root.id;
}

/** 把选中的物体保存为“我的模板” */
export function saveSelectionAsTemplate(name: string, emoji = '⭐', signals: string[] = []): Template | null {
  flushPendingWorkspace();
  const s = getState();
  if (!s.selectedIds.length) {
    toast(tr('先选中要保存的物体（可以按住 Shift 多选）'), 'info');
    return null;
  }
  try {
    const t = templateFromSelection(s.project.objects, [...s.selectedIds, ...signals], name.trim() || tr('我的模板'), emoji);
    const err = saveTemplate(t);
    if (err) {
      toast(err, 'error');
      return null;
    }
    toast(tr('保存成模板“{0}”啦！在“📚 模板库 → 我的模板”里可以找到', t.name), 'success');
    return t;
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), 'error');
    return null;
  }
}

/** 编辑“我的模板”：放进场景，改好以后点“更新模板”覆盖保存 */
export function editMyTemplate(id: string) {
  try {
    const t = loadTemplate(id);
    const rootId = insertTemplate(t);
    if (rootId) {
      store.set({ editingAsset: null, editingTemplate: { templateId: id, rootId }, showTemplates: false });
      toast(tr('正在编辑模板“{0}”：改好后在右边点“💾 更新模板”', t.name), 'info');
    }
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), 'error');
  }
}

/** 把正在编辑的模板用场景里的新样子覆盖保存 */
export function updateEditingTemplate(): boolean {
  flushPendingWorkspace();
  const s = getState();
  const edit = s.editingTemplate;
  if (!edit) return false;
  const root = s.project.objects.find((o) => o.id === edit.rootId);
  if (!root) {
    toast(tr('场景里找不到正在编辑的模板了（可能被删除了）'), 'error');
    store.set({ editingTemplate: null });
    return false;
  }
  try {
    const old = loadTemplate(edit.templateId);
    const fresh = templateFromSelection(s.project.objects, [root.id], old.name, old.emoji);
    const err = saveTemplate({ ...fresh, id: old.id, createdAt: old.createdAt });
    if (err) {
      toast(err, 'error');
      return false;
    }
    toast(tr('模板“{0}”更新好了', old.name), 'success');
    return true;
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), 'error');
    return false;
  }
}

/** 选中的物体是不是正在编辑的模板 */
export function isEditingRoot(objects: SceneObject[], selectedIds: string[], edit: { rootId: string } | null): boolean {
  if (!edit || selectedIds.length !== 1) return false;
  const tops = topLevelSelection(objects, selectedIds);
  return tops[0] === edit.rootId;
}

export { rootOfTemplate };
