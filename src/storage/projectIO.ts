import type { GeometryParams, ObjectKind, Project, SceneObject, Vec3 } from '../types/scene';
import { isPaintable, paintSlotsFor, PROJECT_VERSION } from '../types/scene';
import { isBackdropId } from '../scene/stage';
import { defaultParams, uid } from '../scene/factory';

/**
 * 项目读写：浏览器本地存储 + JSON 文件导入导出。
 * 读入的数据都会经过校验与修复，坏数据不会让应用崩溃。
 */

const KINDS: ObjectKind[] = ['box', 'sphere', 'cylinder', 'cone', 'line', 'polyline', 'curve', 'group'];
const AUTOSAVE_KEY = 'shapecraft:autosave';
const INDEX_KEY = 'shapecraft:projects';
const PROJECT_PREFIX = 'shapecraft:project:';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
const vec3 = (v: unknown, fb: Vec3): Vec3 =>
  Array.isArray(v) && v.length === 3 ? [finite(v[0], fb[0]), finite(v[1], fb[1]), finite(v[2], fb[2])] : fb;
const str = (v: unknown, fb: string, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : fb);
const isDataUrl = (v: unknown): v is string => typeof v === 'string' && v.startsWith('data:image/');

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

export function normalizeObject(raw: unknown): SceneObject | null {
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
    if (isObj(raw.faces)) for (const f of paintSlotsFor(kind)) if (isDataUrl(raw.faces[f])) obj.faces[f] = raw.faces[f] as string;
  }
  if (kind === 'box') {
    obj.expressions = Array.isArray(raw.expressions)
      ? raw.expressions
          .filter((e): e is Record<string, unknown> => isObj(e) && isDataUrl(e.data))
          .slice(0, 30)
          .map((e) => ({ id: str(e.id, uid('expr'), 80), name: str(e.name, '我的表情', 20), data: e.data as string }))
      : [];
  }
  return obj;
}

/** 校验并修复项目数据。完全无法识别时抛出错误 */
export function normalizeProject(raw: unknown): Project {
  if (!isObj(raw)) throw new Error('这不是一个作品文件');
  if (raw.app !== undefined && raw.app !== 'shapecraft-3d') throw new Error('这不是形状魔法工坊的作品文件');
  if (!Array.isArray(raw.objects)) throw new Error('作品文件里没有物体数据');
  const version = finite(raw.version, 1);
  if (version > PROJECT_VERSION) throw new Error('这个作品来自更新版本的工坊，暂时打不开');
  const meta = isObj(raw.meta) ? raw.meta : {};
  const objects = raw.objects.slice(0, 500).map(normalizeObject).filter((o): o is SceneObject => !!o);
  // 去掉重复 id 与指向不存在父级/循环的关系
  const seen = new Set<string>();
  const unique = objects.filter((o) => (seen.has(o.id) ? false : (seen.add(o.id), true)));
  const byId = new Map(unique.map((o) => [o.id, o]));
  for (const o of unique) {
    if (o.parentId && (!byId.has(o.parentId) || byId.get(o.parentId)!.kind !== 'group')) o.parentId = null;
    let cur = o.parentId;
    let guard = 0;
    while (cur && guard++ < 200) {
      if (cur === o.id) {
        o.parentId = null;
        break;
      }
      cur = byId.get(cur)?.parentId ?? null;
    }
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

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function autosave(project: Project): boolean {
  return safeSet(AUTOSAVE_KEY, JSON.stringify(project));
}

export function loadAutosave(): Project | null {
  const raw = safeGet(AUTOSAVE_KEY);
  if (!raw) return null;
  try {
    return normalizeProject(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function listSavedProjects(): SavedProjectInfo[] {
  try {
    const list = JSON.parse(safeGet(INDEX_KEY) ?? '[]');
    return Array.isArray(list) ? (list as SavedProjectInfo[]).sort((a, b) => b.updatedAt - a.updatedAt) : [];
  } catch {
    return [];
  }
}

/** 保存到“我的作品”列表。返回错误信息或 null */
export function saveProjectToLibrary(project: Project): string | null {
  const data = { ...project, meta: { ...project.meta, updatedAt: Date.now() } };
  if (!safeSet(PROJECT_PREFIX + project.meta.id, JSON.stringify(data))) {
    return '浏览器存储空间满了，试试“导出文件”保存到电脑';
  }
  const list = listSavedProjects().filter((p) => p.id !== project.meta.id);
  list.unshift({
    id: project.meta.id,
    name: project.meta.name,
    updatedAt: data.meta.updatedAt,
    objectCount: project.objects.length,
  });
  safeSet(INDEX_KEY, JSON.stringify(list.slice(0, 50)));
  return null;
}

export function loadProjectFromLibrary(id: string): Project {
  const raw = safeGet(PROJECT_PREFIX + id);
  if (!raw) throw new Error('找不到这个作品');
  return normalizeProject(JSON.parse(raw));
}

export function deleteProjectFromLibrary(id: string) {
  try {
    localStorage.removeItem(PROJECT_PREFIX + id);
  } catch {
    /* ignore */
  }
  safeSet(INDEX_KEY, JSON.stringify(listSavedProjects().filter((p) => p.id !== id)));
}

/* ------------------------------ 文件 ------------------------------ */

export function exportProjectFile(project: Project) {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${project.meta.name || '我的作品'}.shapecraft.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importProjectFile(file: File): Promise<Project> {
  if (file.size > 20 * 1024 * 1024) throw new Error('文件太大了（超过 20MB）');
  const text = await file.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('文件内容不是有效的 JSON');
  }
  return normalizeProject(json);
}
