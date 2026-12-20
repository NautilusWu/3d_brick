import { tr } from '../i18n/language';
import { readMesh } from '../geometry/mesh';
import { readProfile, solidParams, solidTypes } from '../geometry/profiles';
import type { GeometryParams, ObjectKind, Project, SceneObject, Vec3 } from '../types/scene';
import { isPaintable, paintSlotsFor, PROJECT_VERSION } from '../types/scene';
import { isBackdropId } from '../scene/stage';
import { defaultParams, MAX_OBJECTS, uid } from '../scene/factory';
import { claimDraftWindow, type WindowDraftKey } from './draftWindow';
import { imageTable, packProject, readImage, SHARED_IMAGE_VERSION } from './projectImages';
import { isFileRevision, isProjectFilename, PROJECT_FILE_MAX_BYTES, type FolderFile } from './projectFile';

/**
 * 项目读写：浏览器本地存储 + JSON 文件导入导出。
 * 读入的数据都会经过校验与修复，坏数据不会让应用崩溃。
 */

const KINDS: ObjectKind[] = ['mesh', 'solid', 'extrude', 'box', 'sphere', 'cylinder', 'cone', 'line', 'polyline', 'curve', 'group'];
const AUTOSAVE_KEY = 'shapecraft:autosave';
const PROJECT_PREFIX = 'shapecraft:project:';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
const vec3 = (v: unknown, fb: Vec3): Vec3 =>
  Array.isArray(v) && v.length === 3 ? [finite(v[0], fb[0]), finite(v[1], fb[1]), finite(v[2], fb[2])] : fb;
const str = (v: unknown, fb: string, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : fb);

function normalizeParams(kind: ObjectKind, raw: unknown): GeometryParams {
  if (kind === 'mesh') return readMesh(raw);
  if (kind === 'extrude') return readProfile(isObj(raw) ? raw : {});
  if (kind === 'solid') {
    const type = solidTypes.find(t => isObj(raw) && t === raw.type);
    if (!type || !isObj(raw)) throw new Error(tr('无法识别此立体形状。'));
    return solidParams(type, raw);
  }
  const d = defaultParams(kind) as unknown as Record<string, unknown>;
  if (!isObj(raw)) return d as unknown as GeometryParams;
  const out: Record<string, unknown> = { ...d, kind };
  for (const [k, def] of Object.entries(d)) {
    if (k === 'kind') continue;
    const v = raw[k];
    if (typeof def === 'number') out[k] = finite(v, def);
    else if (typeof def === 'string') out[k] = str(v, def, 300);
    else if (typeof def === 'boolean') out[k] = typeof v === 'boolean' ? v : def;
    else if (Array.isArray(def) && def.length === 3 && typeof def[0] === 'number') out[k] = vec3(v, def as Vec3);
    else if (k === 'points') {
      const pts = Array.isArray(v) ? v.slice(0, 200).map((p) => vec3(p, [0, 0, 0])) : (def as Vec3[]);
      out[k] = pts.length >= 2 ? pts : def;
    } else if (k === 'variables') {
      const vars: Record<string, number> = {};
      if (isObj(v)) for (const [name, val] of Object.entries(v)) if (/^[A-Za-z_]\w{0,19}$/.test(name)) vars[name] = finite(val, 1);
      out[k] = vars;
    }
  }
  if (kind === 'curve' && typeof raw.preset === 'string') out.preset = raw.preset;
  if (kind === 'polyline') {
    const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
    if (Array.isArray(raw.speedLimits)) {
      out.speedLimits = raw.speedLimits.slice(0, 12).filter(isObj).flatMap((zone) => {
        const from = clamp(finite(zone.from, 0), 0, 100);
        const to = clamp(finite(zone.to, 100), 0, 100);
        return from < to ? [{ from, to, speed: clamp(finite(zone.speed, 10), 0.5, 65) }] : [];
      });
    }
    if (isObj(raw.road)) {
      const last = (out.points as Vec3[]).length - (out.closed ? 0 : 1);
      const from = clamp(Math.round(finite(raw.road.from, 0)), 0, last - 1);
      out.road = {
        width: clamp(finite(raw.road.width, 10), 0.1, 50),
        depth: clamp(finite(raw.road.depth, 0.5), 0.05, 10),
        from,
        to: clamp(Math.round(finite(raw.road.to, last)), from + 1, last),
      };
    }
  }
  if ((kind === 'sphere' || kind === 'cylinder' || kind === 'cone') && typeof raw.segments === 'number' && Number.isFinite(raw.segments)) {
    out.segments = Math.max(3, Math.min(64, Math.round(raw.segments)));
  }
  return out as unknown as GeometryParams;
}

export function normalizeObject(raw: unknown, images?: readonly string[]): SceneObject | null {
  if (!isObj(raw)) return null;
  const kind = KINDS.includes(raw.kind as ObjectKind) ? (raw.kind as ObjectKind) : null;
  if (!kind) return null;
  const mat = isObj(raw.material) ? raw.material : {};
  const obj: SceneObject = {
    id: typeof raw.id === 'string' ? raw.id.slice(0, 80) : uid(kind),
    name: str(raw.name, tr('物体'), 40),
    kind,
    params: normalizeParams(kind, raw.params),
    position: vec3(raw.position, [0, 0, 0]),
    rotation: vec3(raw.rotation, [0, 0, 0]),
    scale: vec3(raw.scale, [1, 1, 1]),
    color: /^#[0-9a-fA-F]{6}$/.test(String(raw.color)) ? String(raw.color) : '#4dabf7',
    material: {
      ...(finite(mat.glow, 0) > 0 ? { glow: Math.min(8, finite(mat.glow, 0)) } : {}),
      roughness: finite(mat.roughness, 0.55),
      metalness: finite(mat.metalness, 0.05),
      opacity: finite(mat.opacity, 1),
    },
    visible: raw.visible !== false,
    parentId: typeof raw.parentId === 'string' ? raw.parentId : null,
    script: isObj(raw.script) && 'workspace' in raw.script ? { workspace: raw.script.workspace } : null,
  };
  if (isPaintable(kind)) {
    obj.faces = {};
    if (isObj(raw.faces)) {
      for (const slot of paintSlotsFor(kind)) {
        const data = readImage(raw.faces[slot], images);
        if (data) obj.faces[slot] = data;
      }
    }
  }
  if (kind === 'box') {
    obj.expressions = [];
    if (Array.isArray(raw.expressions)) {
      for (const e of raw.expressions) {
        if (!isObj(e)) continue;
        const data = readImage(e.data, images);
        if (data) obj.expressions.push({ id: str(e.id, uid('expr'), 80), name: str(e.name, tr('我的表情'), 20), data });
        if (obj.expressions.length === 30) break;
      }
    }
  }
  return obj;
}

/** 校验并修复项目数据。完全无法识别时抛出错误 */
function* projectBatches(raw: unknown): Generator<void, Project> {
  if (!isObj(raw)) throw new Error(tr('这不是一个作品文件'));
  if (raw.app !== undefined && raw.app !== 'shapecraft-3d') throw new Error(tr('这不是形状魔法工坊的作品文件'));
  if (!Array.isArray(raw.objects)) throw new Error(tr('作品文件里没有物体数据'));
  const version = raw.version ?? PROJECT_VERSION;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new Error(tr('作品版本号无效'));
  if (version > SHARED_IMAGE_VERSION) throw new Error(tr('这个作品来自更新版本的工坊，暂时打不开'));
  const images = version === SHARED_IMAGE_VERSION ? imageTable(raw.images) : undefined;
  const meta = isObj(raw.meta) ? raw.meta : {};
  const byId = new Map<string, SceneObject>();
  for (let i = 0; i < raw.objects.length; i++) {
    if (i && i % 2048 === 0) yield;
    const value = raw.objects[i];
    const o = normalizeObject(value, images);
    if (!o || byId.has(o.id)) continue;
    if (byId.size >= MAX_OBJECTS) throw new Error(tr('这个作品有太多物体（最多 {0} 个）', MAX_OBJECTS));
    byId.set(o.id, o);
  }
  const unique = [...byId.values()];
  // 先断开无效父级，再沿每条父级链去除循环。
  for (const o of unique) {
    if (o.parentId && (!byId.has(o.parentId) || byId.get(o.parentId)!.kind !== 'group')) o.parentId = null;
  }
  const checkedParents = new Set<string>();
  for (const o of unique) {
    if (!o.parentId) continue;
    const path = new Set<string>();
    let current: SceneObject | undefined = o;
    while (current && !checkedParents.has(current.id)) {
      if (path.has(current.id)) {
        current.parentId = null;
        break;
      }
      path.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    for (const id of path) checkedParents.add(id);
  }
  const now = Date.now();
  const camera = isObj(raw.stage) && isObj(raw.stage.camera) ? raw.stage.camera : null;
  return {
    version: PROJECT_VERSION,
    app: 'shapecraft-3d',
    meta: {
      id: str(meta.id, uid('proj'), 80),
      name: str(meta.name, tr('我的作品'), 40),
      createdAt: finite(meta.createdAt, now),
      updatedAt: finite(meta.updatedAt, now),
      guide: Array.isArray(meta.guide) ? meta.guide.filter((g) => typeof g === 'string').slice(0, 12) : undefined,
    },
    objects: unique,
    ...(isObj(raw.stage) && isBackdropId(raw.stage.backdrop) ? {
      stage: {
        backdrop: raw.stage.backdrop,
        ...(camera ? { camera: { position: vec3(camera.position, [6, 5, 8]), target: vec3(camera.target, [0, 1, 0]) } } : {}),
      },
    } : {}),
  };
}

// 文件服务和模板校验仍为同步。浏览器分批校验大作品，全部成功后才替换正在编辑的场景。
export function normalizeProject(raw: unknown): Project {
  const batches = projectBatches(raw);
  let step = batches.next();
  while (!step.done) step = batches.next();
  return step.value;
}

async function loadInBatches(raw: unknown): Promise<Project> {
  const batches = projectBatches(raw);
  let start = performance.now();
  for (;;) {
    const step = batches.next();
    if (step.done) return step.value;
    if (performance.now() - start >= 6) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      start = performance.now();
    }
  }
}

/* ------------------------------ 本地存储 ------------------------------ */

export interface BrowserSave {
  id: string;
  updatedAt: number;
}

export interface SavedProjectInfo extends BrowserSave {
  name: string;
  copy?: boolean;
  objectCount: number;
}

const PROJECTS = 'projects';
const SUMMARIES = 'summaries';
const DRAFT = 'draft';
const LEGACY_DRAFT_KEY = 'current';
export interface ProjectDraft {
  project: Project;
  edited: boolean;
  folderFile?: FolderFile;
  browserSave?: BrowserSave;
  inLibrary?: boolean;
}
let database: Promise<IDBDatabase> | undefined;
// 手动保存和自动保存会写同一份草稿。只在事务成功后更新记录。
let draftWritten: ((draft: ProjectDraft) => void) | undefined;

export function onDraftWritten(callback: (draft: ProjectDraft) => void) {
  draftWritten = callback;
}

function projectSummary(project: Project): SavedProjectInfo {
  const { id, name, updatedAt } = project.meta;
  return { id, name, updatedAt, objectCount: project.objects.length };
}

function legacyProject(key: string): Project | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? normalizeProject(JSON.parse(raw)) : undefined;
  } catch {
    return undefined;
  }
}

function openDatabase(): Promise<IDBDatabase> {
  if (database) return database;
  database = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('shapecraft-works', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      const projects = db.createObjectStore(PROJECTS, { keyPath: 'meta.id' });
      const summaries = db.createObjectStore(SUMMARIES, { keyPath: 'id' });
      const drafts = db.createObjectStore(DRAFT);

      // Look at the saved projects themselves. The old index could omit valid entries.
      let legacyKeys: string[];
      try {
        legacyKeys = Object.keys(localStorage);
      } catch {
        legacyKeys = [];
      }
      for (const key of legacyKeys) {
        if (!key.startsWith(PROJECT_PREFIX)) continue;
        const project = legacyProject(key);
        if (!project) continue;
        projects.put(packProject(project));
        summaries.put(projectSummary(project));
      }
      const draft = legacyProject(AUTOSAVE_KEY);
      if (draft) drafts.put({ project: packProject(draft), edited: true }, LEGACY_DRAFT_KEY);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        database = undefined;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch((err: unknown) => {
    database = undefined;
    throw err;
  });
  return database;
}

async function transact<T>(
  stores: string | string[],
  mode: IDBTransactionMode,
  work: (transaction: IDBTransaction) => IDBRequest<T>,
  afterRead?: (tx: IDBTransaction, result: T) => void,
): Promise<T> {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(stores, mode);
    transaction.onabort = () => reject(transaction.error ?? new Error(tr('浏览器存储操作已取消')));
    const abort = (error: unknown) => {
      reject(error);
      try { transaction.abort(); } catch { /* 事务已经结束 */ }
    };
    try {
      const request = work(transaction);
      if (afterRead) request.onsuccess = () => {
        try { afterRead(transaction, request.result); } catch (error) { abort(error); }
      };
      transaction.oncomplete = () => resolve(request.result);
    } catch (error) {
      abort(error);
    }
  });
}

// 每个窗口独立存储。目录里只放摘要，打开列表无需读取所有作品和图片。
const RECENT_KEY = 'recent-window';
const draftSummaryKey = (key: string) => ['summary', key];
let activeWindow: Promise<WindowDraftKey> | undefined;
function draftWindow() {
  return activeWindow ??= transact(DRAFT, 'readonly', (tx) => tx.objectStore(DRAFT).get(RECENT_KEY))
    .then((last) => claimDraftWindow(typeof last === 'string' ? last : undefined))
    .catch((error) => { activeWindow = undefined; throw error; });
}

function writeDraft(tx: IDBTransaction, key: string, draft: ProjectDraft, packed = packProject(draft.project)) {
  const store = tx.objectStore(DRAFT);
  const summary = { ...projectSummary(draft.project), key, updatedAt: Date.now() };
  if (draft.edited) store.put(summary, draftSummaryKey(key));
  else store.delete(draftSummaryKey(key));
  store.put(key, RECENT_KEY);
  return store.put({ ...draft, project: packed }, key);
}

export async function autosave(draft: ProjectDraft): Promise<boolean> {
  try {
    const { key } = await draftWindow();
    await transact(DRAFT, 'readwrite', (tx) => writeDraft(tx, key, draft));
    draftWritten?.(draft);
    return true;
  } catch {
    return false;
  }
}

async function readDraft(key: string): Promise<ProjectDraft | null> {
  const draft = await transact(DRAFT, 'readonly', (tx) => tx.objectStore(DRAFT).get(key));
  if (!draft) return null;
  const file = draft.folderFile;
  const folderFile = typeof file?.name === 'string' && isProjectFilename(file.name) && isFileRevision(file.revision) ? file : undefined;
  const source = draft.browserSave;
  const browserSave = typeof source?.id === 'string' && Number.isFinite(source.updatedAt) ? source : undefined;
  return {
    project: await loadInBatches(draft.project), edited: draft.edited === true, folderFile, browserSave,
    inLibrary: draft.inLibrary === true,
  };
}

export async function loadAutosave(): Promise<ProjectDraft | null> {
  const { key, inherit } = await draftWindow();
  if (!inherit) {
    const own = await readDraft(key);
    if (own) return own;
    // 旧工坊只有一份 current。一次事务只让第一个窗口接手，保留原记录作为备份。
    const legacy = await readDraft(LEGACY_DRAFT_KEY);
    if (!legacy) return null;
    const recent = await transact(DRAFT, 'readwrite',
      (tx) => tx.objectStore(DRAFT).get(RECENT_KEY),
      (tx, last) => { if (!last) writeDraft(tx, key, legacy); },
    );
    return recent ? null : legacy;
  }
  // 复制标签页时只复制一次，之后即使原窗口已切换作品也独立恢复。
  const original = await readDraft(inherit);
  if (original) await transact(DRAFT, 'readwrite', (tx) => writeDraft(tx, key, original));
  activeWindow = Promise.resolve({ key });
  return original;
}

export interface DraftInfo extends SavedProjectInfo { key: string }

export async function listOtherDrafts(): Promise<DraftInfo[]> {
  const { key } = await draftWindow();
  const range = IDBKeyRange.bound(['summary'], ['summary', []]);
  const entries: DraftInfo[] = await transact(DRAFT, 'readonly', (tx) => tx.objectStore(DRAFT).getAll(range));
  return entries.filter((item) => item.key !== key).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadDraftCopy(key: string): Promise<Project> {
  const draft = await readDraft(key);
  if (!draft?.edited) throw new Error(tr('这份草稿已更新，请重新打开列表。'));
  return copyProject(draft.project);
}

export async function listSavedProjects(): Promise<SavedProjectInfo[]> {
  const list = await transact(SUMMARIES, 'readonly', (tx) => tx.objectStore(SUMMARIES).getAll());
  return (list as SavedProjectInfo[]).sort((a, b) => b.updatedAt - a.updatedAt);
}

function copyProject(project: Project): Project {
  return { ...project, meta: { ...project.meta, id: uid('proj'), createdAt: Date.now() } };
}

/** 只有明确保存并且仍是打开时的版本，才允许更新原记录。 */
export function planBrowserSave(project: Project, source: BrowserSave | undefined, existing: BrowserSave | undefined, leaving: boolean) {
  const update = !leaving && source && existing && source.id === existing.id && source.updatedAt === existing.updatedAt;
  const copy = !update && !!(existing || source);
  const data = copy ? copyProject(project) : project;
  const updatedAt = Math.max(Date.now(), (existing?.updatedAt ?? 0) + 1);
  const id = update ? source.id : data.meta.id;
  return { data: { ...data, meta: { ...data.meta, id, updatedAt } }, copy, update: !!update };
}

/** 版本检查和写入在同一个读写事务中完成，两个窗口同时保存也不能相互覆盖。 */
export async function saveProjectToLibrary(draft: ProjectDraft, leaving = false) {
  const { key } = await draftWindow();
  const { project, browserSave, folderFile } = draft;
  const id = browserSave?.id ?? project.meta.id;
  let saved!: ProjectDraft;
  let copy = false;
  await transact<SavedProjectInfo | undefined>([PROJECTS, SUMMARIES, DRAFT], 'readwrite',
    (tx) => tx.objectStore(SUMMARIES).get(id),
    (tx, existing) => {
      const plan = planBrowserSave(project, browserSave, existing, leaving);
      copy = plan.copy;
      const { data } = plan;
      const packed = packProject(data);
      const projects = tx.objectStore(PROJECTS);
      if (plan.update) projects.put(packed);
      else projects.add(packed);
      const summary = projectSummary(data);
      tx.objectStore(SUMMARIES).put({ ...summary, copy: copy || existing?.copy === true });
      const source = { id: summary.id, updatedAt: summary.updatedAt };
      saved = {
        project: folderFile || !copy ? project : data,
        edited: !!folderFile && draft.edited,
        folderFile,
        browserSave: source,
        inLibrary: true,
      };
      if (!leaving) writeDraft(tx, key, saved, { ...packed, meta: saved.project.meta });
    },
  );
  if (!leaving) draftWritten?.(saved);
  return { saved, copy };
}

export async function loadProjectFromLibrary(id: string): Promise<Project> {
  const raw = await transact(PROJECTS, 'readonly', (tx) => tx.objectStore(PROJECTS).get(id));
  if (!raw) throw new Error(tr('找不到这个作品'));
  return loadInBatches(raw);
}

export async function deleteProjectFromLibrary(item: BrowserSave): Promise<void> {
  await transact([PROJECTS, SUMMARIES], 'readwrite',
    (tx) => tx.objectStore(SUMMARIES).get(item.id),
    (tx, current) => {
      if (current?.updatedAt !== item.updatedAt) throw new Error(tr('作品已在其他窗口更改，未删除。'));
      tx.objectStore(PROJECTS).delete(item.id);
      tx.objectStore(SUMMARIES).delete(item.id);
    },
  );
}

/* ------------------------------ 文件 ------------------------------ */

/** 写回 mywork 和下载使用完全相同的格式、字节上限。 */
export function projectBlob(project: Project) {
  const blob = new Blob([JSON.stringify(packProject(project))], { type: 'application/json' });
  if (blob.size > PROJECT_FILE_MAX_BYTES) throw new Error(tr('作品文件超过 64 MB，请先保存到浏览器，再减少贴图或零件。'));
  return blob;
}

export function exportProjectFile(project: Project) {
  const blob = projectBlob(project);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${project.meta.name || tr('我的作品')}.shapecraft.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importProjectFile(file: Blob): Promise<Project> {
  if (file.size > PROJECT_FILE_MAX_BYTES) throw new Error(tr('文件超过 64 MB。'));
  const text = await file.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(tr('文件内容不是有效的 JSON'));
  }
  return loadInBatches(json);
}
