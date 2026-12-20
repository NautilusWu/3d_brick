import { tr, folderError } from '../i18n/language';
import type { SceneObject } from '../types/scene';
import { normalizeObject } from './projectIO';
import { normalizeTemplate, type Template } from '../templates/template';
import { isFileRevision, ASSET_FILE_MAX_BYTES, type FolderFile } from './projectFile';

export const extensions = { myshapes: '.shape.json', mytemplates: '.template.json' };
export type LibraryFolder = keyof typeof extensions;
export type AssetSource = FolderFile & { folder: LibraryFolder };
export interface ShapeFile {
  app: 'shapecraft-shape';
  version: 1;
  name: string;
  object: SceneObject;
}
export type Asset = ShapeFile | Template;

export function shapeFile(obj: SceneObject, name: string): ShapeFile {
  if (obj.kind === 'group') throw new Error(tr('组合请保存为模板。'));
  return {
    app: 'shapecraft-shape',
    version: 1,
    name,
    object: {
      ...obj,
      name,
      visible: true,
      position: [0, 0, 0],
      parentId: null,
      script: null,
    },
  };
}

export function normalizeAsset(folder: LibraryFolder, value: unknown): Asset {
  if (folder === 'mytemplates') return normalizeTemplate(value);
  const data = value as Partial<ShapeFile> | null;
  if (data?.app !== 'shapecraft-shape' || data.version !== 1 || typeof data.name !== 'string')
    throw new Error(tr('形状文件格式错误。'));
  const obj = normalizeObject(data.object);
  if (!obj) throw new Error(tr('无法识别形状。'));
  return shapeFile(obj, data.name.slice(0, 40));
}

export function validAssetName(folder: LibraryFolder, name: string) {
  const ext = extensions[folder];
  const stem = name.slice(0, -ext.length);
  return (
    name.endsWith(ext) &&
    !!stem.trim() &&
    !/^[. ]|[. ]$|[\\/<>:"|?*\x00-\x1f\x7f]/.test(stem) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(stem) &&
    new TextEncoder().encode(name).length <= 255
  );
}

async function request(folder: LibraryFolder, name?: string, init?: RequestInit) {
  const query = name ? '?' + new URLSearchParams({ file: name }) : '';
  const response = await fetch(`${import.meta.env.BASE_URL}__shapecraft/${folder}${query}`, init);
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error(tr('请用本机工坊访问 {0} 文件夹。', folder));
  if (!response.ok) throw new Error(folderError((await response.json()).error ?? tr('读写文件失败。')));
  return response;
}

function sourceOf(response: Response, folder: LibraryFolder, name: string): AssetSource {
  const revision = response.headers.get('etag');
  if (!isFileRevision(revision)) throw new Error(tr('没有收到文件版本，请重新打开。'));
  return { folder, name, revision };
}

export async function listAssets(folder: LibraryFolder, signal: AbortSignal): Promise<string[]> {
  return (await request(folder, undefined, { signal })).json();
}

export async function loadAsset(folder: LibraryFolder, name: string) {
  const response = await request(folder, name);
  return { source: sourceOf(response, folder, name), asset: normalizeAsset(folder, await response.json()) };
}

export async function saveAsset(asset: Asset, source?: AssetSource) {
  const folder = asset.app === 'shapecraft-shape' ? 'myshapes' : 'mytemplates';
  const name = source?.name ?? asset.name.trim() + extensions[folder];
  if ((source && source.folder !== folder) || !validAssetName(folder, name))
    throw new Error(tr('请换个有效的名字，不要包含路径或特殊符号。'));
  const body = new Blob([JSON.stringify(asset)], { type: 'application/json' });
  if (body.size > ASSET_FILE_MAX_BYTES) throw new Error(tr('文件超过 20 MB，请减少零件或贴图。'));
  const response = await request(folder, name, {
    method: source ? 'PUT' : 'POST',
    body,
    headers: source ? { 'If-Match': source.revision } : undefined,
  });
  return sourceOf(response, folder, name);
}
