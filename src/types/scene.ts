/**
 * 场景数据模型 —— 保存的是“可编辑的参数”，而不是最终三角网格。
 * 所有角度以“度”为单位保存，便于孩子理解与编辑。
 */

export type Vec3 = [number, number, number];

export type ObjectKind =
  | 'box'
  | 'sphere'
  | 'cylinder'
  | 'cone'
  | 'line'
  | 'polyline'
  | 'curve'
  | 'group';

export interface BoxParams {
  kind: 'box';
  width: number;
  height: number;
  depth: number;
}
export interface SphereParams {
  kind: 'sphere';
  radius: number;
}
export interface CylinderParams {
  kind: 'cylinder';
  radiusTop: number;
  radiusBottom: number;
  height: number;
}
export interface ConeParams {
  kind: 'cone';
  radius: number;
  height: number;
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

/** 每个面的绘画层（透明 PNG 的 dataURL），null 表示没画 */
export type FaceTextures = Partial<Record<FaceName, string | null>>;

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
  /** 仅长方体：六个面的绘画 */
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

export interface Project {
  /** 数据格式版本号 */
  version: number;
  app: 'shapecraft-3d';
  meta: ProjectMeta;
  objects: SceneObject[];
}

export const PROJECT_VERSION = 1;

export type WorkMode = 'build' | 'paint' | 'code' | 'play';
export type TransformMode = 'translate' | 'rotate' | 'scale';
