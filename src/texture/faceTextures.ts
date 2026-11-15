import * as THREE from 'three';
import type { PaintSlot } from '../types/scene';
import { paintCanvasSize } from '../types/scene';

/**
 * 方块表面纹理管理器。
 * 每个 (物体, 面) 对应一个画布 + CanvasTexture。
 * 画布内容 = 物体底色 + 绘画层（透明 PNG）。
 * 绘画编辑器可以直接拿到同一个纹理并实时刷新，做到“边画边在 3D 上看到”。
 */

export interface FaceTextureEntry {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  color: string;
  layer: string | null;
  /** 防止旧的图片加载覆盖新的内容 */
  token: number;
}

const registry = new Map<string, FaceTextureEntry>();
const imageCache = new Map<string, HTMLImageElement>();

export const faceKey = (objectId: string, face: string) => `${objectId}:${face}`;

export function loadImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src);
  if (cached && cached.complete) return Promise.resolve(cached);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (imageCache.size > 200) imageCache.clear();
      imageCache.set(src, img);
      resolve(img);
    };
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = src;
  });
}

export function getFaceEntry(objectId: string, face: PaintSlot): FaceTextureEntry {
  const key = faceKey(objectId, face);
  let entry = registry.get(key);
  if (!entry) {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = paintCanvasSize(face);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    entry = { canvas, texture, color: '', layer: null, token: 0 };
    registry.set(key, entry);
  }
  return entry;
}

/** 立即用一个图层画布（或图片）合成纹理 */
export function composeNow(entry: FaceTextureEntry, color: string, layer: CanvasImageSource | null) {
  const ctx = entry.canvas.getContext('2d')!;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = color;
  const { width, height } = entry.canvas;
  ctx.fillRect(0, 0, width, height);
  if (layer) ctx.drawImage(layer, 0, 0, width, height);
  entry.texture.needsUpdate = true;
}

/** 根据底色 + dataURL 更新纹理（必要时异步加载图片） */
export function syncFaceEntry(entry: FaceTextureEntry, color: string, layer: string | null) {
  if (entry.color === color && entry.layer === layer) return;
  entry.color = color;
  entry.layer = layer;
  const token = ++entry.token;
  if (!layer) {
    composeNow(entry, color, null);
    return;
  }
  const cached = imageCache.get(layer);
  if (cached && cached.complete) {
    composeNow(entry, color, cached);
    return;
  }
  // 先画底色，避免出现黑色
  if (entry.token === 1) composeNow(entry, color, null);
  loadImage(layer)
    .then((img) => {
      if (entry.token === token) composeNow(entry, color, img);
    })
    .catch(() => {
      /* 忽略损坏的图片 */
    });
}

export function disposeObjectTextures(objectId: string) {
  for (const [key, entry] of registry) {
    if (key.startsWith(objectId + ':')) {
      entry.texture.dispose();
      registry.delete(key);
    }
  }
}

/** 绘画时实时刷新（取消尚未完成的图片加载） */
export function composeLive(objectId: string, face: PaintSlot, color: string, layer: HTMLCanvasElement) {
  const entry = getFaceEntry(objectId, face);
  entry.token++;
  entry.color = color;
  composeNow(entry, color, layer);
}
