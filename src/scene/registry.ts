import type * as THREE from 'three';
import { DEG, type TRS } from './transforms';

/** Object3D 注册表：物体 id → three 对象（给控制柄、选框、碰撞检测、导出使用） */
export const objectRegistry = new Map<string, THREE.Object3D>();

/** 动画帧和同步重置共用，保证渲染和碰撞读取相同的局部变换。 */
export function applyTransform(g: THREE.Object3D, { position, rotation, scale }: TRS) {
  g.position.set(...position);
  g.rotation.set(rotation[0] * DEG, rotation[1] * DEG, rotation[2] * DEG);
  g.scale.set(scale[0] || 1e-4, scale[1] || 1e-4, scale[2] || 1e-4);
}
