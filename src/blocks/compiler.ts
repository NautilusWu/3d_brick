import { tr } from '../i18n/language';
import type { Expr, Handler, Program, Stmt } from '../runtime/program';
import { ANY_CHARACTER, LIMITS } from '../runtime/program';

/**
 * 把 Blockly 序列化后的 JSON（Blockly.serialization.workspaces.save）
 * 转换成内部结构化指令。只认识白名单里的积木类型。
 * 这个模块不依赖 DOM，可以直接做单元测试。
 */

interface BlockJson {
  type: string;
  id?: string;
  fields?: Record<string, unknown>;
  inputs?: Record<string, { block?: BlockJson; shadow?: BlockJson }>;
  next?: { block?: BlockJson };
  extraState?: Record<string, unknown>;
  enabled?: boolean;
}

interface WorkspaceJson {
  blocks?: { blocks?: BlockJson[] };
  variables?: { name: string; id: string }[];
}

class CompileContext {
  count = 0;
  usesTouch = false;
  warnings: string[] = [];
  varNames = new Map<string, string>();
  usedVars = new Set<string>();

  tick() {
    if (++this.count > LIMITS.maxBlocks) {
      throw new Error(tr('积木太多啦（最多 {0} 块）', LIMITS.maxBlocks));
    }
  }

  varName(field: unknown): string {
    let name = '变量';
    if (field && typeof field === 'object' && 'id' in field) {
      const id = String((field as { id: unknown }).id);
      name = this.varNames.get(id) ?? (field as { name?: string }).name ?? id;
    } else if (typeof field === 'string') {
      name = this.varNames.get(field) ?? field;
    }
    this.usedVars.add(name);
    return name;
  }
}

function inputBlock(b: BlockJson, name: string): BlockJson | undefined {
  const inp = b.inputs?.[name];
  return inp?.block ?? inp?.shadow;
}

/** 文字字段：限制长度，去掉首尾空格 */
function text(v: unknown, fallback: string): string {
  const t = typeof v === 'string' ? v.trim().slice(0, LIMITS.maxText) : '';
  return t || fallback;
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function compileExpr(b: BlockJson | undefined, ctx: CompileContext, fallback: number | boolean = 0): Expr {
  if (!b) return typeof fallback === 'boolean' ? { k: 'bool', v: fallback } : { k: 'num', v: fallback };
  ctx.tick();
  switch (b.type) {
    case 'math_number':
      return { k: 'num', v: num(b.fields?.NUM) };
    case 'logic_boolean':
      return { k: 'bool', v: b.fields?.BOOL === 'TRUE' };
    case 'variables_get':
      return { k: 'var', name: ctx.varName(b.fields?.VAR) };
    case 'math_arithmetic': {
      const opMap = { ADD: '+', MINUS: '-', MULTIPLY: '*', DIVIDE: '/', POWER: '^' } as const;
      const op = opMap[String(b.fields?.OP) as keyof typeof opMap] ?? '+';
      return { k: 'arith', op, a: compileExpr(inputBlock(b, 'A'), ctx), b: compileExpr(inputBlock(b, 'B'), ctx) };
    }
    case 'logic_compare': {
      const opMap = { EQ: '=', NEQ: '!=', LT: '<', LTE: '<=', GT: '>', GTE: '>=' } as const;
      const op = opMap[String(b.fields?.OP) as keyof typeof opMap] ?? '=';
      return { k: 'cmp', op, a: compileExpr(inputBlock(b, 'A'), ctx), b: compileExpr(inputBlock(b, 'B'), ctx) };
    }
    case 'logic_operation':
      return {
        k: 'logic',
        op: b.fields?.OP === 'OR' ? 'or' : 'and',
        a: compileExpr(inputBlock(b, 'A'), ctx, false),
        b: compileExpr(inputBlock(b, 'B'), ctx, false),
      };
    case 'logic_negate':
      return { k: 'not', a: compileExpr(inputBlock(b, 'BOOL'), ctx, false) };
    case 'sensing_key':
      return { k: 'keyDown', key: String(b.fields?.KEY ?? 'space') };
    case 'sensing_touching': {
      ctx.usesTouch = true;
      const t = b.fields?.TARGET;
      return typeof t === 'string' && t && t !== ANY_CHARACTER ? { k: 'touching', target: t.slice(0, 80) } : { k: 'touching' };
    }
    case 'sensing_timer':
      return { k: 'timer' };
    case 'sensing_distance':
      return { k: 'distance', target: String(b.fields?.TARGET ?? '').slice(0, 80) };
    case 'math_random_int':
      return { k: 'random', a: compileExpr(inputBlock(b, 'FROM'), ctx, 1), b: compileExpr(inputBlock(b, 'TO'), ctx, 10) };
    default:
      ctx.warnings.push(tr('不认识的积木 “{0}”，已忽略', b.type));
      return { k: 'num', v: 0 };
  }
}

function compileStmt(b: BlockJson, ctx: CompileContext): Stmt | null {
  ctx.tick();
  const E = (name: string, fallback: number | boolean = 0) => compileExpr(inputBlock(b, name), ctx, fallback);
  const body = (name: string) => compileChain(inputBlock(b, name), ctx);
  switch (b.type) {
    case 'motion_forward':
      return { k: 'forward', dist: E('STEPS', 1) };
    case 'motion_drive_lap':
      return { k: 'driveLap', route: String(b.fields?.ROUTE ?? '').slice(0, 80), start: E('START'), speed: E('SPEED', 10), offset: E('OFFSET'), terrain: b.fields?.TERRAIN === true || b.fields?.TERRAIN === 'TRUE' };
    case 'motion_arc':
      return { k: 'arc', radius: E('RADIUS', 3), angle: E('ANGLE', 360), speed: E('SPEED', 3) };
    case 'motion_tumble':
      return { k: 'tumble', dist: E('STEPS', 1), height: E('HEIGHT'), drop: E('DROP'), deg: E('DEG', 360) };
    case 'motion_up':
      return { k: 'up', dist: E('DIST', 1) };
    case 'motion_turn':
      return { k: 'turn', deg: E('DEG', 90) };
    case 'motion_jump':
      return { k: 'jump', height: E('HEIGHT', 2) };
    case 'motion_home':
      return { k: 'home' };
    case 'control_wait':
      return { k: 'wait', secs: E('SECS', 1) };
    case 'looks_color':
      return { k: 'color', color: String(b.fields?.COLOR ?? '#ff6b6b') };
    case 'looks_expression':
      return { k: 'expression', name: String(b.fields?.EXPR ?? 'original') };
    case 'looks_show':
      return { k: 'visible', visible: true };
    case 'looks_hide':
      return { k: 'visible', visible: false };
    case 'looks_size':
      return { k: 'size', percent: E('SIZE', 100) };
    case 'controls_repeat_ext':
    case 'control_repeat':
      return { k: 'repeat', times: E('TIMES', 10), body: body('DO') };
    case 'control_forever':
      return { k: 'forever', body: body('DO') };
    case 'event_broadcast':
      return { k: 'broadcast', name: text(b.fields?.MSG, '开始') };
    case 'looks_say':
      return { k: 'say', text: text(b.fields?.TEXT, ''), secs: null };
    case 'looks_say_for':
      return { k: 'say', text: text(b.fields?.TEXT, ''), secs: E('SECS', 2) };
    case 'sound_play':
      return { k: 'sound', name: String(b.fields?.SOUND ?? 'pop') };
    case 'control_stop':
      return { k: 'stopAll' };
    case 'sensing_reset_timer':
      return { k: 'resetTimer' };
    case 'looks_backdrop':
      return { k: 'backdrop', name: text(b.fields?.BACKDROP, 'sky') };
    case 'control_if':
      return { k: 'if', branches: [{ cond: E('COND', false), body: body('DO') }], otherwise: null };
    case 'control_if_else':
      return { k: 'if', branches: [{ cond: E('COND', false), body: body('DO') }], otherwise: body('ELSE') };
    case 'controls_if': {
      const branches: { cond: Expr; body: Stmt[] }[] = [];
      // 空输入在序列化时会被省略，所以用 extraState 里的 elseIfCount 判断分支数
      const elseIfCount = Math.min(20, Math.max(0, Math.floor(num(b.extraState?.elseIfCount, 0))));
      for (let i = 0; i <= elseIfCount; i++) {
        branches.push({ cond: E(`IF${i}`, false), body: body(`DO${i}`) });
      }
      const hasElse = !!b.extraState?.hasElse || !!b.inputs?.ELSE;
      return { k: 'if', branches, otherwise: hasElse ? body('ELSE') : null };
    }
    case 'variables_set':
      return { k: 'set', name: ctx.varName(b.fields?.VAR), value: E('VALUE', 0) };
    case 'math_change':
      return { k: 'change', name: ctx.varName(b.fields?.VAR), delta: E('DELTA', 1) };
    default:
      ctx.warnings.push(tr('不认识的积木 “{0}”，已忽略', b.type));
      return null;
  }
}

function compileChain(first: BlockJson | undefined, ctx: CompileContext): Stmt[] {
  const out: Stmt[] = [];
  let cur = first;
  while (cur) {
    if (cur.enabled !== false) {
      const s = compileStmt(cur, ctx);
      if (s) out.push(s);
    }
    cur = cur.next?.block;
  }
  return out;
}

export const EVENT_BLOCKS: Record<string, Handler['event']> = {
  event_run: 'run',
  event_click: 'click',
  event_key: 'key',
  event_message: 'message',
  event_touch: 'touch',
};

export function compileWorkspace(json: unknown): Program {
  const ctx = new CompileContext();
  const ws = (json ?? {}) as WorkspaceJson;
  for (const v of ws.variables ?? []) ctx.varNames.set(v.id, v.name);
  const handlers: Handler[] = [];
  for (const top of ws.blocks?.blocks ?? []) {
    const event = EVENT_BLOCKS[top.type];
    if (!event) continue; // 没有接在“当…”下面的积木不运行
    if (top.enabled === false) continue;
    if (event === 'touch') ctx.usesTouch = true;
    const handler: Handler = { event, body: compileChain(top.next?.block, ctx) };
    if (event === 'key') handler.arg = String(top.fields?.KEY ?? 'space');
    if (event === 'message') handler.arg = text(top.fields?.MSG, '开始');
    handlers.push(handler);
  }
  return { handlers, usesTouch: ctx.usesTouch, variables: [...ctx.usedVars], warnings: [...new Set(ctx.warnings)] };
}
