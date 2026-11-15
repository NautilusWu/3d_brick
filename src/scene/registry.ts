import type * as THREE from 'three';

/** Object3D 注册表：物体 id → three 对象（给控制柄、选框、碰撞检测、导出使用） */
export const objectRegistry = new Map<string, THREE.Object3D>();
