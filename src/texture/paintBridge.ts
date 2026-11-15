import type { PaintSlot } from '../types/scene';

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
