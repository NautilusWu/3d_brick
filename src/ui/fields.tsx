import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useHoldRepeat } from './holdRepeat';
import { PALETTE } from '../scene/factory';

const round = (v: number, digits = 3) => {
  const f = Math.pow(10, digits);
  return Math.round(v * f) / f;
};

interface NumberFieldProps {
  label?: ReactNode;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  title?: string;
  className?: string;
  /** 输入框的无障碍名称 */
  ariaLabel?: string;
}

/** 数字输入：可以直接输入精确数值，也可以点 − / +（按住不放会连续变化并逐渐加速） */
export function NumberField({ label, value, onChange, step = 0.1, min = -1000, max = 1000, title, className, ariaLabel }: NumberFieldProps) {
  const [text, setText] = useState(String(round(value)));
  const [focused, setFocused] = useState(false);
  // 长按时连续调整：用“最新值”而不是渲染时的旧值，避免数值跳变
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => {
    if (!focused) setText(String(round(value)));
  }, [value, focused]);
  const commit = (v: number) => {
    if (!Number.isFinite(v)) return;
    const next = round(Math.max(min, Math.min(max, v)));
    latest.current = next;
    onChange(next);
  };
  const dec = useHoldRepeat(() => commit(latest.current - step));
  const inc = useHoldRepeat(() => commit(latest.current + step));
  return (
    <label className={'num-field ' + (className ?? '')} title={title}>
      {label !== undefined && <span className="num-label">{label}</span>}
      <button type="button" className="num-btn" {...dec} tabIndex={-1} aria-label="减少">
        −
      </button>
      <input
        type="text"
        inputMode="decimal"
        value={text}
        aria-label={ariaLabel}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          const v = Number(text);
          if (text.trim() !== '' && Number.isFinite(v)) commit(v);
          else setText(String(round(value)));
        }}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(v)) commit(v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setText(String(round(value)));
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            commit(latest.current + step);
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            commit(latest.current - step);
          }
        }}
      />
      <button type="button" className="num-btn" {...inc} tabIndex={-1} aria-label="增加">
        +
      </button>
    </label>
  );
}

export const AXES = ['X', 'Y', 'Z'] as const;

/**
 * 三个坐标轴的数值编辑区：X 红、Y 绿、Z 蓝，每一行一个轴，
 * 可以直接输入、点 − / +，或按住连续调整。
 */
export function AxisVecField({
  value,
  onChange,
  step,
  min,
  max,
  unit,
  label,
}: {
  value: [number, number, number];
  onChange: (axis: 0 | 1 | 2, v: number) => void;
  step: number;
  min?: number;
  max?: number;
  unit?: string;
  label: string;
}) {
  return (
    <div className="axis-vec" role="group" aria-label={label}>
      {AXES.map((a, i) => (
        <div key={a} className={'axis-row axis-row-' + a.toLowerCase()}>
          <span className={'axis-badge axis-' + a.toLowerCase()} title={`${a} 轴`}>
            {a}
          </span>
          <NumberField
            value={value[i]}
            step={step}
            min={min}
            max={max}
            ariaLabel={`${label} ${a}`}
            onChange={(v) => onChange(i as 0 | 1 | 2, v)}
          />
          {unit && <span className="axis-unit">{unit}</span>}
        </div>
      ))}
    </div>
  );
}

/** 一排小按钮：选择步长等 */
export function ChipGroup<T extends string | number>({
  options,
  value,
  onChange,
  label,
  format,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  label?: ReactNode;
  format?: (v: T) => ReactNode;
}) {
  return (
    <div className="chip-group">
      {label !== undefined && <span className="chip-label">{label}</span>}
      {options.map((o) => (
        <button key={String(o)} type="button" className={'chip' + (o === value ? ' active' : '')} onClick={() => onChange(o)}>
          {format ? format(o) : String(o)}
        </button>
      ))}
    </div>
  );
}

interface SliderProps {
  label: ReactNode;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
}

export function SliderField({ label, value, onChange, min, max, step = 0.01 }: SliderProps) {
  return (
    <div className="slider-field">
      <div className="slider-head">
        <span>{label}</span>
        <NumberField value={value} onChange={onChange} step={step * 10} min={-1000} max={1000} />
      </div>
      <input
        type="range"
        min={Math.min(min, value)}
        max={Math.max(max, value)}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export function ColorField({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="color-field">
      <div className="swatches">
        {PALETTE.map((c) => (
          <button
            key={c}
            type="button"
            className={'swatch' + (c.toLowerCase() === value.toLowerCase() ? ' active' : '')}
            style={{ background: c }}
            onClick={() => onChange(c)}
            aria-label={c}
          />
        ))}
        <label className="swatch custom" title="自己调颜色">
          <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
          🎨
        </label>
      </div>
    </div>
  );
}

export function Section({ title, children, extra }: { title: ReactNode; children: ReactNode; extra?: ReactNode }) {
  return (
    <section className="panel-section">
      <div className="section-title">
        <span>{title}</span>
        {extra}
      </div>
      {children}
    </section>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track">
        <span className="toggle-thumb" />
      </span>
      <span>{label}</span>
    </label>
  );
}
