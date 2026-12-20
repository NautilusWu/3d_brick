// @vitest-environment jsdom
import { expect, it } from 'vitest';
import * as Blockly from 'blockly/core';
import { BLOCK_COLOR_OPTIONS, registerBlocks } from '../src/blocks/blockDefs';

it('发车灯的两个自定义灯色载入再保存后保持原样', () => {
  registerBlocks();
  const ws = new Blockly.Workspace();
  try {
    const colors = ['#ed687a', '#67ed89'];
    const blocks = colors.map((COLOR) => ({ type: 'looks_color', fields: { COLOR } }));
    Blockly.serialization.workspaces.load({ blocks: { languageVersion: 0, blocks } }, ws);
    const saved = Blockly.serialization.workspaces.save(ws);
    expect(saved.blocks.blocks.map((b: { fields: { COLOR: string } }) => b.fields.COLOR)).toEqual(colors);
    expect(BLOCK_COLOR_OPTIONS.some(([, value]) => colors.includes(value))).toBe(false);
  } finally {
    ws.dispose();
  }
});
