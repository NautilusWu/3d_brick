import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { expect, it } from 'vitest';
import { myWork } from '../vite/myWork';
import { createEmptyProject } from '../src/scene/factory';

it('在 mywork 新建、更新和读取作品，并拒绝同名创建与旧版本覆盖', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shapecraft-mywork-'));
  try {
    let middleware;
    myWork().configureServer({
      config: { root },
      middlewares: { use: (_, handler) => { middleware = handler; } },
    });
    const origin = 'http://localhost:5173';
    const name = '试验赛道.shapecraft.json';
    const path = join(root, 'mywork', name);
    const p = createEmptyProject('新作品');
    function request(method = 'GET', project, revision, file = name) {
      const body = project ? [Buffer.from(JSON.stringify(project))] : [];
      const req = Object.assign(Readable.from(body), {
        complete: true, method, url: file === null ? '/' : '/?' + new URLSearchParams({ file }),
        socket: { remoteAddress: '127.0.0.1' },
        headers: { host: 'localhost:5173', origin, 'content-type': 'application/json', 'if-match': revision },
      });
      return new Promise((resolve, reject) => {
        let status, headers;
        const res = {
          writeHead(code, values) { status = code; headers = values; },
          end(data) { resolve(new Response(data, { status, headers })); },
        };
        void middleware(req, res).catch(reject);
      });
    }

    expect((await request('POST', p)).status).toBe(201);
    expect(await (await request('GET', undefined, undefined, null)).json()).toEqual([name]);
    const revision = (await request()).headers.get('etag');
    expect((await request('POST', p)).status).toBe(409);
    const edited = { ...p, meta: { ...p.meta, name: '修改后' } };
    const updated = await request('PUT', edited, revision);
    expect(updated.status).toBe(200);
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(edited);

    const external = { ...p, meta: { ...p.meta, name: '外部更新' } };
    await writeFile(path, JSON.stringify(external));
    expect((await request('PUT', edited, updated.headers.get('etag'))).status).toBe(412);
    expect(await (await request()).json()).toEqual(external);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
