import { tr } from '../i18n/language';
import * as THREE from 'three';
import type { PaintSlot } from '../types/scene';
import { paintCanvasSize } from '../types/scene';

interface FaceTexture {
  texture: THREE.CanvasTexture;
  token: number;
}

interface SharedFace extends FaceTexture {
  users: number;
}

const shared = new Map<string, Map<string, SharedFace>>();
const editing = new Map<string, FaceTexture>();
const pending = new Map<string, Promise<HTMLImageElement>>();
const images = new Map<string, HTMLImageElement>();
const IMAGE_CACHE_SIZE = 32;

/** 多个面同时打开同一张图片时只解码一次。失败的任务允许重试。 */
export function loadImage(src: string): Promise<HTMLImageElement> {
  const cached = images.get(src);
  if (cached) return Promise.resolve(cached);
  const task = pending.get(src);
  if (task) return task;
  const result = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (images.size >= IMAGE_CACHE_SIZE) images.delete(images.keys().next().value!);
      images.set(src, img);
      resolve(img);
    };
    img.onerror = () => reject(new Error(tr('图片加载失败')));
    img.src = src;
  }).finally(() => pending.delete(src));
  pending.set(src, result);
  return result;
}

function createTexture(slot: PaintSlot): FaceTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = paintCanvasSize(slot);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, token: 0 };
}

function compose(entry: FaceTexture, color: string, layer: CanvasImageSource | null) {
  const canvas = entry.texture.image as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (layer) ctx.drawImage(layer, 0, 0, canvas.width, canvas.height);
  entry.texture.needsUpdate = true;
}

function sync(entry: FaceTexture, color: string, layer: string | null) {
  const token = ++entry.token;
  const cached = layer && images.get(layer);
  if (cached) return compose(entry, color, cached);
  if (!layer || token === 1) compose(entry, color, null);
  if (!layer) return;
  loadImage(layer).then((img) => {
    if (entry.token === token) compose(entry, color, img);
  }).catch(() => {
    if (entry.token === token) compose(entry, color, null);
  });
}

function dispose(entry: FaceTexture) {
  entry.token++;
  entry.texture.dispose();
}

/** 只读面共享已经合成的底色和图案。最后一个使用者离开时释放显存。 */
export function sharedTexture(slot: PaintSlot, color: string, layer: string) {
  const key = paintCanvasSize(slot)[0] + ':' + color;
  const variants = shared.get(layer) ?? new Map<string, SharedFace>();
  let entry = variants.get(key);
  if (!entry) {
    entry = { ...createTexture(slot), users: 0 };
    variants.set(key, entry);
    shared.set(layer, variants);
    sync(entry, color, layer);
  }
  const current = entry;
  current.users++;
  return {
    texture: current.texture,
    release() {
      if (--current.users > 0) return;
      variants.delete(key);
      if (!variants.size) shared.delete(layer);
      dispose(current);
    },
  };
}

/** 在编辑中的面始终独占画布，画笔和撤销都不能改动其他物体。 */
export function editableTexture(objectId: string, slot: PaintSlot) {
  const key = objectId + ':' + slot;
  const entry = createTexture(slot);
  editing.set(key, entry);
  return {
    texture: entry.texture,
    sync: (color: string, layer: string | null) => sync(entry, color, layer),
    release() {
      if (editing.get(key) === entry) editing.delete(key);
      dispose(entry);
    },
  };
}

export function composeLive(objectId: string, slot: PaintSlot, color: string, canvas: HTMLCanvasElement) {
  const entry = editing.get(objectId + ':' + slot);
  if (!entry) return;
  entry.token++;
  compose(entry, color, canvas);
}
