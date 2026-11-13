import { useEffect, useState, type ReactNode } from 'react';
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
}

/** 数字输入：可以直接输入，也可以点 − / + */
export function NumberField({ label, value, onChange, step = 0.1, min = -1000, max = 1000, title, className }: NumberFieldProps) {
  const [text, setText] = useState(String(round(value)));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(String(round(value)));
  }, [value, focused]);
  const commit = (v: number) => {
    if (!Number.isFinite(v)) return;
    onChange(round(Math.max(min, Math.min(max, v))));
  };
  return (
    <label className={'num-field ' + (className ?? '')} title={title}>
      {label !== undefined && <span className="num-label">{label}</span>}
      <button type="button" className="num-btn" onClick={() => commit(value - step)} tabIndex={-1}>
        −
      </button>
      <input
        type="text"
        inputMode="decimal"
        value={text}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          const v = Number(text);
          if (Number.isFinite(v)) commit(v);
          else setText(String(round(value)));
        }}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(v)) commit(v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            commit(value + step);
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            commit(value - step);
          }
        }}
      />
      <button type="button" className="num-btn" onClick={() => commit(value + step)} tabIndex={-1}>
        +
      </button>
    </label>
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
