import * as THREE from 'three';
import type { Project } from '../types/scene';
import { objectRegistry } from '../scene/registry';

/**
 * 把当前 3D 场景导出成通用模型文件：
 * - GLB：带颜色和绘画纹理，可以在其他 3D 软件、网页里打开
 * - STL：只有形状，用于 3D 打印（单位换算成毫米、Z 轴朝上）
 * 细线模式的曲线（没有厚度）导出时会自动变成一根细管子。
 */

/** 细线曲线导出成管子时的半径（场景单位；STL 里约 1 毫米） */
export const EXPORT_LINE_RADIUS = 0.05;

/** 把细线（userData.exportLine）换成真正有厚度的管子 */
function lineToTube(points: [number, number, number][], color: string): THREE.Mesh | null {
  if (points.length < 2) return null;
  const pts = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const closed = pts.length > 2 && pts[0].distanceTo(pts[pts.length - 1]) < 1e-6;
  if (closed) pts.pop();
  const curve = new THREE.CatmullRomCurve3(pts, closed, 'centripetal');
  const segments = Math.min(1200, Math.max(16, pts.length * 2));
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(curve, segments, EXPORT_LINE_RADIUS, 8, closed),
    new THREE.MeshStandardMaterial({ color }),
  );
  mesh.name = '曲线';
  return mesh;
}

/** 1 个场景单位 = 20 毫米（小怪兽打印出来大约 5 厘米高） */
export const STL_MM_PER_UNIT = 20;

export function buildExportRoot(project: Project): { root: THREE.Group; count: number } {
  const root = new THREE.Group();
  root.name = project.meta.name || 'ShapeCraft';
  let count = 0;
  for (const o of project.objects) {
    if (o.parentId || !o.visible) continue;
    const src = objectRegistry.get(o.id);
    if (!src) continue;
    const clone = src.clone(true);
    const remove: THREE.Object3D[] = [];
    clone.traverse((c) => {
      if (c !== clone && (c.userData.noExport || !c.visible)) remove.push(c);
    });
    remove.forEach((c) => c.parent?.remove(c));
    const lines: THREE.Object3D[] = [];
    clone.traverse((c) => {
      if (c.userData.exportLine) lines.push(c);
    });
    for (const holder of lines) {
      const { points, color } = holder.userData.exportLine as { points: [number, number, number][]; color: string };
      const tube = lineToTube(points, color);
      if (tube) holder.add(tube);
    }
    clone.name = o.name;
    root.add(clone);
    clone.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) count++;
    });
  }
  root.updateMatrixWorld(true);
  return { root, count };
}

function download(data: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const safeName = (p: Project) => (p.meta.name || '我的作品').replace(/[\\/:*?"<>|]/g, '_');

/** 导出 GLB。返回导出的网格数量 */
export async function exportGLB(project: Project): Promise<number> {
  const { root, count } = buildExportRoot(project);
  if (!count) throw new Error('场景里没有可以导出的立体物体');
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
  const result = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true });
  download(result as ArrayBuffer, `${safeName(project)}.glb`, 'model/gltf-binary');
  return count;
}

/** 导出 STL（二进制）。返回导出的网格数量 */
export async function exportSTL(project: Project): Promise<number> {
  const { root, count } = buildExportRoot(project);
  if (!count) throw new Error('场景里没有可以导出的立体物体');
  // 3D 打印软件通常 Z 轴朝上、单位是毫米
  const wrapper = new THREE.Group();
  wrapper.rotation.x = Math.PI / 2;
  wrapper.scale.setScalar(STL_MM_PER_UNIT);
  wrapper.add(root);
  wrapper.updateMatrixWorld(true);
  const { STLExporter } = await import('three/examples/jsm/exporters/STLExporter.js');
  const data = new STLExporter().parse(wrapper, { binary: true }) as DataView;
  download(data, `${safeName(project)}.stl`, 'model/stl');
  return count;
}
