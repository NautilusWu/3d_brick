import { describe, expect, it } from 'vitest';
import { checkMath, collectVariables, compileMath, evalConstant, parseMath } from '../src/geometry/mathParser';

describe('受限数学表达式解析器', () => {
  it('计算基本运算与优先级', () => {
    expect(compileMath('1 + 2 * 3')({})).toBe(7);
    expect(compileMath('(1 + 2) * 3')({})).toBe(9);
    expect(compileMath('2 ^ 3 ^ 2')({})).toBe(512); // 右结合
    expect(compileMath('-2 ^ 2')({})).toBe(-4);
    expect(compileMath('10 / 4')({})).toBe(2.5);
  });

  it('支持函数、常量和变量', () => {
    expect(compileMath('R * cos(t)')({ R: 2, t: 0 })).toBeCloseTo(2);
    expect(compileMath('sin(pi / 2)')({})).toBeCloseTo(1);
    expect(compileMath('max(1, 5, 3)')({})).toBe(5);
    expect(evalConstant('6*pi')).toBeCloseTo(6 * Math.PI);
  });

  it('支持儿童写法：× ÷ 与隐式乘法', () => {
    expect(compileMath('R × cos(t)')({ R: 3, t: 0 })).toBeCloseTo(3);
    expect(compileMath('6 ÷ 2')({})).toBe(3);
    expect(compileMath('2t')({ t: 4 })).toBe(8);
    expect(compileMath('2cos(0)')({})).toBe(2);
    expect(compileMath('h t')({ h: 2, t: 3 })).toBe(6);
    expect(compileMath('2(1+1)')({})).toBe(4);
  });

  it('收集变量', () => {
    expect([...collectVariables(parseMath('R*cos(t) + h*t'))].sort()).toEqual(['R', 'h', 't']);
  });

  it('拒绝危险或非法输入（不使用 eval）', () => {
    // alert(1) 只会被当成“未知变量 alert × 1”，不可能被执行
    expect(checkMath('alert(1)', ['t'])).toMatch(/alert/);
    expect(() => compileMath('alert(1)')({})).toThrow(/alert/);
    expect(() => compileMath('constructor')({})).toThrow(/constructor/);
    expect(() => compileMath('__proto__ + 1')({})).toThrow();
    expect(() => parseMath('constructor.constructor("x")()')).toThrow();
    expect(() => parseMath('a; b')).toThrow();
    expect(() => parseMath('x = 1')).toThrow();
    expect(() => parseMath('`x`')).toThrow();
    expect(() => parseMath('(1 + 2')).toThrow(/括号/);
    expect(() => parseMath('')).toThrow();
    expect(() => parseMath('1'.repeat(400))).toThrow(/太长/);
    expect(() => parseMath('('.repeat(100) + '1' + ')'.repeat(100))).toThrow();
    expect(checkMath('sin(t) + q', ['t'])).toMatch(/q/);
    expect(checkMath('sin(t)', ['t'])).toBeNull();
  });

  it('未定义变量在求值时报错', () => {
    expect(() => compileMath('zz + 1')({})).toThrow(/zz/);
  });
});
