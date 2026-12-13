import type { GeometryParams, ObjectKind, Project, SceneObject, Vec3 } from '../types/scene';
import { isPaintable, paintSlotsFor, PROJECT_VERSION } from '../types/scene';
import { isBackdropId } from '../scene/stage';
import { defaultParams, MAX_OBJECTS, uid } from '../scene/factory';
import { imageTable, packProject, readImage, SHARED_IMAGE_VERSION } from './projectImages';
import { isFileRevision, isProjectFilename, PROJECT_FILE_MAX_BYTES, type FolderFile } from './projectFile';

/**
 * 项目读写：浏览器本地存储 + JSON 文件导入导出。
 * 读入的数据都会经过校验与修复，坏数据不会让应用崩溃。
 */

const KINDS: ObjectKind[] = ['box', 'sphere', 'cylinder', 'cone', 'line', 'polyline', 'curve', 'group'];
const AUTOSAVE_KEY = 'shapecraft:autosave';
const PROJECT_PREFIX = 'shapecraft:project:';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
const vec3 = (v: unknown, fb: Vec3): Vec3 =>
  Array.isArray(v) && v.length === 3 ? [finite(v[0], fb[0]), finite(v[1], fb[1]), finite(v[2], fb[2])] : fb;
const str = (v: unknown, fb: string, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : fb);

function normalizeParams(kind: ObjectKind, raw: unknown): GeometryParams {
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
    id: str(raw.id, uid(kind), 80),
    name: str(raw.name, '物体', 40),
    kind,
    params: normalizeParams(kind, raw.params),
    position: vec3(raw.position, [0, 0, 0]),
    rotation: vec3(raw.rotation, [0, 0, 0]),
    scale: vec3(raw.scale, [1, 1, 1]),
    color: /^#[0-9a-fA-F]{6}$/.test(String(raw.color)) ? String(raw.color) : '#4dabf7',
    material: {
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
        if (data) obj.expressions.push({ id: str(e.id, uid('expr'), 80), name: str(e.name, '我的表情', 20), data });
        if (obj.expressions.length === 30) break;
      }
    }
  }
  return obj;
}

/** 校验并修复项目数据。完全无法识别时抛出错误 */
export function normalizeProject(raw: unknown): Project {
  if (!isObj(raw)) throw new Error('这不是一个作品文件');
  if (raw.app !== undefined && raw.app !== 'shapecraft-3d') throw new Error('这不是形状魔法工坊的作品文件');
  if (!Array.isArray(raw.objects)) throw new Error('作品文件里没有物体数据');
  const version = raw.version ?? PROJECT_VERSION;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new Error('作品版本号无效');
  if (version > SHARED_IMAGE_VERSION) throw new Error('这个作品来自更新版本的工坊，暂时打不开');
  const images = version === SHARED_IMAGE_VERSION ? imageTable(raw.images) : undefined;
  const meta = isObj(raw.meta) ? raw.meta : {};
  const byId = new Map<string, SceneObject>();
  for (const value of raw.objects) {
    const o = normalizeObject(value, images);
    if (!o || byId.has(o.id)) continue;
    if (byId.size >= MAX_OBJECTS) throw new Error(`这个作品有太多物体（最多 ${MAX_OBJECTS} 个）`);
    byId.set(o.id, o);
  }
  const unique = [...byId.values()];
  // 先断开无效父级，再沿每条父级链去除循环。
  for (const o of unique) {
    if (o.parentId && (!byId.has(o.parentId) || byId.get(o.parentId)!.kind !== 'group')) o.parentId = null;
  }
  const checkedParents = new Set<string>();
  for (const o of unique) {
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
      name: str(meta.name, '我的作品', 40),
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

/* ------------------------------ 本地存储 ------------------------------ */

export interface SavedProjectInfo {
  id: string;
  name: string;
  updatedAt: number;
  objectCount: number;
}

const PROJECTS = 'projects';
const SUMMARIES = 'summaries';
const DRAFT = 'draft';
const DRAFT_KEY = 'current';
export interface ProjectDraft {
  project: Project;
  edited: boolean;
  folderFile?: FolderFile;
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
      if (draft) drafts.put({ project: packProject(draft), edited: true }, DRAFT_KEY);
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
): Promise<T> {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(stores, mode);
    transaction.onabort = () => reject(transaction.error ?? new Error('浏览器存储操作已取消'));
    let request: IDBRequest<T>;
    try {
      request = work(transaction);
    } catch (error) {
      transaction.abort();
      reject(error);
      return;
    }
    transaction.oncomplete = () => resolve(request.result);
  });
}

export async function autosave(project: Project, edited: boolean, folderFile?: FolderFile): Promise<boolean> {
  try {
    const packed = packProject(project);
    await transact(DRAFT, 'readwrite', (tx) => tx.objectStore(DRAFT).put({ project: packed, edited, folderFile }, DRAFT_KEY));
    draftWritten?.({ project, edited, folderFile });
    return true;
  } catch {
    return false;
  }
}

export async function loadAutosave(): Promise<ProjectDraft | null> {
  try {
    const draft = await transact(DRAFT, 'readonly', (tx) => tx.objectStore(DRAFT).get(DRAFT_KEY));
    if (!draft) return null;
    const file = draft.folderFile;
    const folderFile = typeof file?.name === 'string' && isProjectFilename(file.name) && isFileRevision(file.revision) ? file : undefined;
    return { project: normalizeProject(draft.project), edited: draft.edited === true, folderFile };
  } catch (error) {
    const project = legacyProject(AUTOSAVE_KEY);
    if (project) return { project, edited: true };
    throw error;
  }
}

export async function listSavedProjects(): Promise<SavedProjectInfo[]> {
  const list = await transact(SUMMARIES, 'readonly', (tx) => tx.objectStore(SUMMARIES).getAll());
  return (list as SavedProjectInfo[]).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** 项目数据和列表必须一起保存，事务完成后才报告成功。 */
export async function saveProjectToLibrary(project: Project, folderFile?: FolderFile, edited = false): Promise<string | null> {
  const data = { ...project, meta: { ...project.meta, updatedAt: Date.now() } };
  try {
    const packed = packProject(data);
    await transact([PROJECTS, SUMMARIES, DRAFT], 'readwrite', (tx) => {
      tx.objectStore(PROJECTS).put(packed);
      tx.objectStore(SUMMARIES).put(projectSummary(data));
      return tx.objectStore(DRAFT).put({ project: packed, edited, folderFile }, DRAFT_KEY);
    });
    draftWritten?.({ project, edited, folderFile });
    return null;
  } catch {
    return '无法保存到浏览器，可以用「导出文件」保存到电脑';
  }
}

export async function loadProjectFromLibrary(id: string): Promise<Project> {
  const raw = await transact(PROJECTS, 'readonly', (tx) => tx.objectStore(PROJECTS).get(id));
  if (!raw) throw new Error('找不到这个作品');
  return normalizeProject(raw);
}

export async function deleteProjectFromLibrary(id: string): Promise<void> {
  await transact([PROJECTS, SUMMARIES], 'readwrite', (tx) => {
    tx.objectStore(PROJECTS).delete(id);
    return tx.objectStore(SUMMARIES).delete(id);
  });
}

/* ------------------------------ 文件 ------------------------------ */

/** 写回 mywork 和下载使用完全相同的格式、字节上限。 */
export function projectBlob(project: Project) {
  const blob = new Blob([JSON.stringify(packProject(project))], { type: 'application/json' });
  if (blob.size > PROJECT_FILE_MAX_BYTES) throw new Error('作品文件超过 20 MB，请先保存到浏览器，再减少贴图或零件。');
  return blob;
}

export function exportProjectFile(project: Project) {
  const blob = projectBlob(project);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${project.meta.name || '我的作品'}.shapecraft.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importProjectFile(file: Blob): Promise<Project> {
  if (file.size > PROJECT_FILE_MAX_BYTES) throw new Error('文件太大了（超过 20MB）');
  const text = await file.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('文件内容不是有效的 JSON');
  }
  return normalizeProject(json);
}
