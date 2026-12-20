import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dependenciesReady } from './check-deps.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
if (parseInt(process.versions.node) < 18) {
  console.error('请先升级到 Node.js 18 或以上版本。');
  process.exit(1);
}
if (!dependenciesReady(root)) {
  console.log('首次启动或依赖有变化，正在根据锁文件安装…');
  const result = spawnSync(
    'npm',
    ['ci', '--include=dev', '--include=optional', '--prefer-offline', '--no-audit', '--no-fund'],
    {
      shell: process.platform === 'win32',
      stdio: 'inherit',
    },
  );
  if (result.status !== 0 || !dependenciesReady(root)) {
    console.error('安装未完成，请检查网络、npm 和 package-lock.json，再重新启动。');
    process.exit(1);
  }
} else console.log('依赖已就绪，直接启动工坊。');

const { createServer } = await import('vite');
const server = await createServer({ server: { host: 'localhost', open: !process.argv.includes('--no-open') } });
await server.listen();
server.printUrls();
console.log('请保持此窗口打开。按 Ctrl+C 关闭工坊。');
