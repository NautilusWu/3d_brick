import { english } from './english';

export type Language = 'zh-CN' | 'en';
const preference = 'shapecraft:language';
const listeners = new Set<() => void>();

function initialLanguage(): Language {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(preference) === 'en' ? 'en' : 'zh-CN';
  } catch {
    return 'zh-CN';
  }
}

let language = initialLanguage();
export const getLanguage = () => language;

export function subscribeLanguage(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setLanguage(next: Language) {
  if (next === language) return;
  language = next;
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(preference, next);
  } catch {
    // 禁用本地存储时，当前页面仍可切换语言。
  }
  listeners.forEach(listener => listener());
}

/** 只翻译界面文案。插入的名称、文件路径和积木内容按原样保留。 */
export function tr(source: string, ...values: unknown[]): string {
  const text = language === 'en' && Object.prototype.hasOwnProperty.call(english, source) ? english[source] : source;
  if (!values.length) return text;
  return text.replace(/\{(\d+)\}/g, (key, i) => i < values.length ? String(values[i]) : key);
}

/** 本机文件服务的错误里只会插入三个固定的目录名。 */
export function folderError(message: string) {
  const folder = message.match(/mywork|myshapes|mytemplates/)?.[0];
  if (!folder) return tr(message);
  return tr(message.replace(folder, '{0}'), folder);
}
