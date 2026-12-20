import { uid } from '../scene/factory';

const SESSION_KEY = 'shapecraft:draft-window';

export interface WindowDraftKey {
  key: string;
  inherit?: string;
}

// sessionStorage 会被复制到新标签页。只有拿到锁的窗口可继续写原草稿。
// 浏览器在页面关闭或刷新时自动释放锁。不支持锁时始终分配新位置。
async function claim(key: string): Promise<boolean> {
  if (!navigator.locks) return false;
  return new Promise<boolean>((resolve) => {
    void navigator.locks.request('shapecraft:' + key, { ifAvailable: true }, (lock) => {
      resolve(!!lock);
      if (lock) return new Promise<void>(() => {});
    }).catch(() => resolve(false));
  });
}

export async function claimDraftWindow(lastKey?: string): Promise<WindowDraftKey> {
  let previous: string | null = null;
  try {
    previous = sessionStorage.getItem(SESSION_KEY);
  } catch { /* 禁用会话存储时仍可从草稿列表恢复 */ }

  const candidate = previous || lastKey;
  const reuse = candidate && await claim(candidate);
  const key = reuse ? candidate : uid('window');
  if (!reuse) await claim(key);
  try {
    sessionStorage.setItem(SESSION_KEY, key);
  } catch { /* 仍为本窗口分配独立的写入位置 */ }
  return { key, inherit: !reuse && (previous || !navigator.locks) ? candidate : undefined };
}
