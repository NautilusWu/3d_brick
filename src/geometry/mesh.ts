import { tr } from '../i18n/language';
import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import type { MeshParams } from '../types/scene';

export function readMesh(raw: unknown): MeshParams {
  const { vertices, triangles, crease } = (raw ?? {}) as Partial<MeshParams>;
  if (
    !Array.isArray(vertices) || !Array.isArray(triangles) ||
    vertices.length < 9 || vertices.length > 150000 || vertices.length % 3 ||
    triangles.length < 3 || triangles.length > 300000 || triangles.length % 3 ||
    !vertices.every(x => Number.isFinite(x) && Math.abs(x) <= 2000) ||
    !triangles.every(i => Number.isInteger(i) && i >= 0 && i < vertices.length / 3)
  ) {
    throw new Error(tr('网格顶点或三角面数据无效。'));
  }
  return {
    kind: 'mesh', vertices, triangles,
    crease: typeof crease === 'number' && Number.isFinite(crease) ? Math.min(180, Math.max(0, crease)) : 35,
  };
}

/** 只在共用顶点的相邻面间平滑，避免两片贴近的薄甲互相影响。 */
export function buildMesh({ vertices, triangles, crease }: MeshParams) {
  const positions = new Float32Array(triangles.length * 3);
  const normals = new Float32Array(positions.length);
  const faces = new Array<Vector3>(triangles.length / 3);
  const neighbors: number[][] = Array.from({ length: vertices.length / 3 }, () => []);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let i = 0; i < triangles.length; i += 3) {
    a.fromArray(vertices, triangles[i] * 3);
    b.fromArray(vertices, triangles[i + 1] * 3);
    c.fromArray(vertices, triangles[i + 2] * 3);
    a.toArray(positions, i * 3);
    b.toArray(positions, i * 3 + 3);
    c.toArray(positions, i * 3 + 6);
    faces[i / 3] = new Vector3().crossVectors(b.sub(a), c.sub(a)).normalize();
    for (let j = 0; j < 3; j++) neighbors[triangles[i + j]].push(i / 3);
  }
  const threshold = Math.cos(crease * Math.PI / 180);
  for (let i = 0; i < triangles.length; i++) {
    const face = faces[Math.floor(i / 3)];
    const adjacent = neighbors[triangles[i]];
    a.set(0, 0, 0);
    // 极高连接度的顶点保留硬边，避免异常文件触发平方级遍历。
    if (crease > 0 && adjacent.length <= 128) {
      for (const j of adjacent) if (face.dot(faces[j]) > threshold) a.add(faces[j]);
    }
    if (a.lengthSq() === 0) a.copy(face);
    a.normalize().toArray(normals, i * 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(positions, 3));
  g.setAttribute('normal', new BufferAttribute(normals, 3));
  return g;
}
