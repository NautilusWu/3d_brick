import { useSyncExternalStore } from 'react';
import type {
  FaceName,
  GeometryParams,
  ObjectKind,
  Project,
  SceneObject,
  TransformMode,
  WorkMode,
} from '../types/scene';
import { createEmptyProject, createObject, descendantIds, MAX_OBJECTS, uid } from './factory';
import { centroid, fromMatrix, toMatrix } from './transforms';
import { disposeObjectTextures } from '../texture/faceTextures';

/* ------------------------- 一个极小的状态容器 ------------------------- */

type Listener = () => void;

function createStore<T>(initial: T) {
  let state = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => state,
    set(patch: Partial<T> | ((s: T) => Partial<T>)) {
      const p = typeof patch === 'function' ? patch(state) : patch;
      state = { ...state, ...p };
      listeners.forEach((l) => l());
    },
    subscribe(l: Listener) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

export type RunState = 'idle' | 'running' | 'stopped';

export interface AppState {
  project: Project;
  selectedIds: string[];
  mode: WorkMode;
  transformMode: TransformMode;
  snap: boolean;
  paintFace: FaceName;
  /** 编程模式下正在编辑哪个角色 */
  codeTargetId: string | null;
  past: Project[];
  future: Project[];
  lastCoalesce: { key: string; time: number } | null;
  runState: RunState;
  /** 运行时的外观变化（颜色、表情、显示）发生时 +1，触发重绘 */
  runtimeVersion: number;
  toast: Toast | null;
  showExamples: boolean;
  showOpen: boolean;
  guideOpen: boolean;
  lastSavedAt: number | null;
}

const HISTORY_LIMIT = 80;

export const store = createStore<AppState>({
  project: createEmptyProject(),
  selectedIds: [],
  mode: 'build',
  transformMode: 'translate',
  snap: true,
  paintFace: 'front',
  codeTargetId: null,
  past: [],
  future: [],
  lastCoalesce: null,
  runState: 'idle',
  runtimeVersion: 0,
  toast: null,
  showExamples: false,
  showOpen: false,
  guideOpen: true,
  lastSavedAt: null,
});

export function useStore<R>(selector: (s: AppState) => R): R {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()));
}

export const getState = store.get;

/* ------------------------------- 提示 ------------------------------- */

let toastId = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = ++toastId;
  store.set({ toast: { id, text, kind } });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (store.get().toast?.id === id) store.set({ toast: null });
  }, 2600);
}

/* ------------------------------- 修改 ------------------------------- */

export interface CommitOptions {
  /** 相同 key 的连续修改合并为一步撤销 */
  coalesce?: string;
  /** false：不进入撤销历史 */
  history?: boolean;
}

export function commit(updater: (p: Project) => Project, opts: CommitOptions = {}) {
  const s = store.get();
  if (s.runState !== 'idle') {
    toast('程序运行中，先点“重置”再修改哦', 'info');
    return;
  }
  const next = updater(s.project);
  if (next === s.project) return;
  const now = Date.now();
  const merge =
    opts.history === false ||
    (opts.coalesce && s.lastCoalesce && s.lastCoalesce.key === opts.coalesce && now - s.lastCoalesce.time < 1500);
  store.set({
    project: next,
    past: merge ? s.past : [...s.past, s.project].slice(-HISTORY_LIMIT),
    future: merge ? s.future : [],
    lastCoalesce: opts.coalesce ? { key: opts.coalesce, time: now } : null,
  });
}

const mapObjects = (p: Project, fn: (o: SceneObject) => SceneObject): Project => ({
  ...p,
  objects: p.objects.map(fn),
});

export function getObject(id: string | null | undefined): SceneObject | undefined {
  if (!id) return undefined;
  return store.get().project.objects.find((o) => o.id === id);
}

export function addObject(
  kind: ObjectKind,
  opts: Parameters<typeof createObject>[1] = {},
): string | null {
  const { project } = store.get();
  if (project.objects.length >= MAX_OBJECTS) {
    toast(`物体太多啦（最多 ${MAX_OBJECTS} 个）`, 'error');
    return null;
  }
  const obj = createObject(kind, opts);
  // 新物体稍微错开，避免叠在一起
  if (!opts.position && !opts.parentId) {
    // 从中心向外一圈圈找一个离其它物体足够远的空位
    const taken = project.objects.filter((o) => !o.parentId).map((o) => o.position);
    const isFree = (x: number, z: number) => taken.every((p) => Math.hypot(p[0] - x, p[2] - z) > 2.6);
    let spot: [number, number] = [0, 0];
    search: for (let ring = 0; ring < 12; ring++) {
      const r = ring * 1.5;
      const steps = ring === 0 ? 1 : 8 + ring * 2;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2 + Math.PI / 2; // 优先放在前面（靠近镜头）
        const x = Math.round(Math.cos(a) * r * 2) / 2;
        const z = Math.round(Math.sin(a) * r * 2) / 2;
        if (isFree(x, z)) {
          spot = [x, z];
          break search;
        }
      }
    }
    obj.position = [spot[0], obj.position[1], spot[1]];
  }
  commit((p) => ({ ...p, objects: [...p.objects, obj] }));
  store.set({ selectedIds: [obj.id] });
  return obj.id;
}

export function updateObject(
  id: string,
  patch: Partial<SceneObject> | ((o: SceneObject) => Partial<SceneObject>),
  opts?: CommitOptions,
) {
  commit(
    (p) =>
      mapObjects(p, (o) => {
        if (o.id !== id) return o;
        const change = typeof patch === 'function' ? patch(o) : patch;
        return { ...o, ...change };
      }),
    opts,
  );
}

export function updateParams(id: string, patch: Partial<GeometryParams>, opts?: CommitOptions) {
  updateObject(id, (o) => ({ params: { ...o.params, ...patch } as GeometryParams }), opts);
}

export function setProjectName(name: string) {
  commit((p) => ({ ...p, meta: { ...p.meta, name } }), { coalesce: 'project-name' });
}

/* ------------------------------- 选择 ------------------------------- */

export function select(id: string | null, additive = false) {
  const s = store.get();
  if (!id) {
    store.set({ selectedIds: [] });
    return;
  }
  if (additive) {
    store.set({
      selectedIds: s.selectedIds.includes(id) ? s.selectedIds.filter((x) => x !== id) : [...s.selectedIds, id],
    });
  } else {
    store.set({ selectedIds: [id] });
  }
}

/* --------------------------- 删除 / 复制 --------------------------- */

/** 去掉“祖先也被选中”的物体 */
function topLevelSelection(objects: SceneObject[], ids: string[]): string[] {
  const set = new Set(ids);
  const map = new Map(objects.map((o) => [o.id, o]));
  return ids.filter((id) => {
    let cur = map.get(id)?.parentId;
    let guard = 0;
    while (cur && guard++ < 100) {
      if (set.has(cur)) return false;
      cur = map.get(cur)?.parentId ?? null;
    }
    return map.has(id);
  });
}

export function deleteSelected() {
  const { project, selectedIds } = store.get();
  if (!selectedIds.length) return;
  const remove = new Set<string>();
  for (const id of selectedIds) {
    remove.add(id);
    descendantIds(project.objects, id).forEach((d) => remove.add(d));
  }
  commit((p) => ({ ...p, objects: p.objects.filter((o) => !remove.has(o.id)) }));
  remove.forEach((id) => disposeObjectTextures(id));
  store.set({ selectedIds: [] });
  toast(`删除了 ${remove.size} 个物体`);
}

export function duplicateSelected() {
  const { project, selectedIds } = store.get();
  const tops = topLevelSelection(project.objects, selectedIds);
  if (!tops.length) return;
  const all = new Set<string>();
  tops.forEach((id) => {
    all.add(id);
    descendantIds(project.objects, id).forEach((d) => all.add(d));
  });
  if (project.objects.length + all.size > MAX_OBJECTS) {
    toast(`物体太多啦（最多 ${MAX_OBJECTS} 个）`, 'error');
    return;
  }
  const idMap = new Map<string, string>();
  all.forEach((id) => idMap.set(id, uid(getObject(id)?.kind ?? 'obj')));
  const copies: SceneObject[] = project.objects
    .filter((o) => all.has(o.id))
    .map((o) => {
      const isTop = tops.includes(o.id);
      const copy: SceneObject = structuredClone(o);
      copy.id = idMap.get(o.id)!;
      copy.parentId = o.parentId && idMap.has(o.parentId) ? idMap.get(o.parentId)! : o.parentId;
      if (isTop) {
        copy.position = [o.position[0] + 1, o.position[1], o.position[2] + 1];
        copy.name = o.name + ' 副本';
      }
      return copy;
    });
  commit((p) => ({ ...p, objects: [...p.objects, ...copies] }));
  store.set({ selectedIds: tops.map((id) => idMap.get(id)!) });
  toast('复制好啦');
}

/* ---------------------------- 组合 / 拆分 ---------------------------- */

export function groupSelected() {
  const { project, selectedIds } = store.get();
  const tops = topLevelSelection(project.objects, selectedIds);
  if (tops.length < 2) {
    toast('按住 Shift 点选两个以上的物体，再点“组合”', 'info');
    return;
  }
  const items = tops.map((id) => getObject(id)!);
  const parentId = items[0].parentId;
  if (!items.every((o) => o.parentId === parentId)) {
    toast('只能组合同一层的物体', 'error');
    return;
  }
  const c = centroid(items.map((o) => o.position));
  const groupCount = project.objects.filter((o) => o.kind === 'group').length;
  const group = createObject('group', {
    name: `角色 ${groupCount + 1}`,
    position: c,
    parentId,
  });
  const set = new Set(tops);
  commit((p) => {
    const objects = p.objects.map((o) =>
      set.has(o.id)
        ? {
            ...o,
            parentId: group.id,
            position: [o.position[0] - c[0], o.position[1] - c[1], o.position[2] - c[2]] as SceneObject['position'],
          }
        : o,
    );
    const firstIndex = objects.findIndex((o) => set.has(o.id));
    objects.splice(firstIndex, 0, group);
    return { ...p, objects };
  });
  store.set({ selectedIds: [group.id] });
  toast('组合成一个角色啦！可以给它编程了', 'success');
}

export function ungroupSelected() {
  const { selectedIds } = store.get();
  const groups = selectedIds.map((id) => getObject(id)).filter((o): o is SceneObject => o?.kind === 'group');
  if (!groups.length) {
    toast('先选中一个组合', 'info');
    return;
  }
  const newSelection: string[] = [];
  commit((p) => {
    let objects = p.objects;
    for (const g of groups) {
      const gm = toMatrix(g);
      objects = objects
        .filter((o) => o.id !== g.id)
        .map((o) => {
          if (o.parentId !== g.id) return o;
          newSelection.push(o.id);
          const m = gm.clone().multiply(toMatrix(o));
          return { ...o, ...fromMatrix(m), parentId: g.parentId };
        });
    }
    return { ...p, objects };
  });
  store.set({ selectedIds: newSelection });
  toast('拆开啦');
}

/* ---------------------------- 撤销 / 重做 ---------------------------- */

function validSelection(project: Project, ids: string[]) {
  const set = new Set(project.objects.map((o) => o.id));
  return ids.filter((id) => set.has(id));
}

export function undo() {
  const s = store.get();
  if (s.runState !== 'idle' || !s.past.length) return;
  const prev = s.past[s.past.length - 1];
  store.set({
    project: prev,
    past: s.past.slice(0, -1),
    future: [s.project, ...s.future].slice(0, HISTORY_LIMIT),
    selectedIds: validSelection(prev, s.selectedIds),
    lastCoalesce: null,
  });
}

export function redo() {
  const s = store.get();
  if (s.runState !== 'idle' || !s.future.length) return;
  const next = s.future[0];
  store.set({
    project: next,
    past: [...s.past, s.project].slice(-HISTORY_LIMIT),
    future: s.future.slice(1),
    selectedIds: validSelection(next, s.selectedIds),
    lastCoalesce: null,
  });
}

/* ------------------------------ 项目 ------------------------------ */

export function loadProject(project: Project, opts: { select?: string[] } = {}) {
  const s = store.get();
  s.project.objects.forEach((o) => disposeObjectTextures(o.id));
  store.set({
    project,
    past: [],
    future: [],
    selectedIds: opts.select ?? [],
    lastCoalesce: null,
    codeTargetId: null,
    guideOpen: !!project.meta.guide?.length,
  });
}

export function setMode(mode: WorkMode) {
  store.set({ mode });
}
