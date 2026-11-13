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
  | { k: 'random'; a: Expr; b: Expr };

export type Stmt =
  | { k: 'forward'; dist: Expr }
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
  | { k: 'change'; name: string; delta: Expr };

export type EventKind = 'run' | 'click';

export interface Handler {
  event: EventKind;
  body: Stmt[];
}

export interface Program {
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
};

export const EXPRESSION_ORIGINAL = 'original';
