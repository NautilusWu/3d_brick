import { tr } from '../i18n/language';
/**
 * 受限制的数学表达式解析器。
 * 只允许：数字、变量、+ - * / ^、括号、白名单函数和常量。
 * 绝不使用 eval / Function。
 *
 * 支持儿童友好的写法：× ÷ · 、隐式乘法（2t、2cos(t)、R(1+t)）。
 */

export type MathNode =
  | { type: 'num'; value: number }
  | { type: 'var'; name: string }
  | { type: 'unary'; op: '-' | '+'; arg: MathNode }
  | { type: 'bin'; op: '+' | '-' | '*' | '/' | '^'; left: MathNode; right: MathNode }
  | { type: 'call'; name: string; args: MathNode[] };

export class MathError extends Error {
  constructor(
    message: string,
    public pos = -1,
  ) {
    super(message);
    this.name = 'MathError';
  }
}

type Fn = (...args: number[]) => number;

/** 允许使用的函数（名称 → [实现, 最少参数, 最多参数]） */
export const MATH_FUNCTIONS: Record<string, [Fn, number, number]> = {
  sin: [Math.sin, 1, 1],
  cos: [Math.cos, 1, 1],
  tan: [Math.tan, 1, 1],
  asin: [Math.asin, 1, 1],
  acos: [Math.acos, 1, 1],
  atan: [Math.atan, 1, 1],
  atan2: [Math.atan2, 2, 2],
  sinh: [Math.sinh, 1, 1],
  cosh: [Math.cosh, 1, 1],
  tanh: [Math.tanh, 1, 1],
  sqrt: [Math.sqrt, 1, 1],
  cbrt: [Math.cbrt, 1, 1],
  abs: [Math.abs, 1, 1],
  exp: [Math.exp, 1, 1],
  ln: [Math.log, 1, 1],
  log: [Math.log10, 1, 1],
  floor: [Math.floor, 1, 1],
  ceil: [Math.ceil, 1, 1],
  round: [Math.round, 1, 1],
  sign: [Math.sign, 1, 1],
  min: [Math.min, 1, 8],
  max: [Math.max, 1, 8],
  pow: [Math.pow, 2, 2],
  mod: [(a, b) => ((a % b) + b) % b, 2, 2],
};

export const MATH_CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  PI: Math.PI,
  π: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
};

const MAX_LENGTH = 300;
const MAX_DEPTH = 60;

type Token =
  | { t: 'num'; v: number; pos: number }
  | { t: 'id'; v: string; pos: number }
  | { t: 'op'; v: string; pos: number }
  | { t: 'eof'; pos: number };

function tokenize(src: string): Token[] {
  if (src.length > MAX_LENGTH) throw new MathError(tr('公式太长啦（最多 {0} 个字符）', MAX_LENGTH));
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      const start = i;
      while (i < src.length && /[0-9.]/.test(src[i])) i++;
      // 科学计数法 1e3
      if (i < src.length && /[eE]/.test(src[i]) && /[0-9+-]/.test(src[i + 1] ?? '')) {
        const save = i;
        i++;
        if (src[i] === '+' || src[i] === '-') i++;
        if (!/[0-9]/.test(src[i] ?? '')) i = save;
        else while (i < src.length && /[0-9]/.test(src[i])) i++;
      }
      const text = src.slice(start, i);
      const v = Number(text);
      if (!Number.isFinite(v)) throw new MathError(tr('看不懂的数字 “{0}”', text), start);
      tokens.push({ t: 'num', v, pos: start });
      continue;
    }
    if (/[A-Za-z_π]/.test(c)) {
      const start = i;
      while (i < src.length && /[A-Za-z_0-9π]/.test(src[i])) i++;
      tokens.push({ t: 'id', v: src.slice(start, i), pos: start });
      continue;
    }
    const opMap: Record<string, string> = {
      '+': '+',
      '-': '-',
      '−': '-',
      '*': '*',
      '×': '*',
      '·': '*',
      '/': '/',
      '÷': '/',
      '^': '^',
      '(': '(',
      ')': ')',
      '（': '(',
      '）': ')',
      ',': ',',
      '，': ',',
    };
    if (opMap[c]) {
      tokens.push({ t: 'op', v: opMap[c], pos: i });
      i++;
      continue;
    }
    throw new MathError(tr('不认识的符号 “{0}”', c), i);
  }
  tokens.push({ t: 'eof', pos: src.length });
  return tokens;
}

class Parser {
  private i = 0;
  private depth = 0;
  constructor(private tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.i];
  }
  private next(): Token {
    return this.tokens[this.i++];
  }
  private isOp(v: string): boolean {
    const t = this.peek();
    return t.t === 'op' && t.v === v;
  }
  private expectOp(v: string) {
    const t = this.next();
    if (t.t !== 'op' || t.v !== v) {
      throw new MathError(v === ')' ? tr('括号没有配对，少了 “)”') : tr('这里应该是 “{0}”', v), t.pos);
    }
  }
  private enter() {
    if (++this.depth > MAX_DEPTH) throw new MathError(tr('公式嵌套太深啦'));
  }
  private leave() {
    this.depth--;
  }

  parse(): MathNode {
    if (this.peek().t === 'eof') throw new MathError(tr('公式是空的'));
    const node = this.expr();
    const t = this.peek();
    if (t.t !== 'eof') {
      throw new MathError(t.t === 'op' && t.v === ')' ? tr('多了一个 “)”') : tr('公式这里有点奇怪'), t.pos);
    }
    return node;
  }

  // expr := term (('+'|'-') term)*
  private expr(): MathNode {
    this.enter();
    let left = this.term();
    while (this.isOp('+') || this.isOp('-')) {
      const op = (this.next() as { v: string }).v as '+' | '-';
      left = { type: 'bin', op, left, right: this.term() };
    }
    this.leave();
    return left;
  }

  // term := unary (('*'|'/') unary | implicit-unary)*
  private term(): MathNode {
    let left = this.unary();
    for (;;) {
      if (this.isOp('*') || this.isOp('/')) {
        const op = (this.next() as { v: string }).v as '*' | '/';
        left = { type: 'bin', op, left, right: this.unary() };
        continue;
      }
      // 隐式乘法：2t、2(…)、t cos(t)
      const t = this.peek();
      if (t.t === 'num' || t.t === 'id' || (t.t === 'op' && t.v === '(')) {
        left = { type: 'bin', op: '*', left, right: this.power() };
        continue;
      }
      return left;
    }
  }

  // unary := ('-'|'+') unary | power
  private unary(): MathNode {
    if (this.isOp('-') || this.isOp('+')) {
      const op = (this.next() as { v: string }).v as '-' | '+';
      this.enter();
      const arg = this.unary();
      this.leave();
      return { type: 'unary', op, arg };
    }
    return this.power();
  }

  // power := primary ('^' unary)?   （右结合）
  private power(): MathNode {
    const base = this.primary();
    if (this.isOp('^')) {
      this.next();
      this.enter();
      const exp = this.unary();
      this.leave();
      return { type: 'bin', op: '^', left: base, right: exp };
    }
    return base;
  }

  private primary(): MathNode {
    const t = this.next();
    if (t.t === 'num') return { type: 'num', value: t.v };
    if (t.t === 'id') {
      const name = t.v;
      if (MATH_FUNCTIONS[name]) {
        // sin^2(t) 这种写法不支持，提示用 sin(t)^2
        if (!this.isOp('(')) {
          // 允许 sin t（无括号，紧跟一个因子）
          if (this.peek().t === 'num' || this.peek().t === 'id') {
            return { type: 'call', name, args: [this.power()] };
          }
          throw new MathError(tr('函数 {0} 后面要加括号，例如 {1}(t)', name, name), t.pos);
        }
        this.next();
        const args: MathNode[] = [];
        if (!this.isOp(')')) {
          args.push(this.expr());
          while (this.isOp(',')) {
            this.next();
            args.push(this.expr());
          }
        }
        this.expectOp(')');
        const [, minA, maxA] = MATH_FUNCTIONS[name];
        if (args.length < minA || args.length > maxA) {
          throw new MathError(tr('函数 {0} 的参数个数不对', name), t.pos);
        }
        return { type: 'call', name, args };
      }
      if (name in MATH_CONSTANTS) return { type: 'num', value: MATH_CONSTANTS[name] };
      if (name.length > 20) throw new MathError(tr('变量名太长了'), t.pos);
      return { type: 'var', name };
    }
    if (t.t === 'op' && t.v === '(') {
      const node = this.expr();
      this.expectOp(')');
      return node;
    }
    if (t.t === 'eof') throw new MathError(tr('公式还没写完'), t.pos);
    throw new MathError(tr('这里不应该出现 “{0}”', (t as { v: string }).v), t.pos);
  }
}

export function parseMath(src: string): MathNode {
  return new Parser(tokenize(src)).parse();
}

/** 收集表达式中用到的变量名 */
export function collectVariables(node: MathNode, out = new Set<string>()): Set<string> {
  switch (node.type) {
    case 'var':
      out.add(node.name);
      break;
    case 'unary':
      collectVariables(node.arg, out);
      break;
    case 'bin':
      collectVariables(node.left, out);
      collectVariables(node.right, out);
      break;
    case 'call':
      node.args.forEach((a) => collectVariables(a, out));
      break;
  }
  return out;
}

export type Scope = Record<string, number>;
export type CompiledExpr = (scope: Scope) => number;

/** 把语法树编译成闭包（只调用白名单函数），比每次遍历更快 */
export function compileNode(node: MathNode): CompiledExpr {
  switch (node.type) {
    case 'num': {
      const v = node.value;
      return () => v;
    }
    case 'var': {
      const name = node.name;
      return (s) => {
        // 只读取自身属性，避免读到 constructor / __proto__ 等原型属性
        const v = Object.prototype.hasOwnProperty.call(s, name) ? s[name] : undefined;
        if (typeof v !== 'number') throw new MathError(tr('不认识变量 “{0}”', name));
        return v;
      };
    }
    case 'unary': {
      const a = compileNode(node.arg);
      return node.op === '-' ? (s) => -a(s) : a;
    }
    case 'bin': {
      const l = compileNode(node.left);
      const r = compileNode(node.right);
      switch (node.op) {
        case '+':
          return (s) => l(s) + r(s);
        case '-':
          return (s) => l(s) - r(s);
        case '*':
          return (s) => l(s) * r(s);
        case '/':
          return (s) => l(s) / r(s);
        case '^':
          return (s) => Math.pow(l(s), r(s));
      }
      break;
    }
    case 'call': {
      const [fn] = MATH_FUNCTIONS[node.name];
      const args = node.args.map(compileNode);
      if (args.length === 1) {
        const a0 = args[0];
        return (s) => fn(a0(s));
      }
      return (s) => fn(...args.map((a) => a(s)));
    }
  }
  throw new MathError(tr('内部错误'));
}

export function compileMath(src: string): CompiledExpr {
  return compileNode(parseMath(src));
}

/** 计算一个只含常量的表达式，例如 "6*pi"。失败时返回 fallback。 */
export function evalConstant(src: string, fallback = 0): number {
  try {
    const v = compileMath(src)({});
    return Number.isFinite(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

/** 检查表达式，返回错误文字或 null */
export function checkMath(src: string, allowed: string[]): string | null {
  try {
    const node = parseMath(src);
    const vars = collectVariables(node);
    for (const v of vars) {
      if (!allowed.includes(v)) return tr('不认识变量 “{0}”', v);
    }
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
