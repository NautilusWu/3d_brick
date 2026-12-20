// @vitest-environment jsdom
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { NumberField } from '../src/ui/fields';

const container = document.createElement('div');
document.body.appendChild(container);
let root;
afterEach(() => root.unmount());

it.each([560, 65.62011886609167])('只聚焦再离开不写回尺寸 %s', (value) => {
  const onChange = vi.fn();
  root = createRoot(container);
  flushSync(() => root.render(createElement(NumberField, { value, onChange, max: 50 })));
  const input = container.querySelector('input');
  input.focus();
  input.blur();
  expect(onChange).not.toHaveBeenCalled();
});

it('方向键改变尺寸后，失焦不会用旧文本覆盖新数值', () => {
  const onChange = vi.fn();
  root = createRoot(container);
  flushSync(() => root.render(createElement(NumberField, { value: 560, onChange, max: 2000 })));
  const input = container.querySelector('input');
  input.focus();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
  input.blur();
  expect(onChange.mock.calls).toEqual([[560.1]]);
});
