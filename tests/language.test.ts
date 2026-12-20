// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import * as Blockly from 'blockly/core';
import { localizedToolbox, registerBlocks, setRouteProvider } from '../src/blocks/blockDefs';
import { compileWorkspace } from '../src/blocks/compiler';
import { english } from '../src/i18n/english';
import { folderError, getLanguage, setLanguage, subscribeLanguage, tr } from '../src/i18n/language';
import { createObject } from '../src/scene/factory';
import { BUILTIN_TEMPLATES } from '../src/templates/builtin';

afterEach(() => {
  vi.restoreAllMocks();
  setLanguage('zh-CN');
  setRouteProvider(() => []);
});

it('选择语言后通知视图并保存偏好，浏览器禁止写入时也能切换', () => {
  const notify = vi.fn();
  const off = subscribeLanguage(notify);
  setLanguage('en');
  expect(localStorage.getItem('shapecraft:language')).toBe('en');
  setLanguage('en');
  expect(notify).toHaveBeenCalledTimes(1);
  off();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
  setLanguage('zh-CN');
  expect(getLanguage()).toBe('zh-CN');
  expect(notify).toHaveBeenCalledTimes(1);
});

it('新对象使用当前语言，原名、文件路径和参数中的特殊字符不变', () => {
  const original = createObject('box', { name: '天空' });
  setLanguage('en');
  expect(createObject('box').name).toBe('Box');
  expect(original.name).toBe('天空');
  expect(tr('打开了“{0}”', '我的作品 $& {0}')).toBe('Opened “我的作品 $& {0}”');
  expect(folderError('mywork 里已有同名文件，请换一个文件名。')).toContain('already exists in mywork');
  expect(tr('unlisted')).toBe('unlisted');
  expect(tr('__proto__')).toBe('__proto__');
  for (const item of BUILTIN_TEMPLATES) {
    expect(tr(item.name) + tr(item.desc)).not.toMatch(/[一-龥]/);
  }
});

it('所有英文参数和 Blockly 输入槽与原文匹配', () => {
  const slots = (s: string) => (s.match(/\{\d+\}|%[1-9%]/g) ?? []).sort();
  for (const [source, text] of Object.entries(english)) {
    expect(slots(text), source).toEqual(slots(source));
    expect(text.trim(), source).not.toBe('');
  }
});

it('往返切换积木语言后，广播、文字、路线和编译结果保持不变', () => {
  const ws = new Blockly.Workspace();
  setRouteProvider(() => [['我的赛道', 'route-id']]);
  try {
    registerBlocks();
    const top = ws.newBlock('event_message');
    top.setFieldValue('比赛开始', 'MSG');
    const say = ws.newBlock('looks_say');
    say.setFieldValue('你好，世界！', 'TEXT');
    const lap = ws.newBlock('motion_drive_lap');
    top.nextConnection!.connect(say.previousConnection!);
    say.nextConnection!.connect(lap.previousConnection!);
    const before = Blockly.serialization.workspaces.save(ws);
    const program = compileWorkspace(before);
    for (const lang of ['en', 'zh-CN', 'en'] as const) {
      setLanguage(lang);
      registerBlocks();
      Blockly.serialization.workspaces.load(before, ws);
      const after = Blockly.serialization.workspaces.save(ws);
      expect(after).toEqual(before);
      expect(compileWorkspace(after)).toEqual(program);
      expect(localizedToolbox().contents[0].name).toBe(lang === 'en' ? 'Events' : '事件');
      expect(ws.getBlockById(lap.id)?.toString()).toContain(lang === 'en' ? 'Drive on' : '沿路线');
      expect(ws.getBlockById(lap.id)?.getFieldValue('ROUTE')).toBe('route-id');
      expect(Blockly.Msg.UNDO).toBe(lang === 'en' ? 'Undo' : '撤销');
    }
  } finally {
    ws.dispose();
  }
});

it('积木工具箱的所有分类和内置选项均可切换到英文', () => {
  setLanguage('en');
  registerBlocks();
  const ws = new Blockly.Workspace();
  try {
    for (const category of localizedToolbox().contents) {
      expect(category.name).not.toMatch(/[一-龥]/);
      for (const item of category.contents ?? []) {
        const block = ws.newBlock(item.type);
        expect(block.toString(), item.type).not.toMatch(/[一-龥]/);
        for (const input of block.inputList) {
          for (const field of input.fieldRow) {
            if (field instanceof Blockly.FieldDropdown) {
              for (const [label] of field.getOptions()) {
                if (typeof label === 'string') expect(label, item.type).not.toMatch(/[一-龥]/);
              }
            }
          }
        }
      }
    }
  } finally {
    ws.dispose();
  }
});
