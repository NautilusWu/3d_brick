/**
 * 积木程序的内部结构化指令。
 * Blockly 工作区 → (compiler) → Program → (executor) → 操作 3D 场景。
 * 不生成、也不执行任何 JavaScript 代码。
 */

export type Expr =
  | { k: 'num'; v: number }
  | { k: 'bool'; v: boolean }
  | { k: 'var'; name: string }
  | { k: 'arith'; op: '+' | '-' | '*' | '/' | '^'; a: Expr; b: Expr }
  | { k: 'cmp'; op: '=' | '!=' | '<' | '<=' | '>' | '>='; a: Expr; b: Expr }
  | { k: 'logic'; op: 'and' | 'or'; a: Expr; b: Expr }
  | { k: 'not'; a: Expr }
  | { k: 'random'; a: Expr; b: Expr }
  /** 某个键是否正按着 */
  | { k: 'keyDown'; key: string }
  /** 角色是否碰到其他角色（target：指定的角色 id；没有就是任何角色） */
  | { k: 'touching'; target?: string }
  /** 计时器（秒） */
  | { k: 'timer' }
  /** 到另一个角色的距离 */
  | { k: 'distance'; target: string };

export type Stmt =
  | { k: 'forward'; dist: Expr }
  | { k: 'driveLap'; route: string; start: Expr; speed: Expr; offset: Expr; terrain?: boolean }
  | { k: 'arc'; radius: Expr; angle: Expr; speed: Expr }
  | { k: 'tumble'; dist: Expr; height: Expr; drop: Expr; deg: Expr }
  | { k: 'up'; dist: Expr }
  | { k: 'turn'; deg: Expr }
  | { k: 'jump'; height: Expr }
  | { k: 'home' }
  | { k: 'wait'; secs: Expr }
  | { k: 'color'; color: string }
  | { k: 'expression'; name: string }
  | { k: 'visible'; visible: boolean }
  | { k: 'size'; percent: Expr }
  | { k: 'repeat'; times: Expr; body: Stmt[] }
  | { k: 'forever'; body: Stmt[] }
  | { k: 'if'; branches: { cond: Expr; body: Stmt[] }[]; otherwise: Stmt[] | null }
  | { k: 'set'; name: string; value: Expr }
  | { k: 'change'; name: string; delta: Expr }
  | { k: 'broadcast'; name: string }
  | { k: 'say'; text: string; secs: Expr | null }
  | { k: 'sound'; name: string }
  | { k: 'stopAll' }
  | { k: 'resetTimer' }
  /** 换舞台背景 */
  | { k: 'backdrop'; name: string };

export type EventKind = 'run' | 'click' | 'key' | 'message' | 'touch';

export interface Handler {
  event: EventKind;
  /** 按键名（key 事件）或消息名（message 事件） */
  arg?: string;
  body: Stmt[];
}

export interface Program {
  /** 含碰撞事件或任意层级的碰撞条件时才需要逐帧检测。 */
  usesTouch?: boolean;
  handlers: Handler[];
  variables: string[];
  warnings: string[];
}

export const LIMITS = {
  /** 一次运行中“瞬间指令”的最大步数 */
  maxSteps: 50000,
  /** 单个“重复 N 次”的最大次数 */
  maxRepeat: 100,
  /** 一个工作区最多的积木数 */
  maxBlocks: 500,
  /** 最长等待秒数 */
  maxWait: 30,
  /** 移动距离上限 */
  maxDistance: 50,
  /** 同时运行的程序数 */
  maxThreads: 64,
  /** 说话气泡 / 消息名的最大长度 */
  maxText: 60,
};

export const EXPRESSION_ORIGINAL = 'original';

/** 积木下拉框里“任何角色”的值 */
export const ANY_CHARACTER = '_any';

/** 键盘按键：积木里的值 → 显示名 */
export const KEY_OPTIONS: [string, string][] = [
  ['空格', 'space'],
  ['↑ 上', 'up'],
  ['↓ 下', 'down'],
  ['← 左', 'left'],
  ['→ 右', 'right'],
  ['W', 'w'],
  ['A', 'a'],
  ['S', 's'],
  ['D', 'd'],
  ['任意键', 'any'],
];

/** 把浏览器的 KeyboardEvent.key 统一成积木里的按键名 */
export function normalizeKey(key: string): string {
  const map: Record<string, string> = { ' ': 'space', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  return map[key] ?? key.toLowerCase();
}
