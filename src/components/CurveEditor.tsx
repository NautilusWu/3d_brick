import { tr } from '../i18n/language';
import { useLanguage } from '../i18n/useLanguage';
import type { CurveParams, SceneObject } from '../types/scene';
import { updateObject, updateParams } from '../scene/store';
import { CURVE_PRESETS, detectCurveVariables, MAX_CURVE_SAMPLES, sampleCurve } from '../geometry/curves';
import { checkMath, evalConstant } from '../geometry/mathParser';
import { curveFromPreset } from '../scene/factory';
import { Section, SliderField, Toggle } from '../ui/fields';
import { useMemo } from 'react';

const VAR_RANGES: Record<string, [number, number, number]> = {
  R: [0.1, 4, 0.01],
  h: [0, 0.5, 0.005],
  A: [0, 3, 0.01],
  k: [0, 10, 0.5],
  s: [0.01, 0.5, 0.005],
};

function FormulaInput({
  label,
  value,
  allowed,
  onChange,
}: {
  label: string;
  value: string;
  allowed: string[];
  onChange: (v: string) => void;
}) {
  const err = checkMath(value, allowed);
  return (
    <div className="formula">
      <label className="formula-row">
        <span className="formula-label">{label} =</span>
        <input
          className={'formula-input' + (err ? ' error' : '')}
          value={value}
          spellCheck={false}
          maxLength={300}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      {err && <div className="formula-error">⚠️ {err}</div>}
    </div>
  );
}

export function CurveEditor({ obj }: { obj: SceneObject }) {
  const p = obj.params as CurveParams;
  const vars = detectCurveVariables(p);
  const allowed = ['t', ...vars];
  const language = useLanguage();
  const result = useMemo(() => sampleCurve(p), [p, language]);
  const t0 = evalConstant(p.tMin, NaN);
  const t1 = evalConstant(p.tMax, NaN);

  const setFormula = (key: 'xExpr' | 'yExpr' | 'zExpr', value: string) => {
    const next = { ...p, [key]: value };
    const detected = detectCurveVariables(next);
    const variables: Record<string, number> = {};
    for (const v of detected) variables[v] = p.variables[v] ?? 1;
    updateParams(obj.id, { [key]: value, variables, preset: undefined } as Partial<CurveParams>, {
      coalesce: `curve-${key}-${obj.id}`,
    });
  };

  const applyPreset = (id: string) => {
    const preset = CURVE_PRESETS.find((x) => x.id === id);
    const params = curveFromPreset(id);
    // 保留当前是否为管子，除非预设指定
    if (preset?.params.tube === undefined) {
      params.tube = p.tube;
      params.tubeRadius = p.tubeRadius;
    }
    updateObject(obj.id, { params, name: preset ? tr('{0}曲线', tr(preset.label)) : obj.name });
  };

  return (
    <>
      <Section title={tr('🌀 魔法曲线')}>
        <div className="preset-row">
          {CURVE_PRESETS.map((pr) => (
            <button
              key={pr.id}
              type="button"
              className={'preset-btn' + (p.preset === pr.id ? ' active' : '')}
              title={tr(pr.description)}
              onClick={() => applyPreset(pr.id)}
            >
              <span>{pr.emoji}</span>
              {tr(pr.label)}
            </button>
          ))}
        </div>
        {p.preset && <div className="hint">{tr(CURVE_PRESETS.find((x) => x.id === p.preset)?.description ?? '')}</div>}
      </Section>

      <Section title={tr('🔧 调节参数')}>
        {vars.length === 0 && <div className="hint">{tr('公式里还没有可以调节的字母参数（比如 R、h）。')}</div>}
        {vars.map((v) => {
          const [min, max, step] = VAR_RANGES[v] ?? [-5, 5, 0.01];
          return (
            <SliderField
              key={v}
              label={<b className="var-name">{v}</b>}
              value={p.variables[v] ?? 1}
              min={min}
              max={max}
              step={step}
              onChange={(val) =>
                updateParams(obj.id, { variables: { ...p.variables, [v]: val } }, { coalesce: `curve-var-${v}-${obj.id}` })
              }
            />
          );
        })}
        <div className="t-range">
          <span>{tr('t 从')}</span>
          <input
            className={'formula-input small' + (Number.isFinite(t0) ? '' : ' error')}
            value={p.tMin}
            onChange={(e) => updateParams(obj.id, { tMin: e.target.value }, { coalesce: `curve-tmin-${obj.id}` })}
          />
          <span>{tr('到')}</span>
          <input
            className={'formula-input small' + (Number.isFinite(t1) ? '' : ' error')}
            value={p.tMax}
            onChange={(e) => updateParams(obj.id, { tMax: e.target.value }, { coalesce: `curve-tmax-${obj.id}` })}
          />
        </div>
        <div className="hint">
          {Number.isFinite(t0) && Number.isFinite(t1)
            ? tr('t 从 {0} 变化到 {1}（约 {2} 圈）', t0.toFixed(2), t1.toFixed(2), (Math.abs(t1 - t0) / (2 * Math.PI)).toFixed(1))
            : tr('可以写 pi，例如 6*pi')}
        </div>
      </Section>

      <Section title={tr('💪 厚度')}>
        <Toggle
          checked={p.tube}
          onChange={(v) => updateParams(obj.id, { tube: v })}
          label={tr('变成有厚度的管子（弹簧！）')}
        />
        {p.tube && (
          <SliderField
            label={tr('管子粗细')}
            value={p.tubeRadius}
            min={0.02}
            max={0.6}
            step={0.01}
            onChange={(v) => updateParams(obj.id, { tubeRadius: v }, { coalesce: `curve-tube-${obj.id}` })}
          />
        )}
        <Toggle checked={p.closed} onChange={(v) => updateParams(obj.id, { closed: v })} label={tr('首尾相连')} />
      </Section>

      <details className="advanced">
        <summary>{tr('🧮 进阶：自己写公式')}</summary>
        <div className="hint">
          {tr('可以用 + − × ÷ ^、括号、sin cos tan sqrt abs 等函数，pi 表示 π。z 方向朝上。')}
        </div>
        <FormulaInput label="x(t)" value={p.xExpr} allowed={allowed} onChange={(v) => setFormula('xExpr', v)} />
        <FormulaInput label="y(t)" value={p.yExpr} allowed={allowed} onChange={(v) => setFormula('yExpr', v)} />
        <FormulaInput label="z(t)" value={p.zExpr} allowed={allowed} onChange={(v) => setFormula('zExpr', v)} />
        <SliderField
          label={tr('精细程度（点数）')}
          value={p.samples}
          min={16}
          max={MAX_CURVE_SAMPLES}
          step={1}
          onChange={(v) => updateParams(obj.id, { samples: Math.round(v) }, { coalesce: `curve-samples-${obj.id}` })}
        />
        <div className={'hint' + (result.error ? ' error-text' : '')}>
          {result.error ? `⚠️ ${result.error}` : tr('✅ 曲线上有 {0} 个点', result.points.length)}
        </div>
      </details>
    </>
  );
}
