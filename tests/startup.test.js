import { expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { dependenciesReady } from '../scripts/check-deps.mjs';

it('启动器识别新副本、缺包、版本不匹配和已经安装的锁定依赖', () => {
  const root = mkdtempSync(join(tmpdir(), 'shape-start-'));
  try {
    const manifest = { devDependencies: { vite: '1.0.0' } };
    const write = (path, data) => writeFileSync(join(root, path), JSON.stringify(data));
    write('package.json', manifest);
    write('package-lock.json', { packages: { '': manifest, 'node_modules/vite': { version: '1.0.0' } } });
    expect(dependenciesReady(root)).toBe(false);
    mkdirSync(join(root, 'node_modules/vite/bin'), { recursive: true });
    write('node_modules/vite/bin/vite.js', {});
    write('node_modules/vite/package.json', { version: '0.9.0' });
    expect(dependenciesReady(root)).toBe(false);
    write('node_modules/vite/package.json', { version: '1.0.0' });
    expect(dependenciesReady(root)).toBe(true);
    write('package.json', { devDependencies: { vite: '2.0.0' } });
    expect(dependenciesReady(root)).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
