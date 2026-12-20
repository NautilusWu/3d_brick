import { tr } from '../i18n/language';
import type { GeometryParams, ObjectKind, SceneObject, Vec3 } from '../types/scene';
import { createObject, curveFromPreset } from '../scene/factory';
import { expressionDataURL } from '../texture/stickers';
import { TEMPLATE_VERSION, type Template } from './template';

/**
 * 内置模板：城堡、怪兽、小鸡、小羊、卫兵，以及基础模型。
 * 每个模板都由多个独立的零件组成（零件放在组合里），可以单独选中、移动、删除、复制、替换。
 * “零件”也单独列出来，可以拼到别的作品上，或者替换掉选中的零件。
 */

type Opts = {
  params?: GeometryParams;
  position?: Vec3;
  rotation?: Vec3;
  scale?: Vec3;
  color?: string;
  faces?: SceneObject['faces'];
  material?: SceneObject['material'];
};

/** 一个小小的搭建工具：往列表里加物体，返回 id */
class Builder {
  objects: SceneObject[] = [];
  add(kind: ObjectKind, name: string, parent: string | null, o: Opts = {}): string {
    const obj = createObject(kind, {
      name: tr(name),
      parentId: parent,
      params: o.params,
      position: o.position ?? [0, 0, 0],
      rotation: o.rotation,
      scale: o.scale,
      color: o.color,
      faces: o.faces,
      material: o.material,
    });
    this.objects.push(obj);
    return obj.id;
  }
  group(name: string, parent: string | null, position: Vec3 = [0, 0, 0], rotation?: Vec3): string {
    return this.add('group', name, parent, { position, rotation });
  }
}

const box = (width: number, height: number, depth: number): GeometryParams => ({ kind: 'box', width, height, depth });
const sphere = (radius: number, segments?: number): GeometryParams => ({ kind: 'sphere', radius, ...(segments ? { segments } : {}) });
const cyl = (radiusTop: number, radiusBottom: number, height: number, segments?: number): GeometryParams => ({
  kind: 'cylinder',
  radiusTop,
  radiusBottom,
  height,
  ...(segments ? { segments } : {}),
});
const cone = (radius: number, height: number, segments?: number): GeometryParams => ({ kind: 'cone', radius, height, ...(segments ? { segments } : {}) });

function finish(id: string, name: string, emoji: string, b: Builder): Template {
  const now = Date.now();
  const objects = b.objects;
  const root = objects.find((o) => !o.parentId)!;
  root.position = [0, root.position[1], 0];
  return { version: TEMPLATE_VERSION, app: 'shapecraft-template', id, name: tr(name), emoji, createdAt: now, updatedAt: now, objects };
}

/** 只有一个零件（或一个零件组合）的模板 */
function part(id: string, name: string, emoji: string, build: (b: Builder) => void): () => Template {
  return () => {
    const b = new Builder();
    build(b);
    return finish(id, name, emoji, b);
  };
}

/* ================================ 城堡 ================================ */

const STONE = '#ced4da';
const ROOF = '#e03131';
const WOOD = '#8d5524';
const GOLD = '#fcc419';
const WINDOW = '#343a40';

function roundTower(b: Builder, parent: string | null, at: Vec3, name = '塔楼') {
  const g = b.group(name, parent, at);
  b.add('cylinder', '塔身', g, { params: cyl(0.7, 0.75, 2.6), position: [0, 1.3, 0], color: STONE });
  b.add('cone', '塔顶', g, { params: cone(0.95, 1.4), position: [0, 3.3, 0], color: ROOF });
  b.add('box', '窗户', g, { params: box(0.25, 0.45, 0.1), position: [0, 1.9, 0.72], color: WINDOW });
  return g;
}

function squareTower(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('方塔楼', parent, at);
  b.add('box', '塔身', g, { params: box(1.3, 2.6, 1.3), position: [0, 1.3, 0], color: STONE });
  b.add('cone', '金字塔屋顶', g, { params: cone(1.05, 1.2, 4), position: [0, 3.2, 0], rotation: [0, 45, 0], color: ROOF });
  b.add('box', '窗户', g, { params: box(0.25, 0.45, 0.1), position: [0, 1.9, 0.66], color: WINDOW });
  return g;
}

/** 一段城墙：墙 + 城垛（墙头上一个个小方块） */
function wallSegment(b: Builder, parent: string | null, at: Vec3, length: number, rotY = 0, name = '城墙段') {
  const g = b.group(name, parent, at, [0, rotY, 0]);
  b.add('box', '墙', g, { params: box(length, 1.6, 0.4), position: [0, 0.8, 0], color: STONE });
  const n = Math.max(1, Math.floor(length / 1.5));
  for (let i = 0; i < n; i++) {
    const x = -length / 2 + (length / n) * (i + 0.5);
    b.add('box', '城垛', g, { params: box(0.45, 0.35, 0.45), position: [Math.round(x * 100) / 100, 1.775, 0], color: STONE });
  }
  return g;
}

function gate(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('城门', parent, at);
  b.add('box', '左门柱', g, { params: box(0.3, 2, 0.6), position: [-0.95, 1, 0], color: STONE });
  b.add('box', '右门柱', g, { params: box(0.3, 2, 0.6), position: [0.95, 1, 0], color: STONE });
  b.add('cylinder', '拱顶', g, { params: cyl(1.1, 1.1, 0.6), position: [0, 2, 0], rotation: [90, 0, 0], color: STONE });
  b.add('box', '大门', g, { params: box(1.6, 1.8, 0.15), position: [0, 0.9, 0], color: WOOD });
  b.add('sphere', '门环', g, { params: sphere(0.08), position: [0.45, 0.9, 0.1], color: GOLD, material: { roughness: 0.2, metalness: 0.7, opacity: 1 } });
  return g;
}

function flag(b: Builder, parent: string | null, at: Vec3, color = '#ff6b6b') {
  const g = b.group('旗子', parent, at);
  b.add('cylinder', '旗杆', g, { params: cyl(0.04, 0.04, 1.2), position: [0, 0.6, 0], color: '#868e96' });
  b.add('box', '旗面', g, { params: box(0.7, 0.42, 0.04), position: [0.37, 1.0, 0], color });
  return g;
}

function mainKeep(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('主建筑', parent, at);
  b.add('box', '主楼', g, { params: box(2.6, 2.4, 2.2), position: [0, 1.2, 0], color: '#f1f3f5' });
  b.add('cone', '屋顶', g, { params: cone(2, 1.6, 4), position: [0, 3.2, 0], rotation: [0, 45, 0], color: '#5c7cfa' });
  b.add('box', '门', g, { params: box(0.7, 1.1, 0.1), position: [0, 0.55, 1.12], color: WOOD });
  b.add('box', '左窗', g, { params: box(0.45, 0.55, 0.1), position: [-0.75, 1.65, 1.12], color: '#ffe066' });
  b.add('box', '右窗', g, { params: box(0.45, 0.55, 0.1), position: [0.75, 1.65, 1.12], color: '#ffe066' });
  flag(b, g, [0, 3.95, 0], GOLD);
  return g;
}

export function castleTemplate(): Template {
  const b = new Builder();
  const root = b.group('城堡', null);
  const walls = b.group('城墙', root);
  wallSegment(b, walls, [0, 0, -3], 6, 0, '后墙');
  wallSegment(b, walls, [-3, 0, 0], 6, 90, '左墙');
  wallSegment(b, walls, [3, 0, 0], 6, 90, '右墙');
  wallSegment(b, walls, [-2, 0, 3], 2, 0, '前墙（左）');
  wallSegment(b, walls, [2, 0, 3], 2, 0, '前墙（右）');
  gate(b, root, [0, 0, 3]);
  const towers = b.group('塔楼', root);
  roundTower(b, towers, [-3, 0, 3], '左前塔楼');
  roundTower(b, towers, [3, 0, 3], '右前塔楼');
  roundTower(b, towers, [-3, 0, -3], '左后塔楼');
  roundTower(b, towers, [3, 0, -3], '右后塔楼');
  mainKeep(b, root, [0, 0, -0.6]);
  const deco = b.group('装饰', root);
  flag(b, deco, [-3, 3.95, 3]);
  flag(b, deco, [3, 3.95, 3]);
  return finish('builtin-castle', '城堡', '🏰', b);
}

/* ================================ 怪兽 ================================ */

const PURPLE = '#9775fa';
const PURPLE_DARK = '#7950f2';

function monsterHead(b: Builder, parent: string | null, at: Vec3, color = PURPLE) {
  const face = expressionDataURL('happy');
  return b.add('box', '头', parent, { params: box(1.3, 1.1, 1.1), position: at, color, faces: face ? { front: face } : {} });
}

function monsterArm(b: Builder, parent: string | null, at: Vec3, side: -1 | 1) {
  const g = b.group(side < 0 ? '左臂' : '右臂', parent, at, [0, 0, side * 35]);
  b.add('cylinder', '手臂', g, { params: cyl(0.15, 0.13, 0.9), position: [0, -0.45, 0], color: PURPLE_DARK });
  b.add('sphere', '手', g, { params: sphere(0.22), position: [0, -0.95, 0], color: PURPLE_DARK });
  return g;
}

function monsterLeg(b: Builder, parent: string | null, at: Vec3, side: -1 | 1) {
  const g = b.group(side < 0 ? '左腿' : '右腿', parent, at);
  b.add('cylinder', '腿', g, { params: cyl(0.2, 0.22, 0.6), position: [0, 0.3, 0], color: PURPLE_DARK });
  b.add('sphere', '脚', g, { params: sphere(0.3), position: [0, 0.08, 0.12], scale: [1, 0.5, 1.3], color: PURPLE_DARK });
  return g;
}

function horns(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('角', parent, at);
  b.add('cone', '左角', g, { params: cone(0.16, 0.45), position: [-0.4, 0, 0], rotation: [0, 0, 15], color: '#ffd43b' });
  b.add('cone', '右角', g, { params: cone(0.16, 0.45), position: [0.4, 0, 0], rotation: [0, 0, -15], color: '#ffd43b' });
  return g;
}

function monsterWing(b: Builder, parent: string | null, at: Vec3, side: -1 | 1, color = '#d0bfff') {
  return b.add('sphere', side < 0 ? '左翅膀' : '右翅膀', parent, {
    params: sphere(0.7),
    position: at,
    rotation: [0, side * 30, -side * 25],
    scale: [0.15, 0.9, 0.6],
    color,
  });
}

function spikyTail(b: Builder, parent: string | null, at: Vec3) {
  return b.add('cone', '尾巴', parent, { params: cone(0.25, 1.2), position: at, rotation: [-60, 0, 0], color: PURPLE_DARK });
}

function curlyTail(b: Builder, parent: string | null, at: Vec3) {
  const params = curveFromPreset('helix');
  params.variables = { ...params.variables, R: 0.25, h: 0.05 };
  params.tube = true;
  params.tubeRadius = 0.08;
  return b.add('curve', '卷尾巴', parent, { params, position: at, rotation: [90, 0, 0], color: PURPLE_DARK });
}

function bigEyes(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('大眼睛', parent, at);
  for (const side of [-1, 1] as const) {
    b.add('sphere', side < 0 ? '左眼白' : '右眼白', g, { params: sphere(0.2), position: [side * 0.3, 0, 0], color: '#ffffff' });
    b.add('sphere', side < 0 ? '左眼珠' : '右眼珠', g, { params: sphere(0.1), position: [side * 0.3, 0, 0.14], color: '#212529' });
  }
  return g;
}

export function monsterTemplate(): Template {
  const b = new Builder();
  const root = b.group('怪兽', null);
  b.add('sphere', '身体', root, { params: sphere(0.9), position: [0, 1.4, 0], scale: [1, 1.1, 0.9], color: PURPLE });
  monsterHead(b, root, [0, 2.75, 0]);
  horns(b, root, [0, 3.5, 0]);
  monsterArm(b, root, [-0.95, 1.9, 0], -1);
  monsterArm(b, root, [0.95, 1.9, 0], 1);
  monsterLeg(b, root, [-0.45, 0, 0], -1);
  monsterLeg(b, root, [0.45, 0, 0], 1);
  spikyTail(b, root, [0, 0.9, -0.95]);
  monsterWing(b, root, [-0.6, 2.0, -0.65], -1);
  monsterWing(b, root, [0.6, 2.0, -0.65], 1);
  return finish('builtin-monster', '怪兽', '👾', b);
}

/* ================================ 小鸡（低多边形） ================================ */

const CHICK = '#ffd43b';
const CHICK_WING = '#fcc419';
const ORANGE = '#ff922b';
const LP = 10; // 低多边形的边数

function chickWing(b: Builder, parent: string | null, at: Vec3, side: -1 | 1) {
  return b.add('sphere', side < 0 ? '左翅膀' : '右翅膀', parent, {
    params: sphere(0.5, LP),
    position: at,
    rotation: [0, 0, -side * 15],
    scale: [0.3, 0.7, 1],
    color: CHICK_WING,
  });
}

function chickFoot(b: Builder, parent: string | null, at: Vec3, side: -1 | 1) {
  const g = b.group(side < 0 ? '左脚' : '右脚', parent, at);
  b.add('cylinder', '腿', g, { params: cyl(0.06, 0.06, 0.3, 6), position: [0, 0.2, 0], color: ORANGE });
  b.add('box', '脚掌', g, { params: box(0.32, 0.08, 0.4), position: [0, 0.04, 0.1], color: ORANGE });
  return g;
}

function chickComb(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('鸡冠', parent, at);
  b.add('sphere', '鸡冠 1', g, { params: sphere(0.13, 8), position: [0, 0, -0.15], color: '#fa5252' });
  b.add('sphere', '鸡冠 2', g, { params: sphere(0.17, 8), position: [0, 0.08, 0], color: '#fa5252' });
  b.add('sphere', '鸡冠 3', g, { params: sphere(0.13, 8), position: [0, 0, 0.15], color: '#fa5252' });
  return g;
}

function chickBeak(b: Builder, parent: string | null, at: Vec3) {
  return b.add('cone', '嘴巴', parent, { params: cone(0.14, 0.32, 6), position: at, rotation: [90, 0, 0], color: ORANGE });
}

function chickEyes(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('眼睛', parent, at);
  b.add('sphere', '左眼', g, { params: sphere(0.09, 8), position: [-0.22, 0, 0], color: '#212529' });
  b.add('sphere', '右眼', g, { params: sphere(0.09, 8), position: [0.22, 0, 0], color: '#212529' });
  return g;
}

function chickTail(b: Builder, parent: string | null, at: Vec3) {
  return b.add('cone', '尾巴', parent, { params: cone(0.3, 0.6, 6), position: at, rotation: [-50, 0, 0], color: CHICK_WING });
}

function fanTail(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('扇形尾巴', parent, at, [-30, 0, 0]);
  for (const [i, a] of [-30, 0, 30].entries()) {
    b.add('sphere', tr('尾羽 {0}', i + 1), g, { params: sphere(0.35, 8), position: [Math.sin((a * Math.PI) / 180) * 0.25, 0.25, 0], rotation: [0, 0, -a], scale: [0.35, 1, 0.2], color: CHICK_WING });
  }
  return g;
}

export function chickenTemplate(): Template {
  const b = new Builder();
  const root = b.group('小鸡', null);
  b.add('sphere', '身体', root, { params: sphere(0.9, 12), position: [0, 1.1, 0], scale: [1, 0.9, 1.05], color: CHICK });
  const head = b.group('头部', root, [0, 2.05, 0.35]);
  b.add('sphere', '头', head, { params: sphere(0.6, 12), position: [0, 0, 0], color: CHICK });
  chickEyes(b, head, [0, 0.12, 0.52]);
  chickBeak(b, head, [0, -0.05, 0.68]);
  chickComb(b, head, [0, 0.58, 0]);
  chickWing(b, root, [-0.88, 1.15, -0.05], -1);
  chickWing(b, root, [0.88, 1.15, -0.05], 1);
  chickTail(b, root, [0, 1.45, -0.95]);
  chickFoot(b, root, [-0.35, 0, 0.1], -1);
  chickFoot(b, root, [0.35, 0, 0.1], 1);
  return finish('builtin-chicken', '小鸡', '🐤', b);
}

/* ================================ 小羊 ================================ */

const WOOL = '#fff9ed';
const SHEEP_FACE = '#b99275';
const SHEEP_HOOF = '#594539';
const SHEEP_PINK = '#f4b6bd';

function sheepBody(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('绵羊身体', parent, at);
  b.add('sphere', '身体', g, { params: sphere(1, 24), scale: [0.92, 0.7, 1.1], color: WOOL });
  // 两圈交错的毛团围住身体，保留独立零件，方便重新配色和拼装。
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    b.add('sphere', tr('侧面毛团 {0}', i + 1), g, {
      params: sphere(0.34, 20),
      position: [Math.cos(a) * 0.76, 0.03, Math.sin(a) * 0.94],
      scale: [1, 1.1, 1],
      color: WOOL,
    });
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.add('sphere', tr('背上毛团 {0}', i + 1), g, {
      params: sphere(0.36, 20),
      position: [Math.cos(a) * 0.49, 0.49, Math.sin(a) * 0.65],
      color: WOOL,
    });
  }
  b.add('sphere', '背心毛团', g, { params: sphere(0.4, 20), position: [0, 0.56, 0], scale: [1, 0.85, 1.4], color: WOOL });
  return g;
}

function sheepHead(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('小羊头部', parent, at);
  b.add('sphere', '脸', g, { params: sphere(0.7, 24), scale: [0.68, 0.78, 0.55], color: SHEEP_FACE });
  for (const side of [-1, 1] as const) {
    const label = side < 0 ? tr('左') : tr('右');
    const ear = b.group(tr('{0}耳朵', label), g, [side * 0.57, 0.13, 0], [0, 0, side * 22]);
    b.add('sphere', tr('{0}耳', label), ear, { params: sphere(0.37, 20), scale: [1, 0.43, 0.48], color: SHEEP_FACE });
    b.add('sphere', tr('{0}耳内侧', label), ear, { params: sphere(0.25, 20), position: [side * 0.03, 0, 0.13], scale: [1, 0.4, 0.2], color: SHEEP_PINK });
    b.add('sphere', tr('{0}眼', label), g, { params: sphere(0.095, 20), position: [side * 0.19, 0.1, 0.365], scale: [1, 1.15, 0.65], color: '#292524' });
    b.add('sphere', tr('{0}眼高光', label), g, { params: sphere(0.026, 16), position: [side * 0.19 - 0.025, 0.135, 0.42], color: '#ffffff' });
    b.add('sphere', tr('{0}脸颊', label), g, { params: sphere(0.1, 20), position: [side * 0.29, -0.1, 0.3], scale: [1, 0.6, 0.25], color: SHEEP_PINK });
  }
  b.add('sphere', '小嘴周围', g, { params: sphere(0.25, 24), position: [0, -0.22, 0.33], scale: [0.95, 0.6, 0.6], color: '#ead5bf' });
  b.add('sphere', '鼻子', g, { params: sphere(0.065, 20), position: [0, -0.16, 0.48], scale: [1, 0.65, 0.6], color: SHEEP_HOOF });
  b.add('line', '鼻子下方', g, {
    params: { kind: 'line', start: [0, -0.19, 0.487], end: [0, -0.27, 0.487], thickness: 0.018 }, color: SHEEP_HOOF,
  });
  b.add('polyline', '微笑', g, {
    params: { kind: 'polyline', points: [[-0.1, -0.26, 0.46], [-0.06, -0.29, 0.48], [0, -0.27, 0.487], [0.06, -0.29, 0.48], [0.1, -0.26, 0.46]], thickness: 0.018, closed: false },
    color: SHEEP_HOOF,
  });
  for (const [i, x] of [-0.3, -0.1, 0.1, 0.3].entries()) {
    b.add('sphere', tr('额头卷毛 {0}', i + 1), g, { params: sphere(0.2, 20), position: [x, 0.43 + (Math.abs(x) < 0.2 ? 0.05 : 0), 0.12], color: WOOL });
  }
  return g;
}

function sheepLeg(b: Builder, parent: string | null, at: Vec3, name = '小羊腿') {
  const g = b.group(name, parent, at);
  b.add('cylinder', '小腿', g, { params: cyl(0.115, 0.13, 0.48, 16), position: [0, 0.45, 0], color: SHEEP_FACE });
  b.add('sphere', '腿上绒毛', g, { params: sphere(0.21, 20), position: [0, 0.68, 0], color: WOOL });
  b.add('sphere', '小蹄子', g, { params: sphere(0.22, 20), position: [0, 0.132, 0.04], scale: [1, 0.6, 1.15], color: SHEEP_HOOF });
  return g;
}

function sheepTail(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('绒球尾巴', parent, at);
  b.add('sphere', '尾巴根', g, { params: sphere(0.2, 20), color: WOOL });
  b.add('sphere', '尾巴尖', g, { params: sphere(0.24, 20), position: [0, 0.1, -0.22], color: WOOL });
  return g;
}

export function sheepTemplate(): Template {
  const b = new Builder();
  const root = b.group('小羊', null);
  sheepBody(b, root, [0, 1.25, -0.15]);
  sheepHead(b, root, [0, 1.85, 0.96]);
  sheepLeg(b, root, [-0.55, 0, 0.55], '左前腿');
  sheepLeg(b, root, [0.55, 0, 0.55], '右前腿');
  sheepLeg(b, root, [-0.55, 0, -0.8], '左后腿');
  sheepLeg(b, root, [0.55, 0, -0.8], '右后腿');
  sheepTail(b, root, [0, 1.35, -1.3]);
  return finish('builtin-sheep', '小羊', '🐑', b);
}

/* ================================ 卫兵 ================================ */

const GUARD_STEEL = '#aab9cb';
const GUARD_BLUE = '#4263b8';
const GUARD_SKIN = '#f3c9a5';
const GUARD_METAL = { roughness: 0.38, metalness: 0.45, opacity: 1 };

function guardHelmet(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('羽饰头盔', parent, at);
  b.add('sphere', '头盔', g, { params: sphere(0.46, 20), position: [0, 0.08, 0], scale: [1, 1.05, 0.9], color: GUARD_STEEL, material: GUARD_METAL });
  b.add('box', '金色帽沿', g, { params: box(0.76, 0.08, 0.16), position: [0, 0.24, 0.4], color: GOLD, material: GUARD_METAL });
  for (const side of [-1, 1] as const) {
    b.add('box', side < 0 ? '左护颊' : '右护颊', g, { params: box(0.11, 0.36, 0.16), position: [side * 0.37, -0.1, 0.35], color: GUARD_STEEL, material: GUARD_METAL });
  }
  b.add('sphere', '红色羽饰（上）', g, { params: sphere(0.25, 16), position: [0, 0.65, -0.04], scale: [0.4, 1, 1.1], color: '#e6495e' });
  b.add('sphere', '红色羽饰（后）', g, { params: sphere(0.23, 16), position: [0, 0.56, -0.28], scale: [0.4, 0.8, 1.2], color: '#c92a45' });
  return g;
}

function guardHead(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('卫兵头部', parent, at);
  // 笑脸画在独立的方块上，支持绘画和编程时切换表情。
  const face = expressionDataURL('smile');
  b.add('box', '卫兵笑脸', g, { params: box(0.63, 0.6, 0.18), position: [0, -0.09, 0.33], color: GUARD_SKIN, faces: face ? { front: face } : {} });
  guardHelmet(b, g, [0, 0, 0]);
  return g;
}

function guardBody(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('卫兵盔甲', parent, at);
  b.add('box', '胸甲', g, { params: box(0.94, 0.95, 0.54), color: GUARD_STEEL, material: GUARD_METAL });
  b.add('box', '蓝色战袍', g, { params: box(0.68, 0.82, 0.06), position: [0, 0, 0.3], color: GUARD_BLUE });
  b.add('sphere', '金色徽章', g, { params: sphere(0.1, 12), position: [0, 0.17, 0.35], scale: [1, 1, 0.35], color: GOLD, material: GUARD_METAL });
  b.add('box', '腰带', g, { params: box(1, 0.14, 0.59), position: [0, -0.39, 0], color: '#684735' });
  b.add('box', '金色腰带扣', g, { params: box(0.18, 0.17, 0.07), position: [0, -0.39, 0.33], color: GOLD, material: GUARD_METAL });
  b.add('box', '战袍下摆', g, { params: box(0.98, 0.3, 0.58), position: [0, -0.57, 0], color: GUARD_BLUE });
  b.add('box', '红色披风', g, { params: box(0.9, 1.1, 0.08), position: [0, -0.02, -0.37], rotation: [8, 0, 0], color: '#c92a45' });
  b.add('cylinder', '脖子', g, { params: cyl(0.14, 0.14, 0.22, 16), position: [0, 0.52, 0], color: GUARD_SKIN });
  return g;
}

function guardArm(b: Builder, parent: string | null, at: Vec3, side: -1 | 1) {
  const g = b.group(side < 0 ? '左手臂' : '右手臂', parent, at, [0, 0, side * 8]);
  b.add('sphere', '肩甲', g, { params: sphere(0.23, 12), scale: [1, 0.8, 1], color: GUARD_STEEL, material: GUARD_METAL });
  b.add('cylinder', '护臂', g, { params: cyl(0.15, 0.13, 0.6, 12), position: [0, -0.33, 0], color: GUARD_BLUE });
  b.add('sphere', '手套', g, { params: sphere(0.17, 12), position: [0, -0.7, 0.05], color: '#684735' });
  return g;
}

function guardLeg(b: Builder, parent: string | null, at: Vec3, name = '卫兵腿') {
  const g = b.group(name, parent, at);
  b.add('cylinder', '护腿', g, { params: cyl(0.15, 0.14, 0.68, 12), position: [0, 0.6, 0], color: GUARD_STEEL, material: GUARD_METAL });
  b.add('sphere', '护膝', g, { params: sphere(0.18, 12), position: [0, 0.67, 0.1], scale: [1, 1, 0.65], color: GUARD_STEEL, material: GUARD_METAL });
  b.add('box', '靴子', g, { params: box(0.35, 0.28, 0.52), position: [0, 0.14, 0.09], color: '#49382e' });
  return g;
}

function guardShield(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('卫兵盾牌', parent, at);
  b.add('sphere', '金色盾边', g, { params: sphere(0.57, 16), scale: [0.83, 1.1, 0.15], color: GOLD, material: GUARD_METAL });
  b.add('sphere', '蓝色盾面', g, { params: sphere(0.51, 16), position: [0, 0, 0.055], scale: [0.83, 1.1, 0.1], color: GUARD_BLUE });
  b.add('box', '盾牌纹章（竖）', g, { params: box(0.07, 0.69, 0.04), position: [0, 0, 0.11], color: GOLD });
  b.add('box', '盾牌纹章（横）', g, { params: box(0.49, 0.07, 0.04), position: [0, 0.1, 0.11], color: GOLD });
  b.add('sphere', '盾心', g, { params: sphere(0.11, 12), position: [0, 0.1, 0.14], scale: [1, 1, 0.5], color: GOLD, material: GUARD_METAL });
  return g;
}

function guardSpear(b: Builder, parent: string | null, at: Vec3) {
  const g = b.group('卫兵长矛', parent, at);
  b.add('cylinder', '木矛杆', g, { params: cyl(0.045, 0.045, 2.45, 12), position: [0, 1.35, 0], color: '#8d5524' });
  b.add('cylinder', '金色矛箍', g, { params: cyl(0.075, 0.075, 0.09, 12), position: [0, 2.54, 0], color: GOLD, material: GUARD_METAL });
  b.add('cone', '银色矛尖', g, { params: cone(0.14, 0.42, 4), position: [0, 2.785, 0], color: GUARD_STEEL, material: GUARD_METAL });
  return g;
}

export function guardTemplate(): Template {
  const b = new Builder();
  const root = b.group('卫兵', null);
  guardBody(b, root, [0, 1.65, 0]);
  guardHead(b, root, [0, 2.48, 0]);
  guardArm(b, root, [-0.61, 1.98, 0], -1);
  guardArm(b, root, [0.61, 1.98, 0], 1);
  guardLeg(b, root, [-0.25, 0, 0], '左腿');
  guardLeg(b, root, [0.25, 0, 0], '右腿');
  guardShield(b, root, [-0.74, 1.35, 0.35]);
  guardSpear(b, root, [0.76, 0, 0.12]);
  return finish('builtin-guard', '卫兵', '💂', b);
}

/* ================================ 基础模型 ================================ */

function snowman(): Template {
  const b = new Builder();
  const root = b.group('雪人', null);
  b.add('sphere', '下身', root, { params: sphere(0.8), position: [0, 0.8, 0], color: '#ffffff' });
  b.add('sphere', '上身', root, { params: sphere(0.55), position: [0, 2.0, 0], color: '#ffffff' });
  b.add('cone', '胡萝卜鼻子', root, { params: cone(0.08, 0.4), position: [0, 2.0, 0.65], rotation: [90, 0, 0], color: ORANGE });
  b.add('cylinder', '帽子', root, { params: cyl(0.35, 0.35, 0.5), position: [0, 2.75, 0], color: '#343a40' });
  b.add('cylinder', '帽檐', root, { params: cyl(0.55, 0.55, 0.06), position: [0, 2.5, 0], color: '#343a40' });
  return finish('builtin-snowman', '雪人', '⛄', b);
}

function tree(): Template {
  const b = new Builder();
  const root = b.group('小树', null);
  b.add('cylinder', '树干', root, { params: cyl(0.18, 0.25, 1.2), position: [0, 0.6, 0], color: WOOD });
  b.add('cone', '树叶（下）', root, { params: cone(0.9, 1.3, 8), position: [0, 1.6, 0], color: '#40c057' });
  b.add('cone', '树叶（上）', root, { params: cone(0.65, 1.0, 8), position: [0, 2.3, 0], color: '#51cf66' });
  return finish('builtin-tree', '小树', '🌲', b);
}

function house(): Template {
  const b = new Builder();
  const root = b.group('小房子', null);
  b.add('box', '墙', root, { params: box(2, 1.6, 1.8), position: [0, 0.8, 0], color: '#ffe8cc' });
  b.add('cone', '屋顶', root, { params: cone(1.65, 1.1, 4), position: [0, 2.15, 0], rotation: [0, 45, 0], color: ROOF });
  b.add('box', '门', root, { params: box(0.5, 0.9, 0.08), position: [0, 0.45, 0.92], color: WOOD });
  b.add('box', '窗户', root, { params: box(0.45, 0.45, 0.08), position: [0.6, 1.0, 0.92], color: '#74c0fc' });
  return finish('builtin-house', '小房子', '🏠', b);
}

/* ================================ 目录 ================================ */

export type TemplateCategory = 'basic' | 'castle' | 'monster' | 'chicken' | 'sheep' | 'guard';

export interface BuiltinTemplate {
  id: string;
  category: TemplateCategory;
  name: string;
  emoji: string;
  desc: string;
  /** true：完整模型；false：零件 */
  whole: boolean;
  create: () => Template;
}

export const TEMPLATE_CATEGORIES: { id: TemplateCategory | 'mine'; label: string; emoji: string }[] = [
  { id: 'basic', label: '基础模型', emoji: '🧊' },
  { id: 'castle', label: '城堡', emoji: '🏰' },
  { id: 'monster', label: '怪兽', emoji: '👾' },
  { id: 'chicken', label: '小鸡', emoji: '🐤' },
  { id: 'sheep', label: '小羊', emoji: '🐑' },
  { id: 'guard', label: '卫兵', emoji: '💂' },
  { id: 'mine', label: '我的模板', emoji: '⭐' },
];

export const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
  { id: 'snowman', category: 'basic', name: '雪人', emoji: '⛄', desc: '三个球 + 帽子', whole: true, create: snowman },
  { id: 'tree', category: 'basic', name: '小树', emoji: '🌲', desc: '树干 + 两层树叶', whole: true, create: tree },
  { id: 'house', category: 'basic', name: '小房子', emoji: '🏠', desc: '墙、金字塔屋顶、门窗', whole: true, create: house },

  { id: 'castle', category: 'castle', name: '整座城堡', emoji: '🏰', desc: '城墙、城门、4 座塔楼、主建筑、旗子', whole: true, create: castleTemplate },
  { id: 'round-tower', category: 'castle', name: '圆塔楼', emoji: '🗼', desc: '塔身 + 尖屋顶 + 窗户', whole: false, create: part('part-round-tower', '圆塔楼', '🗼', (b) => roundTower(b, null, [0, 0, 0], '圆塔楼')) },
  { id: 'square-tower', category: 'castle', name: '方塔楼', emoji: '🏯', desc: '方塔身 + 金字塔屋顶', whole: false, create: part('part-square-tower', '方塔楼', '🏯', (b) => squareTower(b, null, [0, 0, 0])) },
  { id: 'wall', category: 'castle', name: '城墙段', emoji: '🧱', desc: '一段 4 格长的城墙，带城垛', whole: false, create: part('part-wall', '城墙段', '🧱', (b) => wallSegment(b, null, [0, 0, 0], 4)) },
  { id: 'gate', category: 'castle', name: '城门', emoji: '🚪', desc: '门柱、拱顶、木门', whole: false, create: part('part-gate', '城门', '🚪', (b) => gate(b, null, [0, 0, 0])) },
  { id: 'keep', category: 'castle', name: '主建筑', emoji: '🏛️', desc: '主楼、屋顶、门窗、旗子', whole: false, create: part('part-keep', '主建筑', '🏛️', (b) => mainKeep(b, null, [0, 0, 0])) },
  { id: 'cone-roof', category: 'castle', name: '尖屋顶', emoji: '🔺', desc: '圆锥形的塔顶', whole: false, create: part('part-cone-roof', '尖屋顶', '🔺', (b) => b.add('cone', '尖屋顶', null, { params: cone(0.95, 1.4), position: [0, 0.7, 0], color: ROOF })) },
  { id: 'pyramid-roof', category: 'castle', name: '金字塔屋顶', emoji: '🔻', desc: '四边形的屋顶', whole: false, create: part('part-pyramid-roof', '金字塔屋顶', '🔻', (b) => b.add('cone', '金字塔屋顶', null, { params: cone(1.05, 1.2, 4), position: [0, 0.6, 0], rotation: [0, 45, 0], color: ROOF })) },
  { id: 'flag', category: 'castle', name: '旗子', emoji: '🚩', desc: '旗杆 + 旗面', whole: false, create: part('part-flag', '旗子', '🚩', (b) => flag(b, null, [0, 0, 0])) },

  { id: 'monster', category: 'monster', name: '整只怪兽', emoji: '👾', desc: '头、身体、手臂、腿、尾巴、角、翅膀', whole: true, create: monsterTemplate },
  { id: 'monster-head', category: 'monster', name: '方块头', emoji: '🙂', desc: '带笑脸，可以画画、换表情', whole: false, create: part('part-monster-head', '方块头', '🙂', (b) => monsterHead(b, null, [0, 0.55, 0])) },
  { id: 'monster-body', category: 'monster', name: '圆身体', emoji: '🟣', desc: '圆圆的身体', whole: false, create: part('part-monster-body', '圆身体', '🟣', (b) => b.add('sphere', '身体', null, { params: sphere(0.9), position: [0, 1, 0], scale: [1, 1.1, 0.9], color: PURPLE })) },
  { id: 'monster-arm', category: 'monster', name: '手臂', emoji: '💪', desc: '手臂 + 手', whole: false, create: part('part-monster-arm', '手臂', '💪', (b) => monsterArm(b, null, [0, 1.2, 0], 1)) },
  { id: 'monster-leg', category: 'monster', name: '腿', emoji: '🦵', desc: '腿 + 脚', whole: false, create: part('part-monster-leg', '腿', '🦵', (b) => monsterLeg(b, null, [0, 0, 0], 1)) },
  { id: 'monster-horns', category: 'monster', name: '一对角', emoji: '🦄', desc: '左角 + 右角', whole: false, create: part('part-horns', '一对角', '🦄', (b) => horns(b, null, [0, 0.25, 0])) },
  { id: 'monster-wing', category: 'monster', name: '翅膀', emoji: '🪽', desc: '扁扁的翅膀', whole: false, create: part('part-monster-wing', '翅膀', '🪽', (b) => monsterWing(b, null, [0, 0.9, 0], 1)) },
  { id: 'spiky-tail', category: 'monster', name: '尖尾巴', emoji: '🔱', desc: '圆锥做的尾巴', whole: false, create: part('part-spiky-tail', '尖尾巴', '🔱', (b) => spikyTail(b, null, [0, 0.5, 0])) },
  { id: 'curly-tail', category: 'monster', name: '卷尾巴', emoji: '🌀', desc: '用螺旋线做的尾巴', whole: false, create: part('part-curly-tail', '卷尾巴', '🌀', (b) => curlyTail(b, null, [0, 0.5, 0])) },
  { id: 'big-eyes', category: 'monster', name: '大眼睛', emoji: '👀', desc: '眼白 + 眼珠', whole: false, create: part('part-big-eyes', '大眼睛', '👀', (b) => bigEyes(b, null, [0, 0.3, 0])) },

  { id: 'chicken', category: 'chicken', name: '整只小鸡', emoji: '🐤', desc: '低多边形卡通小鸡：身体、头、眼睛、嘴、翅膀、脚、尾巴、鸡冠', whole: true, create: chickenTemplate },
  { id: 'chick-wing-l', category: 'chicken', name: '左翅膀', emoji: '🪶', desc: '可以单独调角度', whole: false, create: part('part-chick-wing-l', '左翅膀', '🪶', (b) => chickWing(b, null, [0, 0.7, 0], -1)) },
  { id: 'chick-wing-r', category: 'chicken', name: '右翅膀', emoji: '🪶', desc: '可以单独调角度', whole: false, create: part('part-chick-wing-r', '右翅膀', '🪶', (b) => chickWing(b, null, [0, 0.7, 0], 1)) },
  { id: 'chick-foot', category: 'chicken', name: '小脚', emoji: '🦶', desc: '腿 + 脚掌', whole: false, create: part('part-chick-foot', '小脚', '🦶', (b) => chickFoot(b, null, [0, 0, 0], 1)) },
  { id: 'chick-tail', category: 'chicken', name: '短尾巴', emoji: '🔺', desc: '低多边形的小尾巴', whole: false, create: part('part-chick-tail', '短尾巴', '🔺', (b) => chickTail(b, null, [0, 0.3, 0])) },
  { id: 'fan-tail', category: 'chicken', name: '扇形尾巴', emoji: '🦚', desc: '三根尾羽', whole: false, create: part('part-fan-tail', '扇形尾巴', '🦚', (b) => fanTail(b, null, [0, 0.2, 0])) },
  { id: 'chick-comb', category: 'chicken', name: '鸡冠', emoji: '🔴', desc: '三个小红球', whole: false, create: part('part-chick-comb', '鸡冠', '🔴', (b) => chickComb(b, null, [0, 0.2, 0])) },
  { id: 'chick-beak', category: 'chicken', name: '尖嘴巴', emoji: '🔶', desc: '橙色的喙', whole: false, create: part('part-chick-beak', '尖嘴巴', '🔶', (b) => chickBeak(b, null, [0, 0.2, 0])) },
  { id: 'chick-eyes', category: 'chicken', name: '眼睛', emoji: '⚫', desc: '一对黑色圆眼睛', whole: false, create: part('part-chick-eyes', '眼睛', '⚫', (b) => chickEyes(b, null, [0, 0.2, 0])) },

  { id: 'sheep', category: 'sheep', name: '整只小羊', emoji: '🐑', desc: '奶白卷毛、粉耳朵、微笑脸、四只小蹄子和绒球尾巴', whole: true, create: sheepTemplate },
  { id: 'sheep-head', category: 'sheep', name: '小羊头部', emoji: '🐑', desc: '卷毛刘海、耳朵、眼睛和微笑，可整体转动', whole: false, create: part('part-sheep-head', '小羊头部', '🐑', (b) => sheepHead(b, null, [0, 0.55, 0])) },
  { id: 'sheep-body', category: 'sheep', name: '绵羊身体', emoji: '☁️', desc: '由独立毛团拼成的蓬松身体', whole: false, create: part('part-sheep-body', '绵羊身体', '☁️', (b) => sheepBody(b, null, [0, 0.72, 0])) },
  { id: 'sheep-leg', category: 'sheep', name: '小羊腿', emoji: '🐾', desc: '绒毛、小腿和深棕小蹄子', whole: false, create: part('part-sheep-leg', '小羊腿', '🐾', (b) => sheepLeg(b, null, [0, 0, 0])) },
  { id: 'sheep-tail', category: 'sheep', name: '绒球尾巴', emoji: '🤍', desc: '两个软绵绵的毛球', whole: false, create: part('part-sheep-tail', '绒球尾巴', '🤍', (b) => sheepTail(b, null, [0, 0.25, 0])) },

  { id: 'guard', category: 'guard', name: '整位卫兵', emoji: '💂', desc: '银色头盔、红羽饰和披风、蓝色战袍，手持盾牌与长矛', whole: true, create: guardTemplate },
  { id: 'guard-head', category: 'guard', name: '卫兵头部', emoji: '🙂', desc: '带笑脸和羽饰头盔，可以画画、换表情', whole: false, create: part('part-guard-head', '卫兵头部', '🙂', (b) => guardHead(b, null, [0, 0.4, 0])) },
  { id: 'guard-helmet', category: 'guard', name: '羽饰头盔', emoji: '🪖', desc: '银色头盔、金色帽沿、红色羽饰', whole: false, create: part('part-guard-helmet', '羽饰头盔', '🪖', (b) => guardHelmet(b, null, [0, 0.38, 0])) },
  { id: 'guard-body', category: 'guard', name: '卫兵盔甲', emoji: '👕', desc: '胸甲、蓝色战袍、腰带和红色披风', whole: false, create: part('part-guard-body', '卫兵盔甲', '👕', (b) => guardBody(b, null, [0, 0.75, 0])) },
  { id: 'guard-arm', category: 'guard', name: '卫兵手臂', emoji: '💪', desc: '肩甲、护臂和手套，可调整角度', whole: false, create: part('part-guard-arm', '卫兵手臂', '💪', (b) => guardArm(b, null, [0, 0.9, 0], 1)) },
  { id: 'guard-leg', category: 'guard', name: '卫兵腿', emoji: '🥾', desc: '护腿、护膝和靴子', whole: false, create: part('part-guard-leg', '卫兵腿', '🥾', (b) => guardLeg(b, null, [0, 0, 0])) },
  { id: 'guard-shield', category: 'guard', name: '卫兵盾牌', emoji: '🛡️', desc: '金边蓝盾，带金色纹章', whole: false, create: part('part-guard-shield', '卫兵盾牌', '🛡️', (b) => guardShield(b, null, [0, 0.63, 0])) },
  { id: 'guard-spear', category: 'guard', name: '卫兵长矛', emoji: '🔱', desc: '木矛杆、金色矛箍和银色矛尖', whole: false, create: part('part-guard-spear', '卫兵长矛', '🔱', (b) => guardSpear(b, null, [0, 0, 0])) },
];
