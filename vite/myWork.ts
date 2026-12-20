import { randomUUID, createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Connect, Plugin } from 'vite';
import { normalizeProject } from '../src/storage/projectIO';
import { isFileRevision, isProjectFilename, ASSET_FILE_MAX_BYTES, PROJECT_FILE_MAX_BYTES } from '../src/storage/projectFile';

import { normalizeAsset, validAssetName, type LibraryFolder } from '../src/storage/assets';
type Folder = LibraryFolder | 'mywork';

class FolderError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function send(res: ServerResponse, status: number, data: unknown, revision?: string) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(revision ? { ETag: revision } : {}),
  });
  res.end(JSON.stringify(data));
}

function fileRevision(data: Buffer) {
  return '"' + createHash('sha256').update(data).digest('hex') + '"';
}

async function checkFolder(folder: string, create = false) {
  if (create) await mkdir(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error;
  });
  if (!(await lstat(folder)).isDirectory()) {
    throw new FolderError(403, '请使用项目目录下的普通文件夹。');
  }
}

const fileLimit = (kind: Folder) => kind === 'mywork' ? PROJECT_FILE_MAX_BYTES : ASSET_FILE_MAX_BYTES;
const tooLarge = (kind: Folder) => new FolderError(413, kind === 'mywork' ? '文件超过 64 MB。' : '文件超过 20 MB。');

async function readFile(path: string, kind: Folder) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw new FolderError(404, '找不到文件。');
    if (stat.size > fileLimit(kind)) throw tooLarge(kind);
    const data = await file.readFile();
    if (data.length > fileLimit(kind)) throw tooLarge(kind);
    return data;
  } finally {
    await file.close();
  }
}

async function readProjectBody(req: IncomingMessage, kind: Folder) {
  const data = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('error', reject);
    req.on('close', () => {
      if (!req.complete) reject(new FolderError(400, '文件上传未完成。'));
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    function collect(chunk: Buffer) {
      size += chunk.length;
      if (size > fileLimit(kind)) {
        // Stop buffering but drain the request so the browser can receive the error.
        req.off('data', collect);
        chunks.length = 0;
        reject(tooLarge(kind));
        return;
      }
      chunks.push(chunk);
    }
    req.on('data', collect);
  });
  try {
    const project = JSON.parse(data.toString('utf8'));
    if (kind === 'mywork') {
      if (project?.app !== 'shapecraft-3d') throw new Error('格式错误');
      normalizeProject(project);
    } else normalizeAsset(kind, project);
  } catch {
    throw new FolderError(400, '文件格式无效。');
  }
  return data;
}

async function writeProject(kind: Folder, folder: string, name: string, data: Buffer, expected: string | undefined) {
  await checkFolder(folder, expected === undefined);
  const path = join(folder, name);
  const temporary = join(folder, '.shapecraft-' + randomUUID() + '.tmp');
  const file = await open(temporary, 'wx', 0o600);
  try {
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    if (expected === undefined) {
      // A hard link publishes the complete file and fails if the name is already taken.
      await link(temporary, path);
    } else {
      if (fileRevision(await readFile(path, kind)) !== expected) {
        throw new FolderError(412, '原文件已被其他修改更新。请另存为副本，或重新打开原文件。');
      }
      await rename(temporary, path);
    }
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

export function myWork(): Plugin {
  // Serialize writes so comparison and replacement are ordered across local tabs.
  let writes = Promise.resolve();
  function mount(root: string, middlewares: Connect.Server) {
    for (const kind of ['myshapes', 'mytemplates', 'mywork'] as const) mountFolder(root, middlewares, kind);
  }
  function mountFolder(root: string, middlewares: Connect.Server, kind: Folder) {
    const endpoint = '/__shapecraft/' + kind;
    const folder = join(root, kind);
    const validName = (name: string) => kind === 'mywork' ? isProjectFilename(name) : validAssetName(kind,name);
    middlewares.use(endpoint, async (req, res) => {
      const address = req.socket.remoteAddress;
      const host = req.headers.host;
      if (!['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(address ?? '')
        || !host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host)
        || req.headers['sec-fetch-site'] === 'cross-site') {
        return send(res, 403, { error: `请在本机工坊中访问 ${kind}。` });
      }

      const method = req.method;
      if (method !== 'GET' && method !== 'POST' && method !== 'PUT') {
        res.setHeader('Allow', 'GET, POST, PUT');
        return send(res, 405, { error: '不支持此操作。' });
      }

      try {
        const url = new URL(req.url || '/', 'http://localhost');
        const name = url.searchParams.get('file');
        if (method === 'GET' && name === null) {
          const entries = await checkFolder(folder).then(() => readdir(folder, { withFileTypes: true }))
            .catch((error: NodeJS.ErrnoException) => {
              if (error.code === 'ENOENT') return [];
              throw error;
            });
          const names = entries.filter((entry) => entry.isFile() && validName(entry.name)).map((entry) => entry.name);
          return send(res, 200, names.sort((a, b) => a.localeCompare(b, 'zh-CN')));
        }
        if (!name || !validName(name) || Buffer.byteLength(name) > 255) {
          return send(res, 400, { error: `请选择 ${kind} 中有效的文件名。` });
        }
        if (method === 'GET') {
          await checkFolder(folder);
          const data = await readFile(join(folder, name), kind);
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ETag: fileRevision(data),
          });
          res.end(data);
          return;
        }

        if (req.headers.origin !== 'http://' + host && req.headers.origin !== 'https://' + host) {
          return send(res, 403, { error: '请从当前工坊页面保存。' });
        }
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
          return send(res, 415, { error: '文件必须以 JSON 格式保存。' });
        }
        const expected = method === 'PUT' ? req.headers['if-match'] : undefined;
        if (method === 'PUT' && !isFileRevision(expected)) {
          return send(res, 428, { error: '请先打开原文件再保存。' });
        }
        const data = await readProjectBody(req, kind);
        const pending = writes.then(() => writeProject(kind, folder, name, data, expected));
        writes = pending.catch(() => {});
        await pending;
        send(res, method === 'POST' ? 201 : 200, { name }, fileRevision(data));
      } catch (error) {
        if (res.headersSent) {
          res.end();
        } else if (error instanceof FolderError) {
          send(res, error.status, { error: error.message });
        } else {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === 'EEXIST') send(res, 409, { error: `${kind} 里已有同名文件，请换一个文件名。` });
          else if (code === 'ENOENT' || code === 'ELOOP') send(res, 404, { error: '找不到原文件，可以另存为副本。' });
          else if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') send(res, 403, { error: `没有权限访问 ${kind} 文件夹。` });
          else send(res, 500, { error: method === 'GET' ? `无法读取 ${kind} 文件夹里的内容。` : `无法写入 ${kind}，编辑内容仍保留。` });
        }
      }
    });
  }

  return {
    name: 'shapecraft-mywork',
    configureServer(server) {
      mount(server.config.root, server.middlewares);
    },
    configurePreviewServer(server) {
      mount(server.config.root, server.middlewares);
    },
  };
}
