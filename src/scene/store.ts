import { tr } from '../i18n/language';
import { useSyncExternalStore } from 'react';
import type {
  PaintSlot,
  GeometryParams,
  ObjectKind,
  Project,
  SceneObject,
  TransformMode,
  WorkMode,
} from '../types/scene';
import { createEmptyProject, createObject, MAX_OBJECTS, subtreeIds, uid } from './factory';
import { centroid, fromMatrix, toMatrix } from './transforms';
import { findFreeSpot, footprintRadius } from './footprint';
import { remapObjectReferences } from '../blocks/objectReferences';
import type { Asset, AssetSource } from '../storage/assets';
import type { FolderFile } from '../storage/projectFile';
import type { BrowserSave } from '../storage/projectIO';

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

/** 编辑器偏好（保存在浏览器里，不属于作品） */
export interface EditorPrefs {
  /** 属性面板显示世界坐标还是局部坐标 */
  coordSpace: 'world' | 'local';
  /** 位置的调整步长（键盘移动也用它） */
  moveStep: number;
  rotateStep: number;
  scaleStep: number;
  /** 键盘方向键 / WASD 控制：移动物体，还是转动相机 */
  keyTarget: 'object' | 'camera';
  /** WASD 移动的平面：水平面（X-Z）或竖直面（X-Y） */
  movePlane: 'xz' | 'xy';
  showAxes: boolean;
  showGrid: boolean;
  /** 网格间距（也是吸附的步长） */
  gridSize: number;
  /** 缩放时三个方向一起变 */
  lockScale: boolean;
}

export const MOVE_STEPS = [0.1, 0.25, 1, 10] as const;
export const ROTATE_STEPS = [1, 15, 45, 90] as const;
export const SCALE_STEPS = [0.01, 0.1, 0.5] as const;
export const GRID_SIZES = [0.25, 0.5, 1, 2] as const;

export const DEFAULT_PREFS: EditorPrefs = {
  coordSpace: 'local',
  moveStep: 0.25,
  rotateStep: 15,
  scaleStep: 0.1,
  keyTarget: 'object',
  movePlane: 'xz',
  showAxes: true,
  showGrid: true,
  gridSize: 0.5,
  lockScale: true,
};

const PREFS_KEY = 'shapecraft:prefs';

/** 读取偏好：只接受合法的值，坏数据用默认值 */
export function sanitizePrefs(raw: unknown): EditorPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pick = <T,>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const D = DEFAULT_PREFS;
  return {
    coordSpace: pick(r.coordSpace, ['world', 'local'] as const, D.coordSpace),
    moveStep: pick(r.moveStep, MOVE_STEPS, D.moveStep as (typeof MOVE_STEPS)[number]),
    rotateStep: pick(r.rotateStep, ROTATE_STEPS, D.rotateStep as (typeof ROTATE_STEPS)[number]),
    scaleStep: pick(r.scaleStep, SCALE_STEPS, D.scaleStep as (typeof SCALE_STEPS)[number]),
    keyTarget: pick(r.keyTarget, ['object', 'camera'] as const, D.keyTarget),
    movePlane: pick(r.movePlane, ['xz', 'xy'] as const, D.movePlane),
    showAxes: bool(r.showAxes, D.showAxes),
    showGrid: bool(r.showGrid, D.showGrid),
    gridSize: pick(r.gridSize, GRID_SIZES, D.gridSize as (typeof GRID_SIZES)[number]),
    lockScale: bool(r.lockScale, D.lockScale),
  };
}

function loadPrefs(): EditorPrefs {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_PREFS;
    return sanitizePrefs(JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null'));
  } catch {
    return DEFAULT_PREFS;
  }
}

export interface AppState {
  project: Project;
  selectedIds: string[];
  mode: WorkMode;
  transformMode: TransformMode;
  snap: boolean;
  paintFace: PaintSlot;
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
  savedProject: Project | null;
  libraryRevision: number;
  browserSave?: BrowserSave;
  /** 磁盘文件也可以有一份已保存到浏览器的副本。 */
  browserSnapshot?: Project;
  savingBrowser: boolean;
  folderFile?: FolderFile;
  savingFolder: boolean;
  prefs: EditorPrefs;
  shapeDialog: 'design' | 'edit' | 'library' | 'save' | null;
  editingAsset: { rootId: string; source: AssetSource; asset: Asset } | null;
  showTemplates: boolean;
  showSaveTemplate: boolean;
  /** 正在编辑“我的模板”：场景里的哪个物体来自哪个模板 */
  editingTemplate: { templateId: string; rootId: string } | null;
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
  savedProject: null,
  libraryRevision: 0,
  savingBrowser: false,
  savingFolder: false,
  prefs: loadPrefs(),
  shapeDialog: null,
  editingAsset: null,
  showTemplates: false,
  showSaveTemplate: false,
  editingTemplate: null,
});

/** 修改编辑器偏好（立即保存到浏览器） */
export function setPrefs(patch: Partial<EditorPrefs>) {
  const prefs = { ...store.get().prefs, ...patch };
  store.set({ prefs });
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* 存不下就算了，偏好不重要 */
  }
}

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
    toast(tr('程序运行中，先点“重置”再修改哦'), 'info');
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

export { findFreeSpot };

export function placementFor(clearance: number) {
  const spot = findFreeSpot(getState().project.objects, clearance);
  if (!spot) toast(tr('没有足够的空位，未添加。请先移动或缩小已有物体。'), 'error');
  return spot;
}

export function addObject(
  kind: ObjectKind,
  opts: Parameters<typeof createObject>[1] = {},
): string | null {
  const { project, runState } = store.get();
  if (runState !== 'idle') {
    toast(tr('程序运行中，先点“重置”再添加哦'), 'info');
    return null;
  }
  if (project.objects.length >= MAX_OBJECTS) {
    toast(tr('物体太多啦（最多 {0} 个）', MAX_OBJECTS), 'error');
    return null;
  }
  const obj = createObject(kind, opts);
  // 新物体稍微错开，避免叠在一起
  if (!opts.position && !opts.parentId) {
    const spot = placementFor(footprintRadius([obj], obj.id));
    if (!spot) return null;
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

/** 换舞台背景（可以撤销） */
export function setBackdrop(backdrop: string) {
  commit((p) => ({ ...p, stage: { ...p.stage, backdrop } }));
}

/* ------------------------------- 选择 ------------------------------- */

export function selectionHasGroup({ selectedIds, project }: AppState) {
  if (!selectedIds.length) return false;
  const ids = selectedIds.length > 1 ? new Set(selectedIds) : null;
  return project.objects.some((o) => o.kind === 'group' && (ids ? ids.has(o.id) : selectedIds[0] === o.id));
}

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
export function topLevelSelection(objects: SceneObject[], ids: string[]): string[] {
  const set = new Set(ids);
  const map = new Map(objects.map((o) => [o.id, o]));
  return ids.filter((id) => {
    let cur = map.get(id)?.parentId;
    let guard = 0;
    while (cur && guard++ < map.size) {
      if (set.has(cur)) return false;
      cur = map.get(cur)?.parentId ?? null;
    }
    return map.has(id);
  });
}

export function deleteSelected() {
  const { project, selectedIds } = store.get();
  if (!selectedIds.length) return;
  const remove = subtreeIds(project.objects, selectedIds);
  commit((p) => ({ ...p, objects: p.objects.filter((o) => !remove.has(o.id)) }));
  store.set({ selectedIds: [] });
  toast(tr('删除了 {0} 个物体', remove.size));
}

export function duplicateSelected() {
  const { project, selectedIds } = store.get();
  const tops = topLevelSelection(project.objects, selectedIds);
  if (!tops.length) return;
  const all = subtreeIds(project.objects, tops);
  if (project.objects.length + all.size > MAX_OBJECTS) {
    toast(tr('物体太多啦（最多 {0} 个）', MAX_OBJECTS), 'error');
    return;
  }
  const originals = project.objects.filter((o) => all.has(o.id));
  const idMap = new Map(originals.map((o) => [o.id, uid(o.kind)]));
  const topIds = new Set(tops);
  const copies = originals.map((o) => {
    const copy = structuredClone(o);
    copy.id = idMap.get(o.id)!;
    copy.parentId = o.parentId && idMap.has(o.parentId) ? idMap.get(o.parentId)! : o.parentId;
    remapObjectReferences(copy.script, idMap);
    if (topIds.has(o.id)) {
      copy.position = [o.position[0] + 1, o.position[1], o.position[2] + 1];
      copy.name = o.name + tr(' 副本');
    }
    return copy;
  });
  commit((p) => ({ ...p, objects: [...p.objects, ...copies] }));
  store.set({ selectedIds: tops.map((id) => idMap.get(id)!) });
  toast(tr('复制好啦'));
}

/* ---------------------------- 组合 / 拆分 ---------------------------- */

export function groupSelected() {
  const { project, selectedIds } = store.get();
  const tops = topLevelSelection(project.objects, selectedIds);
  if (tops.length < 2) {
    toast(tr('按住 Shift 点选两个以上的物体，再点“组合”'), 'info');
    return;
  }
  const set = new Set(tops);
  const items = project.objects.filter((o) => set.has(o.id));
  const parentId = items[0].parentId;
  if (!items.every((o) => o.parentId === parentId)) {
    toast(tr('只能组合同一层的物体'), 'error');
    return;
  }
  if (project.objects.length >= MAX_OBJECTS) {
    toast(tr('物体太多啦（最多 {0} 个）', MAX_OBJECTS), 'error');
    return;
  }
  const c = centroid(items.map((o) => o.position));
  const groupCount = project.objects.filter((o) => o.kind === 'group').length;
  const group = createObject('group', {
    name: tr('角色 {0}', groupCount + 1),
    position: c,
    parentId,
  });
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
  toast(tr('组合成一个角色啦！可以给它编程了'), 'success');
}

export function ungroupSelected() {
  const { selectedIds, project } = store.get();
  const ids = new Set(selectedIds);
  const groups = new Map(project.objects.filter((o) => o.kind === 'group' && ids.has(o.id)).map((g) => [g.id, g]));
  if (!groups.size) {
    toast(tr('先选中一个组合'), 'info');
    return;
  }
  const newSelection: string[] = [];
  commit((p) => {
    // 嵌套组合同时拆开时，累积变换到第一个保留的祖先，避免引用已删除的父级。
    type Parent = { parentId: string | null; matrix: ReturnType<typeof toMatrix> };
    const parents = new Map<string, Parent>();
    function resolve(g: SceneObject): Parent {
      if (parents.has(g.id)) return parents.get(g.id)!;
      const parent = g.parentId ? groups.get(g.parentId) : undefined;
      const outer = parent && resolve(parent);
      const matrix = toMatrix(g);
      if (outer) matrix.premultiply(outer.matrix);
      const result = { parentId: outer ? outer.parentId : g.parentId, matrix };
      parents.set(g.id, result);
      return result;
    }
    const objects = p.objects.filter((o) => !groups.has(o.id)).map((o) => {
      const parent = o.parentId ? groups.get(o.parentId) : undefined;
      if (!parent) return o;
      newSelection.push(o.id);
      const { parentId, matrix } = resolve(parent);
      return { ...o, ...fromMatrix(toMatrix(o).premultiply(matrix)), parentId };
    });
    return { ...p, objects };
  });
  store.set({ selectedIds: newSelection });
  toast(tr('拆开啦'));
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

export function loadProject(project: Project, opts: {
  select?: string[]; folderFile?: FolderFile; browserSave?: BrowserSave; edited?: boolean; inLibrary?: boolean;
} = {}) {
  store.set({
    project,
    editingAsset: null, editingTemplate: null, shapeDialog: null,
    savedProject: opts.edited ? null : project,
    folderFile: opts.folderFile,
    browserSave: opts.browserSave,
    browserSnapshot: opts.inLibrary ? project : undefined,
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
