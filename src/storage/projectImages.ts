import type { Project } from '../types/scene';

// 工坊内始终使用展开的可编辑数据。只有带重复图片的存档才使用图片表。
export const SHARED_IMAGE_VERSION = 2;

export function isDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('data:image/');
}

export function packProject(project: Project) {
  const ids = new Map<string, number>();
  let repeated = false;
  function encode(value: string | null | undefined) {
    if (!value) return value;
    const id = ids.get(value);
    if (id !== undefined) {
      repeated = true;
      return id;
    }
    const next = ids.size;
    ids.set(value, next);
    return next;
  }

  const objects = project.objects.map((obj) => {
    const faces = Object.entries(obj.faces ?? {});
    if (!faces.length && !obj.expressions?.length) return obj;
    return {
      ...obj,
      faces: Object.fromEntries(faces.map(([slot, data]) => [slot, encode(data)])),
      expressions: obj.expressions?.map((e) => ({ ...e, data: encode(e.data) })),
    };
  });
  if (!repeated) return project;
  return { ...project, version: SHARED_IMAGE_VERSION, images: [...ids.keys()], objects };
}

export function imageTable(raw: unknown): string[] {
  if (!Array.isArray(raw) || !raw.every(isDataUrl)) throw new Error('作品里的图片表无效，请检查文件。');
  return raw;
}

export function readImage(data: unknown, images?: readonly string[]): string | undefined {
  if (!images) return isDataUrl(data) ? data : undefined;
  if (data == null) return undefined;
  if (typeof data !== 'number' || !Number.isInteger(data) || data < 0 || data >= images.length) {
    throw new Error('作品里的图片引用无效，请检查文件。');
  }
  return images[data];
}
