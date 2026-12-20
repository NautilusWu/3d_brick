import { tr, getLanguage } from '../i18n/language';
import { AssetList, errorText } from './AssetLibrary';
import { saveAsset } from '../storage/assets';
import { flushPendingWorkspace } from '../blocks/pendingWorkspace';
import { SolidGrid } from './SolidGrid';
import { useMemo, useState } from 'react';
import type { ObjectKind } from '../types/scene';
import { addObject, store, toast, useStore } from '../scene/store';
import { KIND_EMOJI, KIND_LABELS } from '../scene/factory';
import { Modal } from './Overlays';
import { BUILTIN_TEMPLATES, TEMPLATE_CATEGORIES, type BuiltinTemplate, type TemplateCategory } from '../templates/builtin';
import { deleteTemplate, duplicateTemplate, listTemplates, loadTemplate, raceSignals, renameTemplate, templateFromSelection } from '../templates/template';
import { editMyTemplate, insertTemplate, replaceSelectedWith, saveSelectionAsTemplate } from '../templates/actions';

const BASIC_SHAPES: ObjectKind[] = ['box', 'sphere', 'cylinder', 'cone', 'line', 'polyline', 'curve'];
const EMOJIS = ['⭐', '🏰', '👾', '🐤', '🐑', '💂', '🚗', '🏠', '🌳', '🤖', '🐱', '🎁', '🚀', '🌸'];

const close = () => store.set({ showTemplates: false });

function BuiltinCard({ t, canReplace }: { t: BuiltinTemplate; canReplace: boolean }) {
  return (
    <div className={'tpl-card' + (t.whole ? ' whole' : '')}>
      <div className="tpl-emoji">{t.emoji}</div>
      <div className="tpl-info">
        <b>{tr(t.name)}</b>
        <span>{tr(t.desc)}</span>
      </div>
      <div className="tpl-actions">
        <button
          type="button"
          className="mini-btn primary"
          onClick={() => {
            if (insertTemplate(t.create())) close();
          }}
        >
          {tr('➕ 放到场景')}
        </button>
        {!t.whole && (
          <button
            type="button"
            className="mini-btn"
            disabled={!canReplace}
            title={canReplace ? tr('用它替换选中的零件（位置和朝向不变）') : tr('先在场景里选中一个零件')}
            onClick={() => {
              if (replaceSelectedWith(t.create())) close();
            }}
          >
            {tr('🔁 替换选中')}
          </button>
        )}
      </div>
    </div>
  );
}

function MyTemplates() {
  const [version, setVersion] = useState(0);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const selected = useStore((s) => s.selectedIds.length);
  const list = useMemo(() => listTemplates(), [version]);
  const refresh = () => setVersion((v) => v + 1);
  const safely = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    }
    refresh();
  };

  return (
    <div className="my-templates">
      <div className="tpl-save-row">
        <button
          type="button"
          className="primary-btn"
          disabled={!selected}
          onClick={() => store.set({ showSaveTemplate: true })}
          title={selected ? '' : tr('先在场景里选中物体（按住 Shift 可以多选）')}
        >
          {tr('💾 把选中的')} {selected || ''} {tr('个物体保存为模板')}
        </button>
        {!selected && <span className="hint">{tr('先关掉这个窗口，在场景里选中物体（Shift 多选）。')}</span>}
      </div>
      <AssetList key={version} folder="mytemplates" />
      <h3 className="tpl-h">{tr('浏览器里的模板')}</h3>
      {list.length === 0 && <div className="empty-tip">{tr('浏览器里还没有模板。')}</div>}
      <div className="tpl-list">
        {list.map((info) => (
          <div key={info.id} className="tpl-row">
            <span className="tpl-emoji small">{info.emoji}</span>
            <div className="tpl-info">
              {renaming?.id === info.id ? (
                <input
                  className="name-input"
                  autoFocus
                  value={renaming.name}
                  maxLength={30}
                  aria-label={tr('模板名称')}
                  onChange={(e) => setRenaming({ id: info.id, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      safely(() => {
                        const err = renameTemplate(info.id, renaming.name);
                        if (err) throw new Error(err);
                      });
                      setRenaming(null);
                    }
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setRenaming(null);
                    }
                  }}
                  onBlur={() => setRenaming(null)}
                />
              ) : (
                <b>{info.name}</b>
              )}
              <span>
                {info.objectCount} {tr('个零件 ·')} {new Date(info.updatedAt).toLocaleString(getLanguage(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
            <div className="tpl-actions">
              <button
                type="button"
                className="mini-btn primary"
                onClick={() =>
                  safely(() => {
                    if (insertTemplate(loadTemplate(info.id))) close();
                  })
                }
              >
                {tr('➕ 放到场景')}
              </button>
              <button type="button" className="mini-btn" title={tr('放进场景修改，改好后点“更新模板”')} onClick={() => safely(() => editMyTemplate(info.id))}>
                {tr('✏️ 编辑')}
              </button>
              <button className="mini-btn" onClick={async () => {
                try {
                  await saveAsset(loadTemplate(info.id));
                  refresh();
                  toast(tr('已复制到 mytemplates。'),'success');
                } catch (e) { toast(errorText(e),'error'); }
              }}>{tr('复制到文件夹')}</button>
              <button
                type="button"
                className="mini-btn"
                disabled={selected !== 1}
                title={selected === 1 ? tr('用它替换选中的零件') : tr('先在场景里选中一个零件')}
                onClick={() =>
                  safely(() => {
                    if (replaceSelectedWith(loadTemplate(info.id))) close();
                  })
                }
              >
                {tr('🔁 替换')}
              </button>
              <button type="button" className="mini-btn" onClick={() => safely(() => toast(tr('复制成“{0}”', duplicateTemplate(info.id).name), 'success'))}>
                {tr('📄 复制')}
              </button>
              <button type="button" className="mini-btn" onClick={() => setRenaming({ id: info.id, name: info.name })}>
                {tr('🏷️ 改名')}
              </button>
              {confirmDelete === info.id ? (
                <button
                  type="button"
                  className="mini-btn danger confirm"
                  onClick={() =>
                    safely(() => {
                      deleteTemplate(info.id);
                      setConfirmDelete(null);
                      toast(tr('删除了模板“{0}”', info.name));
                    })
                  }
                  onBlur={() => setConfirmDelete(null)}
                  autoFocus
                >
                  {tr('确定删除？')}
                </button>
              ) : (
                <button type="button" className="mini-btn danger" onClick={() => setConfirmDelete(info.id)}>
                  {tr('🗑️ 删除')}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TemplateLibrary() {
  const open = useStore((s) => s.showTemplates);
  const canReplace = useStore((s) => s.selectedIds.length === 1);
  const [tab, setTab] = useState<TemplateCategory | 'mine'>('basic');
  if (!open) return null;
  const items = BUILTIN_TEMPLATES.filter((t) => t.category === tab);
  const wholes = items.filter((t) => t.whole);
  const parts = items.filter((t) => !t.whole);

  return (
    <Modal title={tr('📚 模板库')} onClose={close}>
      <div className="tpl-tabs" role="tablist">
        {TEMPLATE_CATEGORIES.map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={tab === c.id} className={'tpl-tab' + (tab === c.id ? ' active' : '')} onClick={() => setTab(c.id)}>
            {c.emoji} {tr(c.label)}
          </button>
        ))}
      </div>
      <div className="tpl-body">
        {tab === 'basic' && (
          <>
            <h3 className="tpl-h">{tr('基础形状')}</h3>
            <div className="tpl-shapes">
              {BASIC_SHAPES.map((k) => (
                <button
                  key={k}
                  type="button"
                  className="shape-btn"
                  onClick={() => {
                    if (addObject(k)) close();
                  }}
                >
                  <span className="shape-emoji">{KIND_EMOJI[k]}</span>
                  <span>{tr(KIND_LABELS[k])}</span>
                </button>
              ))}
            </div>
            <h3 className="tpl-h">{tr('更多立体形状')}</h3>
            <SolidGrid onAdded={close} />
          </>
        )}
        {tab === 'mine' ? (
          <MyTemplates />
        ) : (
          <>
            {wholes.length > 0 && <h3 className="tpl-h">{tab === 'basic' ? tr('简单的组合') : tr('完整模型')}</h3>}
            <div className="tpl-grid">
              {wholes.map((t) => (
                <BuiltinCard key={t.id} t={t} canReplace={canReplace} />
              ))}
            </div>
            {parts.length > 0 && (
              <>
                <h3 className="tpl-h">
                  {tr('零件')} <span className="hint">{tr('放到场景里自由拼装，或者选中一个零件后点“替换选中”')}</span>
                </h3>
                <div className="tpl-grid">
                  {parts.map((t) => (
                    <BuiltinCard key={t.id} t={t} canReplace={canReplace} />
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

/** 给模板起名字的小窗口 */
export function SaveTemplateDialog() {
  const open = useStore((s) => s.showSaveTemplate);
  const selected = useStore((s) => s.selectedIds);
  const objects = useStore((s) => s.project.objects);
  const first = objects.find((o) => o.id === selected[0]);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('⭐');
  const signals = useMemo(() => open ? raceSignals(objects, selected) : [], [open, objects, selected]);
  const [includeSignals, setIncludeSignals] = useState(true);
  const [disk,setDisk] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  if (!open) return null;
  const cancel = () => {
    store.set({ showSaveTemplate: false });
    setName('');
    setIncludeSignals(true);
    setError('');
  };
  const save = async () => {
    if (busy) return;
    const extra = includeSignals ? signals.map((o) => o.id) : [];
    const title = name.trim() || (selected.length === 1 && first?.name) || tr('我的模板');
    if (!disk) {
      if (saveSelectionAsTemplate(title, emoji, extra)) cancel();
      return;
    }
    setBusy(true);
    try {
      flushPendingWorkspace();
      const saved = await saveAsset(templateFromSelection(store.get().project.objects, [...selected,...extra], title, emoji));
      toast(tr('已保存到 mytemplates/{0}', saved.name), 'success');
      cancel();
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  };
  return (
    <Modal title={tr('💾 保存为模板')} onClose={() => { if (!busy) cancel(); }}>
      <div className="save-tpl">
        <p>
          {tr('会保存选中的')} <b>{selected.length}</b> {tr('个物体，包含内部零件、外观、位置、组合关系和程序。')}
          {selected.length > 1 && tr(' 多个物体会自动组合成一个整体。')}
        </p>
        {signals.length > 0 && (
          <p>
            <label>
              <input type="checkbox" checked={includeSignals} onChange={(e) => setIncludeSignals(e.target.checked)} />
              {tr('一起保存「{0}」', signals.map((o) => o.name).join(getLanguage() === 'en' ? ', ' : '、'))}
            </label>
            <br />{tr('赛车需要它发送发车消息，放到新场景后才能自动起跑。')}
          </p>
        )}
        <label className="save-tpl-field">
          {tr('模板名字')}
          <input
            className="name-input"
            autoFocus
            maxLength={30}
            placeholder={selected.length === 1 ? first?.name : tr('我的组合')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
        </label>
        <div className="save-tpl-field">
          {tr('图标')}
          <div className="emoji-pick">
            {EMOJIS.map((e) => (
              <button key={e} type="button" className={'emoji-btn' + (e === emoji ? ' active' : '')} onClick={() => setEmoji(e)}>
                {e}
              </button>
            ))}
          </div>
        </div>
        <label className="save-tpl-field">{tr('保存位置')}
          <select className="asset-select" value={disk ? 'disk' : 'browser'} onChange={e => { setDisk(e.target.value === 'disk'); setError(''); }}>
            <option value="disk">{tr('项目文件夹 · mytemplates')}</option>
            <option value="browser">{tr('当前浏览器')}</option>
          </select>
        </label>
        {error && <div role="alert" className="error-text">{error}</div>}
        <div className="save-tpl-actions">
          <button type="button" className="act-btn" disabled={busy} onClick={cancel}>
            {tr('取消')}
          </button>
          <button type="button" className="primary-btn" onClick={save} disabled={busy || !selected.length}>
            {tr('💾 保存')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
