import type { SolidType } from '../geometry/profiles';

/**
 * 场景数据模型 —— 保存的是“可编辑的参数”，而不是最终三角网格。
 * 所有角度以“度”为单位保存，便于孩子理解与编辑。
 */

export type Vec3 = [number, number, number];

export type ObjectKind =
  | 'mesh'
  | 'solid'
  | 'extrude'
  | 'box'
  | 'sphere'
  | 'cylinder'
  | 'cone'
  | 'line'
  | 'polyline'
  | 'curve'
  | 'group';

export interface MeshParams {
  kind: 'mesh';
  vertices: number[];
  triangles: number[];
  crease: number;
}
export type Point2 = [number, number];
export interface ExtrudeParams {
  kind: 'extrude';
  points: Point2[];
  depth: number;
  round: number;
}
export interface SolidParams {
  kind: 'solid';
  type: SolidType;
  width: number;
  height: number;
  depth: number;
  detail: number;
}

export interface BoxParams {
  kind: 'box';
  width: number;
  height: number;
  depth: number;
}
/** 球、圆柱、圆锥可选的“边数”：数字小就是低多边形（Low Poly）风格；不写时用平滑的 48 边 */
export const SMOOTH_SEGMENTS = 48;
export const MIN_SEGMENTS = 3;
export const LOW_POLY_MAX = 16;

export interface SphereParams {
  kind: 'sphere';
  radius: number;
  segments?: number;
}
export interface CylinderParams {
  kind: 'cylinder';
  radiusTop: number;
  radiusBottom: number;
  height: number;
  segments?: number;
}
export interface ConeParams {
  kind: 'cone';
  radius: number;
  height: number;
  segments?: number;
}
export interface LineParams {
  kind: 'line';
  start: Vec3;
  end: Vec3;
  thickness: number;
}
export interface PolylineParams {
  kind: 'polyline';
  points: Vec3[];
  thickness: number;
  closed: boolean;
  speedLimits?: { from: number; to: number; speed: number }[];
  road?: { width: number; depth: number; from: number; to: number };
}
/** 参数曲线：x(t), y(t), z(t)。数学坐标中 z 朝上。 */
export interface CurveParams {
  kind: 'curve';
  xExpr: string;
  yExpr: string;
  zExpr: string;
  /** t 的起止，可以是表达式，例如 "6*pi" */
  tMin: string;
  tMax: string;
  samples: number;
  /** 用户自定义的参数（R、h 等） */
  variables: Record<string, number>;
  /** 是否变成有厚度的管子 */
  tube: boolean;
  tubeRadius: number;
  closed: boolean;
  /** 来自哪个预设（仅用于界面显示） */
  preset?: string;
}
export interface GroupParams {
  kind: 'group';
}

export type GeometryParams =
  | MeshParams
  | SolidParams
  | ExtrudeParams
  | BoxParams
  | SphereParams
  | CylinderParams
  | ConeParams
  | LineParams
  | PolylineParams
  | CurveParams
  | GroupParams;

/** 长方体六个面，顺序与 three.js BoxGeometry 的材质顺序一致 */
export const FACE_NAMES = ['right', 'left', 'top', 'bottom', 'front', 'back'] as const;
export type FaceName = (typeof FACE_NAMES)[number];
export const FACE_LABELS: Record<FaceName, string> = {
  right: '右面',
  left: '左面',
  top: '顶面',
  bottom: '底面',
  front: '正面',
  back: '背面',
};

/**
 * 绘画槽：长方体有六个面；球、圆柱、圆锥有一张包住侧面的“表面”画布
 * （画布中间对应物体正面，左右两边在背后接起来）；
 * 圆柱还有顶面、底面两张圆形画布，圆锥有底面。
 */
export type PaintSlot = FaceName | 'surface' | 'capTop' | 'capBottom';
export const PAINTABLE_KINDS: ObjectKind[] = ['box', 'sphere', 'cylinder', 'cone', 'solid', 'extrude'];
export const isPaintable = (kind: ObjectKind) => PAINTABLE_KINDS.includes(kind);
export function paintSlotsFor(kind: ObjectKind): PaintSlot[] {
  switch (kind) {
    case 'box':
      return [...FACE_NAMES];
    case 'solid':
    case 'extrude':
    case 'sphere':
      return ['surface'];
    case 'cylinder':
      return ['surface', 'capTop', 'capBottom'];
    case 'cone':
      return ['surface', 'capBottom'];
    default:
      return [];
  }
}
export const SLOT_LABELS: Record<PaintSlot, string> = {
  ...FACE_LABELS,
  surface: '侧面',
  capTop: '顶面',
  capBottom: '底面',
};
/** 圆形底面画布 */
export const isCapSlot = (slot: PaintSlot) => slot === 'capTop' || slot === 'capBottom';
/** 界面里记住的“正在画的面”不一定适用于当前物体：换成这个物体能画的面 */
export function resolvePaintSlot(kind: ObjectKind, wanted: PaintSlot): PaintSlot {
  const slots = paintSlotsFor(kind);
  if (slots.includes(wanted)) return wanted;
  return kind === 'box' ? 'front' : 'surface';
}
/** 绘画画布尺寸（像素） */
export function paintCanvasSize(slot: PaintSlot): [number, number] {
  return slot === 'surface' ? [1024, 512] : [512, 512];
}

/** 每个面的绘画层（透明 PNG 的 dataURL），null 表示没画 */
export type FaceTextures = Partial<Record<PaintSlot, string | null>>;

/** 孩子自己画好并保存的表情 */
export interface CustomExpression {
  id: string;
  name: string;
  data: string; // PNG dataURL
}

/** Blockly 工作区（Blockly.serialization.workspaces.save 的 JSON） */
export interface ObjectScript {
  workspace: unknown;
}

export interface MaterialSettings {
  glow?: number;
  roughness: number;
  metalness: number;
  opacity: number;
}

export interface SceneObject {
  id: string;
  name: string;
  kind: ObjectKind;
  params: GeometryParams;
  position: Vec3;
  /** 角度（度），XYZ 顺序 */
  rotation: Vec3;
  scale: Vec3;
  color: string;
  material: MaterialSettings;
  visible: boolean;
  /** 所在分组的 id；null 表示在场景根部 */
  parentId: string | null;
  /** 可绘画物体：长方体六个面 / 曲面物体的“表面” */
  faces?: FaceTextures;
  /** 仅长方体：保存的自定义表情 */
  expressions?: CustomExpression[];
  /** 角色的积木程序 */
  script?: ObjectScript | null;
}

export interface ProjectMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** 示例项目的引导步骤 */
  guide?: string[];
}

/** 舞台（背景）设置 */
export interface StageSettings {
  /** 背景预设 id，见 scene/stage.ts */
  backdrop: string;
  camera?: { position: Vec3; target: Vec3 };
}

export interface Project {
  /** 数据格式版本号 */
  version: number;
  app: 'shapecraft-3d';
  meta: ProjectMeta;
  objects: SceneObject[];
  /** 舞台背景（可选，旧作品没有这一项时用默认的天空） */
  stage?: StageSettings;
}

export const PROJECT_VERSION = 1;

export type WorkMode = 'build' | 'paint' | 'code' | 'play';
export type TransformMode = 'translate' | 'rotate' | 'scale';
