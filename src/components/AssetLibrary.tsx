import { tr } from '../i18n/language';
import { useEffect, useState } from 'react';
import type { SceneObject } from '../types/scene';
import { getState, store, toast, useStore } from '../scene/store';
import { descendantIds } from '../scene/factory';
import { insertTemplate } from '../templates/actions';
import { templateFromSelection } from '../templates/template';
import { extensions, listAssets, loadAsset, saveAsset, shapeFile, type LibraryFolder } from '../storage/assets';
import { buildGeometry, bottomOffset } from '../geometry/buildGeometry';
import { toMatrix } from '../scene/transforms';
import { Vector3 } from 'three';
import { Modal } from './Overlays';

export const closeShape = () => store.set({ shapeDialog: null });
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// 形状不保留场景中的位置。在新场景中按旋转、缩放后的最低点落地。
function groundShape(part: SceneObject): SceneObject {
  const { geometry, linePoints } = buildGeometry(part.params);
  const matrix = toMatrix(part);
  const v = new Vector3();
  let min = Infinity;
  if (geometry) {
    const positions = geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      min = Math.min(min, v.fromBufferAttribute(positions, i).applyMatrix4(matrix).y);
    }
    geometry.dispose();
  } else if (linePoints) {
    for (const pt of linePoints) min = Math.min(min, v.set(...pt).applyMatrix4(matrix).y);
  }
  return { ...part, position: [0, Number.isFinite(min) ? -min : bottomOffset(part.params), 0] };
}

export function AssetList({ folder }: { folder: LibraryFolder }) {
  const [files, setFiles] = useState<string[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, refreshList] = useState(0);
  const saving = useStore((s) => s.showSaveTemplate);
  const isShape = folder === 'myshapes';
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    listAssets(folder, controller.signal)
      .then(setFiles)
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorText(e));
      });
    return () => controller.abort();
  }, [folder, refresh, saving]);

  async function place(name: string, editing: boolean) {
    setBusy(true);
    try {
      const { asset, source } = await loadAsset(folder, name);
      const state = getState();
      if (isShape ? state.shapeDialog !== 'library' : !state.showTemplates) return;
      const objects = asset.app === 'shapecraft-shape' ? [groundShape(asset.object)] : asset.objects;
      const rootId = insertTemplate({ name: asset.name, objects });
      if (!rootId) return;
      store.set({
        showTemplates: false,
        shapeDialog: null,
        ...(editing && {
          editingAsset: { rootId, source, asset },
          editingTemplate: null,
        }),
      });
      if (editing) toast(tr('已放入可编辑副本，改好后点右侧的更新按钮。'));
      else if (isShape) toast(tr('已放入「{0}」的独立副本。', asset.name), 'success');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="asset-list">
      <div className="asset-head">
        <b>📁 {folder}</b>
        <button className="mini-btn" onClick={() => refreshList((n) => n + 1)}>
          {tr('刷新')}
        </button>
      </div>
      {error && (
        <div className="error-text" role="alert">
          {error}
        </div>
      )}
      {!error && !files?.length && (
        <div className="empty-tip">{files ? tr('还没有文件，选中场景中的零件即可保存。') : tr('正在读取…')}</div>
      )}
      {files?.map((name) => (
        <div className="tpl-row" key={name}>
          <div className="tpl-info">
            <b>{name.slice(0, -extensions[folder].length)}</b>
            <span>{name}</span>
          </div>
          <div className="tpl-actions">
            <button disabled={busy} className="mini-btn primary" onClick={() => place(name, false)}>
              {tr('＋ 放到场景')}
            </button>
            <button disabled={busy} className="mini-btn" onClick={() => place(name, true)}>
              {tr('编辑')}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function AssetButtons({ obj }: { obj: SceneObject }) {
  const edit = useStore((s) => s.editingAsset);
  const objects = useStore((s) => s.project.objects);
  const [busy, setBusy] = useState(false);
  const linked = edit && (obj.id === edit.rootId || descendantIds(objects, edit.rootId).includes(obj.id));
  async function update() {
    if (!edit) return;
    setBusy(true);
    try {
      const { asset, source, rootId } = edit;
      const root = objects.find((o) => o.id === rootId);
      if (!root) throw new Error(tr('找不到要更新的物体。'));
      const fresh =
        asset.app === 'shapecraft-shape'
          ? shapeFile(root, asset.name)
          : {
              ...templateFromSelection(objects, [rootId], asset.name, asset.emoji),
              id: asset.id,
              createdAt: asset.createdAt,
            };
      const next = await saveAsset(fresh, source);
      if (getState().editingAsset === edit) store.set({ editingAsset: { asset: fresh, source: next, rootId } });
      toast(tr('已更新 {0}', next.name), 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {linked && (
        <div className="editing-banner">
          {tr('正在编辑「{0}」', edit.asset.name)}
          <button className="mini-btn primary" disabled={busy} onClick={update}>
            {edit.source.folder === 'myshapes' ? tr('更新形状') : tr('更新模板')}
          </button>
          <button className="mini-btn" disabled={busy} onClick={() => store.set({ editingAsset: null })}>
            {tr('完成')}
          </button>
        </div>
      )}
      {obj.kind !== 'group' && (
        <button className="act-btn wide" onClick={() => store.set({ shapeDialog: 'save' })}>
          {tr('◇ 保存为形状')}
        </button>
      )}
    </>
  );
}

export function SaveShape({ obj }: { obj: SceneObject }) {
  const [name, setName] = useState(obj.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const close = () => {
    if (!busy) closeShape();
  };
  return (
    <Modal title={tr('保存到我的形状')} onClose={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          try {
            const saved = await saveAsset(shapeFile(obj, name.trim()));
            toast(tr('已保存到 myshapes/{0}', saved.name), 'success');
            closeShape();
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="save-tpl-field">
          {tr('形状名称')}
          <input
            autoFocus
            className="name-input"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <p className="hint">{tr('保存几何参数、旋转、缩放和外观。要一起保存程序和组合，请使用「保存为模板」。')}</p>
        {error && (
          <div role="alert" className="error-text">
            {error}
          </div>
        )}
        <div className="save-tpl-actions">
          <button disabled={busy || !name.trim()} className="primary-btn">
            {tr('保存到 myshapes')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
