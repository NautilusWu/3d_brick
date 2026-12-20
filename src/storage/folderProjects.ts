import { tr, folderError } from '../i18n/language';
import type { Project } from '../types/scene';
import { importProjectFile, projectBlob } from './projectIO';
import { isFileRevision, type FolderFile } from './projectFile';

const endpoint = `${import.meta.env.BASE_URL}__shapecraft/mywork`;
const projectURL = (name: string) => `${endpoint}?${new URLSearchParams({ file: name })}`;

async function ensureFolderResponse(response: Response, fallback: string) {
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error(tr('当前页面无法访问 mywork。请使用本机工坊，或通过文件导入和导出。'));
  }
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(folderError(error?.error ?? fallback));
  }
}

function fileSource(response: Response, name: string): FolderFile {
  const revision = response.headers.get('etag');
  if (!isFileRevision(revision)) throw new Error(tr('未收到文件版本，请刷新工坊后再试。'));
  return { name, revision };
}

export async function listFolderProjects(signal: AbortSignal): Promise<string[]> {
  const response = await fetch(endpoint, { signal });
  await ensureFolderResponse(response, tr('无法读取 mywork，请重新打开窗口再试。'));
  return response.json();
}

export async function loadFolderProject(name: string, signal: AbortSignal) {
  const response = await fetch(projectURL(name), { signal });
  await ensureFolderResponse(response, tr('无法读取作品文件。'));
  return {
    project: await importProjectFile(await response.blob()),
    file: fileSource(response, name),
  };
}

export async function saveFolderProject(name: string, project: Project, revision?: string): Promise<FolderFile> {
  const body = projectBlob({ ...project, meta: { ...project.meta, updatedAt: Date.now() } });
  const response = await fetch(projectURL(name), {
    method: revision ? 'PUT' : 'POST',
    headers: revision ? { 'If-Match': revision } : undefined,
    body,
  });
  await ensureFolderResponse(response, tr('无法保存到 mywork。'));
  return fileSource(response, name);
}
