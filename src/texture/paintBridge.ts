import type { Intersection, Mesh } from 'three';
import { FACE_NAMES, type ObjectKind, type PaintSlot } from '../types/scene';

/**
 * 3D 视口 ↔ 绘画编辑器 的桥梁。
 * 绘画编辑器打开时注册当前画布；孩子直接在 3D 物体表面上按下拖动时，
 * 视口把命中点的 UV 坐标换算成画布坐标，交给编辑器用同一套画笔/贴纸工具绘制。
 */
export interface PaintBridge {
  objectId: string;
  slot: PaintSlot;
  width: number;
  height: number;
  begin(x: number, y: number): void;
  move(x: number, y: number): void;
  /** 笔离开物体表面：下一次移动重新起笔，不连线 */
  lift(): void;
  end(): void;
}

export const paintBridge: { current: PaintBridge | null } = { current: null };

/** 把三角面上的 UV（0~1，v 向上）换算成画布像素坐标（y 向下） */
export function uvToCanvas(uv: { x: number; y: number }, width: number, height: number) {
  return { x: uv.x * width, y: (1 - uv.y) * height };
}

/** 单材质网格的命中结果总是材质 0，仍可从三角形所属分组得到真正的面。 */
export function paintSlotForHit(kind: ObjectKind, hit: Intersection): PaintSlot | null {
  const mesh = hit.object as Mesh;
  let mi = hit.face?.materialIndex ?? 0;
  if (mesh.isMesh && !Array.isArray(mesh.material) && hit.faceIndex != null) {
    const offset = hit.faceIndex * 3;
    mi = mesh.geometry.groups.find((g) => offset >= g.start && offset < g.start + g.count)?.materialIndex ?? mi;
  }
  if (kind === 'box') return FACE_NAMES[mi] ?? null;
  if (kind === 'sphere' || kind === 'solid' || kind === 'extrude') return 'surface';
  if (kind === 'cylinder' || kind === 'cone') return mi === 1 ? 'capTop' : mi === 2 ? 'capBottom' : 'surface';
  return null;
}
