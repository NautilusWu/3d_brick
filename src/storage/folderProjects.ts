import { importProjectFile } from './projectIO';

const endpoint = `${import.meta.env.BASE_URL}__shapecraft/mywork`;

export async function listFolderProjects(signal: AbortSignal): Promise<string[]> {
  const response = await fetch(endpoint, { signal });
  if (response.status === 404 || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('当前页面无法读取 mywork，可用「从文件导入」打开作品。');
  }
  if (!response.ok) throw new Error('无法读取 mywork，请重新打开窗口再试。');
  return response.json();
}

export async function loadFolderProject(name: string, signal: AbortSignal) {
  const response = await fetch(`${endpoint}?${new URLSearchParams({ file: name })}`, { signal });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.error ?? '无法读取作品文件');
  }
  return importProjectFile(new File([await response.blob()], name));
}
