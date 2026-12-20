import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { expect, it } from 'vitest';
import { myWork } from '../vite/myWork';
import { shapeFile } from '../src/storage/assets';
import { templateFromSelection } from '../src/templates/template';
import { createObject, createEmptyProject } from '../src/scene/factory';

it('本机作品、形状和模板分目录读写，拒绝同名创建与旧版本覆盖', async () => {
  const root = await mkdtemp(join(tmpdir(), 'shapecraft-mywork-'));
  try {
    const routes = new Map();
    myWork().configureServer({
      config: { root },
      middlewares: { use: (url, handler) => routes.set(url, handler) },
    });
    let middleware = routes.get('/__shapecraft/mywork');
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

    const obj = createObject('extrude');
    const shape = shapeFile(obj, '轮廓');
    const template = templateFromSelection([obj], [obj.id], '组合');
    for (const [folder, filename, asset] of [
      ['mytemplates','组合.template.json',template],
      ['myshapes','轮廓.shape.json',shape],
    ]) {
      middleware = routes.get('/__shapecraft/' + folder);
      expect((await request('POST',p,undefined,filename)).status).toBe(400);
      const created = await request('POST',asset,undefined,filename);
      expect(created.status).toBe(201);
      const tag = created.headers.get('etag');
      expect((await request('POST',asset,undefined,filename)).status).toBe(409);
      expect((await request('GET',undefined,undefined,'../'+filename)).status).toBe(400);
      expect(await (await request('GET',undefined,undefined,null)).json()).toEqual([filename]);
      const changed = {...asset,name:'修改后'};
      expect((await request('PUT',changed,tag,filename)).status).toBe(200);
      expect((await request('PUT',asset,tag,filename)).status).toBe(412);
      expect(await (await request('GET',undefined,undefined,filename)).json()).toEqual(JSON.parse(JSON.stringify(changed)));
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
