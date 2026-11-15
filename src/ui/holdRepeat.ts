import { useEffect, useRef } from 'react';

/**
 * 长按连续调整：
 * - 按下立刻执行一次（单击 = 调整一次）
 * - 按住超过 HOLD_DELAY 后开始连续执行
 * - 按得越久越快（INTERVALS 逐级加速）
 * - 松开 / 手指离开 / 窗口失去焦点时立即停止
 * 计时逻辑与 DOM 无关，方便单元测试。
 */
export const HOLD_DELAY = 380;
/** [按住多久以后(毫秒), 每隔多少毫秒执行一次] */
export const INTERVALS: [number, number][] = [
  [0, 110],
  [1200, 60],
  [2500, 30],
];

export interface Timers {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const realTimers: Timers = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export function intervalFor(heldMs: number): number {
  let ms = INTERVALS[0][1];
  for (const [after, every] of INTERVALS) if (heldMs >= after) ms = every;
  return ms;
}

export class Repeater {
  private handle: unknown = null;
  private start = 0;
  private active = false;

  constructor(
    private step: () => void,
    private timers: Timers = realTimers,
  ) {}

  get running() {
    return this.active;
  }

  setStep(step: () => void) {
    this.step = step;
  }

  press() {
    this.release();
    this.active = true;
    this.start = this.timers.now();
    this.step();
    this.handle = this.timers.setTimeout(() => this.tick(), HOLD_DELAY);
  }

  private tick() {
    if (!this.active) return;
    this.step();
    const held = this.timers.now() - this.start - HOLD_DELAY;
    this.handle = this.timers.setTimeout(() => this.tick(), intervalFor(held));
  }

  release() {
    this.active = false;
    if (this.handle !== null) this.timers.clearTimeout(this.handle);
    this.handle = null;
  }
}

/**
 * 给“− / +”按钮用的 React 钩子。返回要绑定到按钮上的事件。
 * 同时支持鼠标和触屏（Pointer Events），键盘回车/空格也能单次调整。
 */
export function useHoldRepeat(step: () => void) {
  const ref = useRef<Repeater | null>(null);
  if (!ref.current) ref.current = new Repeater(step);
  ref.current.setStep(step);

  useEffect(() => {
    const r = ref.current!;
    const stop = () => r.release();
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stop);
    return () => {
      r.release();
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', stop);
    };
  }, []);

  const stop = () => ref.current!.release();
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault(); // 不抢输入框焦点、触屏不触发长按菜单
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* 某些环境不支持，忽略 */
      }
      ref.current!.press();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onLostPointerCapture: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    // 键盘（Tab 到按钮后按回车/空格）：click 事件的 detail 为 0
    onClick: (e: React.MouseEvent) => {
      if (e.detail === 0) step();
    },
  };
}
