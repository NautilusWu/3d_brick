import { describe, expect, it } from 'vitest';
import { objectListRange } from '../src/ui/ObjectList';

describe('物体列表的可见范围', () => {
  it('空场景和短列表不裁剪，滚动后切换小作品也能显示所有项目', () => {
    expect(objectListRange(0, 0)).toEqual({ start: 0, end: 0 });
    expect(objectListRange(6, 68000)).toEqual({ start: 0, end: 6 });
  });

  it('2000 行按需渲染，保留上下相邻行供键盘焦点移动', () => {
    const top = objectListRange(2000, -34);
    const middle = objectListRange(2000, 34000.5);
    const bottom = objectListRange(2000, 68000);
    expect(top.start).toBe(0);
    expect(middle.start).toBeLessThan(1000);
    expect(middle.end).toBeGreaterThan(1010);
    expect(bottom.end).toBe(2000);
    for (const range of [top, middle, bottom]) expect(range.end - range.start).toBeLessThanOrEqual(21);
  });
});
