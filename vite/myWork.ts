import { constants } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Connect, Plugin } from 'vite';

const endpoint = '/__shapecraft/mywork';
const extension = '.shapecraft.json';
const maxBytes = 20 * 1024 * 1024;

function isProjectFile(name: string) {
  return name.endsWith(extension) && !name.startsWith('.') && !/[\\/\x00]/.test(name);
}

export function myWork(): Plugin {
  function mount(root: string, middlewares: Connect.Server) {
    const folder = join(root, 'mywork');
    middlewares.use(endpoint, async (req, res) => {
      const address = req.socket.remoteAddress;
      if (address !== '::1' && address !== '127.0.0.1' && address !== '::ffff:127.0.0.1') {
        res.writeHead(403).end();
        return;
      }
      if (!['localhost', '127.0.0.1', '[::1]'].some((host) =>
        req.headers.host === host || req.headers.host?.startsWith(host + ':'),
      ) || req.headers['sec-fetch-site'] === 'cross-site') {
        res.writeHead(403).end();
        return;
      }
      if (req.method !== 'GET') {
        res.writeHead(405, { Allow: 'GET' }).end();
        return;
      }
      const send = (status: number, data: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(data));
      };
      try {
        const url = new URL(req.url || '/', 'http://localhost');
        const name = url.searchParams.get('file');
        if (name === null) {
          const entries = await readdir(folder, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return [];
            throw error;
          });
          const files = entries.filter((entry) => entry.isFile() && isProjectFile(entry.name)).map((entry) => entry.name);
          send(200, files.sort((a, b) => a.localeCompare(b, 'zh-CN')));
          return;
        }
        if (!isProjectFile(name)) {
          send(400, { error: '请选择 mywork 中的作品文件' });
          return;
        }
        // 只读取目录中的普通文件，不跟随作品文件的符号链接。
        const file = await open(join(folder, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
          const stat = await file.stat();
          if (!stat.isFile()) {
            send(404, { error: '找不到作品文件' });
          } else if (stat.size > maxBytes) {
            send(413, { error: '作品文件超过 20 MB' });
          } else {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(await file.readFile());
          }
        } finally {
          await file.close();
        }
      } catch (error) {
        if (res.headersSent) {
          res.end();
        } else if (['ENOENT', 'ELOOP'].includes((error as NodeJS.ErrnoException).code ?? '')) {
          send(404, { error: '找不到作品文件，请重新打开作品列表' });
        } else {
          send(500, { error: '无法读取 mywork 文件夹里的作品' });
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
