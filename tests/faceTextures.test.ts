import { afterEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { buildGeometry } from '../src/geometry/buildGeometry';
import { defaultParams } from '../src/scene/factory';
import { paintSlotForHit } from '../src/texture/paintBridge';
import { composeLive, editableTexture, loadImage, sharedTexture } from '../src/texture/faceTextures';
import type { ObjectKind, PaintSlot, Vec3 } from '../src/types/scene';

const hits: [ObjectKind, Vec3, PaintSlot][] = [
  ['box', [2, 0, 0], 'right'], ['box', [-2, 0, 0], 'left'],
  ['box', [0, 2, 0], 'top'], ['box', [0, -2, 0], 'bottom'],
  ['box', [0, 0, 2], 'front'], ['box', [0, 0, -2], 'back'],
  ['cylinder', [0, 2, 0], 'capTop'], ['cylinder', [0, -2, 0], 'capBottom'],
  ['cylinder', [0, 0, 2], 'surface'], ['cone', [0, -2, 0], 'capBottom'],
];

it.each(hits)('单材质的 %s 从 %j 点选能得到 %s', (kind, from, slot) => {
  const geometry = buildGeometry(defaultParams(kind)).geometry!;
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  const origin = new THREE.Vector3(...from);
  const ray = new THREE.Raycaster(origin, origin.clone().negate().normalize());
  expect(paintSlotForHit(kind, ray.intersectObject(mesh)[0])).toBe(slot);
  mesh.material.dispose();
  geometry.dispose();
});

afterEach(() => vi.unstubAllGlobals());

it('重复贴图只加载一次，画笔独占画布，迟到的图片不会覆盖画笔，最后一个面离开时释放纹理', async () => {
  const loads: { onload: () => void }[] = [];
  vi.stubGlobal('Image', class {
    onload!: () => void;
    constructor() { loads.push(this); }
  });
  vi.stubGlobal('document', { createElement: () => ({
    getContext: () => ({ fillRect() {}, drawImage() {} }),
  }) });
  const src = 'data:image/png;base64,QQ==';
  const first = sharedTexture('front', '#ffffff', src);
  const second = sharedTexture('left', '#ffffff', src);
  const other = sharedTexture('front', '#abcdef', src);
  const wide = sharedTexture('surface', '#ffffff', src);
  const edit = editableTexture('a', 'front');
  edit.sync('#ffffff', src);
  expect(first.texture).toBe(second.texture);
  for (const handle of [other, wide, edit]) expect(handle.texture).not.toBe(first.texture);
  const disposed = vi.fn();
  first.texture.addEventListener('dispose', disposed);
  first.release();
  expect(disposed).not.toHaveBeenCalled();
  composeLive('a', 'front', '#ffffff', {} as HTMLCanvasElement);
  const paintedVersion = edit.texture.version;
  const oldVersion = first.texture.version;
  const task = loadImage(src);
  expect(loads).toHaveLength(1);
  loads[0].onload();
  await task;
  expect(edit.texture.version).toBe(paintedVersion);
  expect(second.texture.version).toBeGreaterThan(oldVersion);
  for (const handle of [second, other, wide, edit]) handle.release();
  expect(disposed).toHaveBeenCalledOnce();
});
