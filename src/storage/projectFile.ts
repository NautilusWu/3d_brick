import { tr } from '../i18n/language';
export const PROJECT_FILE_EXTENSION = '.shapecraft.json';
export const PROJECT_FILE_MAX_BYTES = 64 * 1024 * 1024;
export const ASSET_FILE_MAX_BYTES = 20 * 1024 * 1024;

export interface FolderFile {
  name: string;
  revision: string;
}

export function isProjectFilename(name: string) {
  return name.length > PROJECT_FILE_EXTENSION.length && name.endsWith(PROJECT_FILE_EXTENSION)
    && !name.startsWith('.') && !/[\\/\u0000-\u001f\u007f]/.test(name);
}

export function folderFilename(input: string) {
  const trimmed = input.trim();
  const stem = trimmed.endsWith(PROJECT_FILE_EXTENSION) ? trimmed.slice(0, -PROJECT_FILE_EXTENSION.length) : trimmed;
  const name = stem + PROJECT_FILE_EXTENSION;
  if (!isProjectFilename(name) || /[<>:"|?*]|[. ]$/.test(stem) || new TextEncoder().encode(name).length > 255) {
    throw new Error(tr('请输入有效的文件名，文件名不能以点开头，也不能包含路径或特殊符号。'));
  }
  return name;
}

export function isFileRevision(value: unknown): value is string {
  return typeof value === 'string' && /^"[a-f0-9]{64}"$/.test(value);
}
