/**
 * 舞台背景预设。作品里只保存预设的 id（例如 "night"），
 * 颜色等细节都在这里，方便以后调整而不影响旧作品。
 */
export interface Backdrop {
  id: string;
  label: string;
  emoji: string;
  /** 天空颜色 */
  sky: string;
  /** 地面颜色；null 表示没有地面（只有网格和影子） */
  ground: string | null;
  /** 网格的细线 / 粗线颜色 */
  cell: string;
  section: string;
  /** 是否显示星星 */
  stars?: boolean;
  /** 有自己的地图底图时，试玩可以隐藏参考网格 */
  hidePlayGrid?: boolean;
  /** 环境光（天空色、地面反光色、强度） */
  light: [string, string, number];
}

export const DEFAULT_BACKDROP = 'sky';

export const BACKDROPS: Backdrop[] = [
  { id: 'sky', label: '天空', emoji: '☁️', sky: '#e7f1ff', ground: null, cell: '#b9c9e6', section: '#7d97c8', light: ['#ffffff', '#b8c7e0', 1.1] },
  { id: 'grass', label: '草地', emoji: '🌱', sky: '#d6efff', ground: '#9bd77c', cell: '#86c56a', section: '#5fa646', light: ['#ffffff', '#9bd77c', 1.1] },
  { id: 'beach', label: '海边', emoji: '🏖️', sky: '#c4efff', ground: '#f3dca2', cell: '#e5c983', section: '#cfae62', light: ['#ffffff', '#f3dca2', 1.15] },
  { id: 'candy', label: '糖果', emoji: '🍭', sky: '#ffe6f3', ground: '#ffc4de', cell: '#f7a9cc', section: '#ec84b4', light: ['#ffffff', '#ffc4de', 1.1] },
  { id: 'snow', label: '雪地', emoji: '⛄', sky: '#e9f1fa', ground: '#ffffff', cell: '#dbe5f2', section: '#bccbe0', light: ['#ffffff', '#dfe8f5', 1.05] },
  { id: 'sunset', label: '黄昏', emoji: '🌇', sky: '#ffd2a8', ground: '#c98f6b', cell: '#b67b58', section: '#9c6545', light: ['#ffe2c4', '#c98f6b', 1.0] },
  { id: 'studio', label: '金属摄影棚', emoji: '💡', sky: '#202939', ground: '#202939', cell: '#263347', section: '#34455a', light: ['#f3f6ff', '#596381', .68] },
  { id: 'harbor-dusk', label: '静谧暮色', emoji: '🌆', sky: '#293850', ground: null, cell: '#60788e', section: '#8299ad', hidePlayGrid: true, light: ['#e4edff', '#637482', 1.0] },
  { id: 'night', label: '夜晚', emoji: '🌙', sky: '#1c2350', ground: '#2c3566', cell: '#3c4888', section: '#5463ad', stars: true, light: ['#c9d3ff', '#2c3566', 0.8] },
  { id: 'space', label: '太空', emoji: '🪐', sky: '#05060f', ground: null, cell: '#1d2240', section: '#323b70', stars: true, light: ['#dfe4ff', '#20243d', 0.85] },
];

export function getBackdrop(id: string | undefined | null): Backdrop {
  return BACKDROPS.find((b) => b.id === id) ?? BACKDROPS[0];
}

export const isBackdropId = (id: unknown): id is string => typeof id === 'string' && BACKDROPS.some((b) => b.id === id);
