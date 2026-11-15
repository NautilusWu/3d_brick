import { useMemo, useState } from 'react';
import type { ObjectKind } from '../types/scene';
import { addObject, store, toast, useStore } from '../scene/store';
import { KIND_EMOJI, KIND_LABELS } from '../scene/factory';
import { Modal } from './Overlays';
import { BUILTIN_TEMPLATES, TEMPLATE_CATEGORIES, type BuiltinTemplate, type TemplateCategory } from '../templates/builtin';
import { deleteTemplate, duplicateTemplate, listTemplates, loadTemplate, renameTemplate } from '../templates/template';
import { editMyTemplate, insertTemplate, replaceSelectedWith, saveSelectionAsTemplate } from '../templates/actions';

const BASIC_SHAPES: ObjectKind[] = ['box', 'sphere', 'cylinder', 'cone', 'line', 'polyline', 'curve'];
const EMOJIS = ['⭐', '🏰', '👾', '🐤', '🐑', '💂', '🚗', '🏠', '🌳', '🤖', '🐱', '🎁', '🚀', '🌸'];

const close = () => store.set({ showTemplates: false });

function BuiltinCard({ t, canReplace }: { t: BuiltinTemplate; canReplace: boolean }) {
  return (
    <div className={'tpl-card' + (t.whole ? ' whole' : '')}>
      <div className="tpl-emoji">{t.emoji}</div>
      <div className="tpl-info">
        <b>{t.name}</b>
        <span>{t.desc}</span>
      </div>
      <div className="tpl-actions">
        <button
          type="button"
          className="mini-btn primary"
          onClick={() => {
            if (insertTemplate(t.create())) close();
          }}
        >
          ➕ 放到场景
        </button>
        {!t.whole && (
          <button
            type="button"
            className="mini-btn"
            disabled={!canReplace}
            title={canReplace ? '用它替换选中的零件（位置和朝向不变）' : '先在场景里选中一个零件'}
            onClick={() => {
              if (replaceSelectedWith(t.create())) close();
            }}
          >
            🔁 替换选中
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
          title={selected ? '' : '先在场景里选中物体（按住 Shift 可以多选）'}
        >
          💾 把选中的 {selected || ''} 个物体保存为模板
        </button>
        {!selected && <span className="hint">先关掉这个窗口，在场景里选中物体（Shift 多选）。</span>}
      </div>
      {list.length === 0 && <div className="empty-tip">还没有自己的模板。把喜欢的组合保存下来，以后可以一键放进任何作品！</div>}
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
                  aria-label="模板名称"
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
                {info.objectCount} 个零件 · {new Date(info.updatedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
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
                ➕ 放到场景
              </button>
              <button type="button" className="mini-btn" title="放进场景修改，改好后点“更新模板”" onClick={() => safely(() => editMyTemplate(info.id))}>
                ✏️ 编辑
              </button>
              <button
                type="button"
                className="mini-btn"
                disabled={selected !== 1}
                title={selected === 1 ? '用它替换选中的零件' : '先在场景里选中一个零件'}
                onClick={() =>
                  safely(() => {
                    if (replaceSelectedWith(loadTemplate(info.id))) close();
                  })
                }
              >
                🔁 替换
              </button>
              <button type="button" className="mini-btn" onClick={() => safely(() => toast(`复制成“${duplicateTemplate(info.id).name}”`, 'success'))}>
                📄 复制
              </button>
              <button type="button" className="mini-btn" onClick={() => setRenaming({ id: info.id, name: info.name })}>
                🏷️ 改名
              </button>
              {confirmDelete === info.id ? (
                <button
                  type="button"
                  className="mini-btn danger confirm"
                  onClick={() =>
                    safely(() => {
                      deleteTemplate(info.id);
                      setConfirmDelete(null);
                      toast(`删除了模板“${info.name}”`);
                    })
                  }
                  onBlur={() => setConfirmDelete(null)}
                  autoFocus
                >
                  确定删除？
                </button>
              ) : (
                <button type="button" className="mini-btn danger" onClick={() => setConfirmDelete(info.id)}>
                  🗑️ 删除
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
    <Modal title="📚 模板库" onClose={close}>
      <div className="tpl-tabs" role="tablist">
        {TEMPLATE_CATEGORIES.map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={tab === c.id} className={'tpl-tab' + (tab === c.id ? ' active' : '')} onClick={() => setTab(c.id)}>
            {c.emoji} {c.label}
          </button>
        ))}
      </div>
      <div className="tpl-body">
        {tab === 'basic' && (
          <>
            <h3 className="tpl-h">基础形状</h3>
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
                  <span>{KIND_LABELS[k]}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {tab === 'mine' ? (
          <MyTemplates />
        ) : (
          <>
            {wholes.length > 0 && <h3 className="tpl-h">{tab === 'basic' ? '简单的组合' : '完整模型'}</h3>}
            <div className="tpl-grid">
              {wholes.map((t) => (
                <BuiltinCard key={t.id} t={t} canReplace={canReplace} />
              ))}
            </div>
            {parts.length > 0 && (
              <>
                <h3 className="tpl-h">
                  零件 <span className="hint">放到场景里自由拼装，或者选中一个零件后点“替换选中”</span>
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
  if (!open) return null;
  const cancel = () => {
    store.set({ showSaveTemplate: false });
    setName('');
  };
  const save = () => {
    if (saveSelectionAsTemplate(name || (selected.length === 1 ? (first?.name ?? '') : ''), emoji)) cancel();
  };
  return (
    <Modal title="💾 保存为模板" onClose={cancel}>
      <div className="save-tpl">
        <p>
          会保存选中的 <b>{selected.length}</b> 个物体（连同它们的零件）：形状、大小、颜色、材质、绘画、位置和组合关系都会保存下来。
          {selected.length > 1 && ' 多个物体会自动组合成一个整体。'}
        </p>
        <label className="save-tpl-field">
          模板名字
          <input
            className="name-input"
            autoFocus
            maxLength={30}
            placeholder={selected.length === 1 ? first?.name : '我的组合'}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
        </label>
        <div className="save-tpl-field">
          图标
          <div className="emoji-pick">
            {EMOJIS.map((e) => (
              <button key={e} type="button" className={'emoji-btn' + (e === emoji ? ' active' : '')} onClick={() => setEmoji(e)}>
                {e}
              </button>
            ))}
          </div>
        </div>
        <div className="save-tpl-actions">
          <button type="button" className="act-btn" onClick={cancel}>
            取消
          </button>
          <button type="button" className="primary-btn" onClick={save} disabled={!selected.length}>
            💾 保存
          </button>
        </div>
      </div>
    </Modal>
  );
}
