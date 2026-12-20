import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));

// 用锁文件检查实际安装的版本。忽略其他操作系统的可选二进制包。
export function dependenciesReady(root) {
  try {
    const { packages } = json(join(root, 'package-lock.json'));
    const manifest = json(join(root, 'package.json'));
    for (const section of ['dependencies', 'devDependencies']) {
      const entries = (obj) => JSON.stringify(Object.entries(obj[section] ?? {}).sort());
      if (entries(manifest) !== entries(packages[''])) return false;
    }
    for (const [path, info] of Object.entries(packages)) {
      if (!path) continue;
      if (info.optional) {
        if (!/^node_modules\/(@rollup|@esbuild)\//.test(path)) continue;
        if (!info.os?.includes(process.platform) || (info.cpu && !info.cpu.includes(process.arch))) continue;
        if (process.platform === 'win32' && /-gnu$/.test(path)) continue;
        if (process.platform === 'linux' && /-musl$/.test(path)) continue;
      }
      if (json(join(root, path, 'package.json')).version !== info.version) return false;
    }
    return existsSync(join(root, 'node_modules/vite/bin/vite.js'));
  } catch {
    return false;
  }
}
