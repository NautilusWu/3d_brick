import { tr } from '../i18n/language';
import type { Project } from '../types/scene';

// 工坊内始终使用展开的可编辑数据。重复图片和大型作品中的图片统一写入图片表。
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

  // 大场景只省略 normalizeObject 能精确还原的默认字段，旧版 JSON 读取器也认识。
  const compact = project.objects.length >= 2000;
  const objects = project.objects.map((obj) => {
    const faces = Object.entries(obj.faces ?? {});
    if (!compact && !faces.length && !obj.expressions?.length) return obj;
    const { material: m, rotation, scale } = obj;
    return {
      ...obj,
      rotation: compact && rotation.every(v => v === 0) ? undefined : rotation,
      scale: compact && scale.every(v => v === 1) ? undefined : scale,
      visible: compact && obj.visible ? undefined : obj.visible,
      parentId: compact && obj.parentId === null ? undefined : obj.parentId,
      script: compact && !obj.script ? undefined : obj.script,
      material: compact && !m.glow && m.roughness === 0.55 && m.metalness === 0.05 && m.opacity === 1 ? undefined : m,
      faces: faces.length ? Object.fromEntries(faces.map(([slot, data]) => [slot, encode(data)])) : undefined,
      expressions: obj.expressions?.length ? obj.expressions.map((e) => ({ ...e, data: encode(e.data) })) : undefined,
    };
  });
  // 精简后的对象可能已有图片序号，即使只用了一次也要带上图片表。
  if (!repeated && !compact) return project;
  if (!ids.size) return { ...project, objects };
  return { ...project, version: SHARED_IMAGE_VERSION, images: [...ids.keys()], objects };
}

export function imageTable(raw: unknown): string[] {
  if (!Array.isArray(raw) || !raw.every(isDataUrl)) throw new Error(tr('作品里的图片表无效，请检查文件。'));
  return raw;
}

export function readImage(data: unknown, images?: readonly string[]): string | undefined {
  if (!images) return isDataUrl(data) ? data : undefined;
  if (data == null) return undefined;
  if (typeof data !== 'number' || !Number.isInteger(data) || data < 0 || data >= images.length) {
    throw new Error(tr('作品里的图片引用无效，请检查文件。'));
  }
  return images[data];
}
