import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import * as ZhHans from 'blockly/msg/zh-hans';
import { EXPRESSIONS } from '../texture/stickers';
import { ANY_CHARACTER, EXPRESSION_ORIGINAL, KEY_OPTIONS, LIMITS } from '../runtime/program';
import { BACKDROPS } from '../scene/stage';
import { SOUNDS } from '../runtime/sound';

/**
 * 自定义积木（儿童友好的中文积木）。
 * 注意：这里只“定义积木外观”，不注册任何代码生成器 ——
 * 积木会被 compiler.ts 转换为结构化指令，由受控执行器运行。
 */

export const COLORS = {
  event: '#ffbf00',
  motion: '#4c97ff',
  looks: '#9966ff',
  control: '#ffab19',
  math: '#59c059',
  variable: '#ff8c1a',
  sound: '#cf63cf',
  sensing: '#5cb1d6',
};

const textField = (name: string, text: string) => ({ type: 'field_input', name, text, spellcheck: false });

export const BLOCK_COLOR_OPTIONS: [string, string][] = [
  ['🔴 红色', '#ff6b6b'],
  ['🟠 橙色', '#ffa94d'],
  ['🟡 黄色', '#ffd43b'],
  ['🟢 绿色', '#69db7c'],
  ['🔵 蓝色', '#4dabf7'],
  ['🟣 紫色', '#b197fc'],
  ['🌸 粉色', '#f783ac'],
  ['⚪ 白色', '#ffffff'],
  ['⚫ 黑色', '#343a40'],
];

/** 外部提供：当前角色可用的自定义表情（由编程面板设置） */
let customExpressionProvider: () => { id: string; name: string }[] = () => [];
export function setCustomExpressionProvider(fn: () => { id: string; name: string }[]) {
  customExpressionProvider = fn;
}

function expressionOptions(): [string, string][] {
  const opts: [string, string][] = [['🙂 原来的样子', EXPRESSION_ORIGINAL]];
  for (const e of EXPRESSIONS) opts.push([`${e.emoji} ${e.label}`, `preset:${e.id}`]);
  for (const c of customExpressionProvider()) opts.push([`⭐ ${c.name}`, `custom:${c.id}`]);
  return opts;
}

/** 外部提供：场景里的其他角色（由编程面板设置，不包含正在编程的角色自己） */
let characterProvider: () => { id: string; name: string }[] = () => [];
export function setCharacterProvider(fn: () => { id: string; name: string }[]) {
  characterProvider = fn;
}

let routeProvider: () => [string, string][] = () => [];
export function setRouteProvider(fn: () => [string, string][]) {
  routeProvider = fn;
}

function characterOptions(withAny: boolean): () => [string, string][] {
  return () => {
    const opts: [string, string][] = withAny ? [['任何角色', ANY_CHARACTER]] : [];
    for (const c of characterProvider()) opts.push([c.name || '角色', c.id]);
    if (!opts.length) opts.push(['（没有其他角色）', '_none']);
    return opts;
  };
}

let registered = false;

export function registerBlocks() {
  if (registered) return;
  registered = true;
  Blockly.setLocale(ZhHans as unknown as { [key: string]: string });

  Blockly.common.defineBlocksWithJsonArray([
    {
      type: 'event_run',
      message0: '当 ▶ 运行 被点击',
      nextStatement: null,
      style: 'event_blocks',
      tooltip: '点击顶部的“运行”按钮时，开始执行下面的积木',
    },
    {
      type: 'event_click',
      message0: '当 角色被点击 👆',
      nextStatement: null,
      style: 'event_blocks',
      tooltip: '试玩时点击这个角色，就执行下面的积木',
    },
    {
      type: 'event_key',
      message0: '当按下 %1 键 ⌨️',
      args0: [{ type: 'field_dropdown', name: 'KEY', options: KEY_OPTIONS }],
      nextStatement: null,
      style: 'event_blocks',
      tooltip: '试玩时按下这个键，就执行下面的积木（按住会一直触发）',
    },
    {
      type: 'event_message',
      message0: '当收到消息 📨 %1',
      args0: [textField('MSG', '开始')],
      nextStatement: null,
      style: 'event_blocks',
      tooltip: '任何角色“广播消息”时，名字一样就会执行下面的积木',
    },
    {
      type: 'event_touch',
      message0: '当碰到其他角色 💥',
      nextStatement: null,
      style: 'event_blocks',
      tooltip: '这个角色和别的角色撞到一起的那一刻执行',
    },
    {
      type: 'event_broadcast',
      message0: '广播消息 📣 %1',
      args0: [textField('MSG', '开始')],
      previousStatement: null,
      nextStatement: null,
      style: 'event_blocks',
      tooltip: '给所有角色发一个消息，收到这个消息的积木会开始执行',
    },
    {
      type: 'looks_say',
      message0: '说 💬 %1',
      args0: [textField('TEXT', '你好！')],
      previousStatement: null,
      nextStatement: null,
      style: 'looks_blocks',
      tooltip: `在角色头顶显示说话气泡（最多 ${LIMITS.maxText} 个字）。说空白可以收起气泡`,
    },
    {
      type: 'looks_say_for',
      message0: '说 💬 %1 持续 %2 秒',
      args0: [textField('TEXT', '你好！'), { type: 'input_value', name: 'SECS', check: 'Number' }],
      previousStatement: null,
      nextStatement: null,
      style: 'looks_blocks',
    },
    {
      type: 'sound_play',
      message0: '播放声音 %1',
      args0: [{ type: 'field_dropdown', name: 'SOUND', options: SOUNDS.map((x) => [x.label, x.id]) }],
      previousStatement: null,
      nextStatement: null,
      style: 'sound_blocks',
    },
    {
      type: 'sensing_key',
      message0: '按下 %1 键？',
      args0: [{ type: 'field_dropdown', name: 'KEY', options: KEY_OPTIONS }],
      output: 'Boolean',
      style: 'sensing_blocks',
    },
    {
      type: 'sensing_timer',
      message0: '⏱️ 计时器',
      output: 'Number',
      style: 'sensing_blocks',
      tooltip: '从点击运行（或计时器归零）开始过了多少秒',
    },
    {
      type: 'sensing_reset_timer',
      message0: '⏱️ 计时器归零',
      previousStatement: null,
      nextStatement: null,
      style: 'sensing_blocks',
    },
    {
      type: 'looks_backdrop',
      message0: '把舞台换成 %1',
      args0: [{ type: 'field_dropdown', name: 'BACKDROP', options: BACKDROPS.map((b) => [`${b.emoji} ${b.label}`, b.id]) }],
      previousStatement: null,
      nextStatement: null,
      style: 'looks_blocks',
      tooltip: '换一个舞台背景（点“重置”会变回原来的背景）',
    },
    {
      type: 'control_stop',
      message0: '停止全部 ⛔',
      previousStatement: null,
      style: 'control_blocks',
      tooltip: '停止所有角色的程序',
    },
    {
      type: 'motion_forward',
      message0: '向前移动 %1 步',
      args0: [{ type: 'input_value', name: 'STEPS', check: 'Number' }],
      previousStatement: null,
      nextStatement: null,
      style: 'motion_blocks',
      tooltip: '朝着角色正面（脸）的方向移动',
    },
    {
      type: 'motion_arc',
      message0: '沿圆弧行驶 半径 %1 格，转弯 %2 度，速度 %3 格/秒',
      args0: [
        { type: 'input_value', name: 'RADIUS', check: 'Number' },
        { type: 'input_value', name: 'ANGLE', check: 'Number' },
        { type: 'input_value', name: 'SPEED', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'motion_blocks',
      tooltip: '边行驶边转弯，360 度刚好一圈。正数向右转，负数向左转。',
    },
    {
      type: 'motion_tumble',
      message0: '向前翻滚 %1 格，转 %2 度',
      args0: [
        { type: 'input_value', name: 'STEPS', check: 'Number' },
        { type: 'input_value', name: 'DEG', check: 'Number' },
      ],
      message1: '跃起 %1 格，落点比起点低 %2 格',
      args1: [
        { type: 'input_value', name: 'HEIGHT', check: 'Number' },
        { type: 'input_value', name: 'DROP', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      style: 'motion_blocks',
      tooltip: '边移动边翻滚。跃起和落差设为 0，就会在原地面的高度上滚动。',
    },
    {
      type: 'motion_up',
      message0: '向上移动 %1 步',
      args0: [{ type: 'input_value', name: 'DIST', check: 'Number' }],
      previousStatement: null,
      nextStatement: null,
      style: 'motion_blocks',
      tooltip: '往上（负数往下）移动',
    },
    {
      type: 'motion_turn',
      message0: '旋转 ↻ %1 度',
      args0: [{ type: 'input_value', name: 'DEG', check: 'Number' }],
      previousStatement: null,
      nextStatement: null,
      style: 'motion_blocks',
      tooltip: '原地转圈，90 度是四分之一圈',
    },
    {
      type: 'motion_jump',
      message0: '跳一跳 🦘 高度 %1',
      args0: [{ type: 'input_value', name: 'HEIGHT', check: 'Number' }],
      previousStatement: null,
      nextStatement: null,
      style: 'motion_blocks',
      tooltip: '蹲下、起跳、落地！',
    },
    {
      type: 'motion_home',
      message0: '回到起点 🏠',
      previousStatement: null,
      nextStatement: null,
      style: 'motion_blocks',
      tooltip: '回到运行前的位置和方向',
    },
    {
      type: 'looks_color',
      message0: '变成 %1',
      args0: [{ type: 'field_dropdown', name: 'COLOR', options: BLOCK_COLOR_OPTIONS }],
      previousStatement: null,
      nextStatement: null,
      style: 'looks_blocks',
      tooltip: '改变角色的颜色',
    },
    {
      type: 'looks_show',
      message0: '显示 👀',
      previousStatement: null,
      nextStatement: null,
      style: 'looks_blocks',
    },
    {
      type: 'looks_hide',
      message0: '隐藏 🫥',
      previousStatement: null,
      nextStatement: null,
      style: 'looks_blocks',
    },
    {
      type: 'looks_size',
      message0: '大小变为 %1 %%',
      args0: [{ type: 'input_value', name: 'SIZE', check: 'Number' }],
      previousStatement: null,
      nextStatement: null,
      style: 'looks_blocks',
      tooltip: '100 是原来的大小，200 是两倍大',
    },
    {
      type: 'control_wait',
      message0: '等待 %1 秒',
      args0: [{ type: 'input_value', name: 'SECS', check: 'Number' }],
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
    },
    {
      type: 'control_repeat',
      message0: '重复 %1 次',
      args0: [{ type: 'input_value', name: 'TIMES', check: 'Number' }],
      message1: '%1',
      args1: [{ type: 'input_statement', name: 'DO' }],
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
      tooltip: '最多重复 100 次',
    },
    {
      type: 'control_forever',
      message0: '一直重复',
      message1: '%1',
      args1: [{ type: 'input_statement', name: 'DO' }],
      previousStatement: null,
      style: 'control_blocks',
      tooltip: '一直做下去，直到点“停止”',
    },
    {
      type: 'control_if',
      message0: '如果 %1 那么',
      args0: [{ type: 'input_value', name: 'COND', check: 'Boolean' }],
      message1: '%1',
      args1: [{ type: 'input_statement', name: 'DO' }],
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
    },
    {
      type: 'control_if_else',
      message0: '如果 %1 那么',
      args0: [{ type: 'input_value', name: 'COND', check: 'Boolean' }],
      message1: '%1',
      args1: [{ type: 'input_statement', name: 'DO' }],
      message2: '否则',
      message3: '%1',
      args3: [{ type: 'input_statement', name: 'ELSE' }],
      previousStatement: null,
      nextStatement: null,
      style: 'control_blocks',
    },
  ]);

  // 角色下拉菜单需要动态选项（场景里的其他角色）
  Blockly.Blocks['motion_drive_lap'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput().appendField('沿路线').appendField(new Blockly.FieldDropdown(() => {
        const routes = routeProvider();
        return routes.length ? routes : [['（没有闭合折线）', '_none']];
      }), 'ROUTE').appendField('开一圈');
      this.appendValueInput('START').setCheck('Number').appendField('从百分之');
      this.appendValueInput('SPEED').setCheck('Number').appendField('开始，最高速度');
      this.appendValueInput('OFFSET').setCheck('Number').appendField('格/秒，横向偏移');
      this.appendDummyInput().appendField('格');
      this.appendDummyInput().appendField('跟随坡度').appendField(new Blockly.FieldCheckbox(false), 'TERRAIN');
      this.setInputsInline(true);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('motion_blocks');
      this.setTooltip('沿闭合折线开一圈，进弯减速。勾选「跟随坡度」时，车身沿路线起伏；横向偏移正数靠右。');
    },
  };
  Blockly.Blocks['sensing_touching'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField('碰到')
        .appendField(new Blockly.FieldDropdown(characterOptions(true)), 'TARGET')
        .appendField('？');
      this.setOutput(true, 'Boolean');
      this.setStyle('sensing_blocks');
      this.setTooltip('这个角色有没有碰到别的角色');
    },
  };
  Blockly.Blocks['sensing_distance'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField('到')
        .appendField(new Blockly.FieldDropdown(characterOptions(false)), 'TARGET')
        .appendField('的距离');
      this.setOutput(true, 'Number');
      this.setStyle('sensing_blocks');
      this.setTooltip('两个角色中心之间的距离（格）');
    },
  };

  // 表情下拉菜单需要动态选项（包含孩子自己画的表情）
  Blockly.Blocks['looks_expression'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField('换成')
        .appendField(new Blockly.FieldDropdown(expressionOptions), 'EXPR')
        .appendField('表情');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('looks_blocks');
      this.setTooltip('切换角色脸上的表情（会显示在方块的正面）');
    },
  };
}

export const shapecraftTheme = () =>
  Blockly.Theme.defineTheme('shapecraft', {
    name: 'shapecraft',
    base: Blockly.Themes.Classic,
    startHats: true,
    blockStyles: {
      event_blocks: { colourPrimary: COLORS.event, colourSecondary: '#ffd966', colourTertiary: '#cc9900' },
      motion_blocks: { colourPrimary: COLORS.motion, colourSecondary: '#80b5ff', colourTertiary: '#3373cc' },
      looks_blocks: { colourPrimary: COLORS.looks, colourSecondary: '#b399ff', colourTertiary: '#774dcb' },
      control_blocks: { colourPrimary: COLORS.control, colourSecondary: '#ffc266', colourTertiary: '#cf8b17' },
      logic_blocks: { colourPrimary: COLORS.math, colourSecondary: '#8cd98c', colourTertiary: '#389438' },
      math_blocks: { colourPrimary: COLORS.math, colourSecondary: '#8cd98c', colourTertiary: '#389438' },
      variable_blocks: { colourPrimary: COLORS.variable, colourSecondary: '#ffad66', colourTertiary: '#db6e00' },
      loop_blocks: { colourPrimary: COLORS.control, colourSecondary: '#ffc266', colourTertiary: '#cf8b17' },
      sound_blocks: { colourPrimary: COLORS.sound, colourSecondary: '#e39fe3', colourTertiary: '#a63fa6' },
      sensing_blocks: { colourPrimary: COLORS.sensing, colourSecondary: '#8fd0ea', colourTertiary: '#2e8eb8' },
    },
    categoryStyles: {
      event_category: { colour: COLORS.event },
      motion_category: { colour: COLORS.motion },
      looks_category: { colour: COLORS.looks },
      control_category: { colour: COLORS.control },
      math_category: { colour: COLORS.math },
      variable_category: { colour: COLORS.variable },
      sound_category: { colour: COLORS.sound },
      sensing_category: { colour: COLORS.sensing },
    },
    componentStyles: {
      workspaceBackgroundColour: '#f7f9ff',
      toolboxBackgroundColour: '#ffffff',
      flyoutBackgroundColour: '#eef2fb',
      flyoutOpacity: 0.95,
      scrollbarColour: '#c9d3ea',
    },
    fontStyle: { family: '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif', size: 13, weight: '600' },
  });

const num = (n: number) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });

export const TOOLBOX = {
  kind: 'categoryToolbox',
  contents: [
    {
      kind: 'category',
      name: '事件',
      categorystyle: 'event_category',
      contents: [
        { kind: 'block', type: 'event_run' },
        { kind: 'block', type: 'event_click' },
        { kind: 'block', type: 'event_key' },
        { kind: 'block', type: 'event_touch' },
        { kind: 'block', type: 'event_message' },
        { kind: 'block', type: 'event_broadcast' },
      ],
    },
    {
      kind: 'category',
      name: '动作',
      categorystyle: 'motion_category',
      contents: [
        { kind: 'block', type: 'motion_jump', inputs: { HEIGHT: num(2) } },
        { kind: 'block', type: 'motion_forward', inputs: { STEPS: num(1) } },
        { kind: 'block', type: 'motion_arc', inputs: { RADIUS: num(3), ANGLE: num(360), SPEED: num(3) } },
        { kind: 'block', type: 'motion_drive_lap', inputs: { START: num(0), SPEED: num(10), OFFSET: num(0) } },
        { kind: 'block', type: 'motion_tumble', inputs: { STEPS: num(2), DEG: num(360), HEIGHT: num(0), DROP: num(0) } },
        { kind: 'block', type: 'motion_up', inputs: { DIST: num(1) } },
        { kind: 'block', type: 'motion_turn', inputs: { DEG: num(90) } },
        { kind: 'block', type: 'motion_home' },
      ],
    },
    {
      kind: 'category',
      name: '外观',
      categorystyle: 'looks_category',
      contents: [
        { kind: 'block', type: 'looks_expression' },
        { kind: 'block', type: 'looks_say_for', inputs: { SECS: num(2) } },
        { kind: 'block', type: 'looks_say' },
        { kind: 'block', type: 'looks_color' },
        { kind: 'block', type: 'looks_size', inputs: { SIZE: num(150) } },
        { kind: 'block', type: 'looks_show' },
        { kind: 'block', type: 'looks_hide' },
        { kind: 'block', type: 'looks_backdrop' },
      ],
    },
    {
      kind: 'category',
      name: '控制',
      categorystyle: 'control_category',
      contents: [
        { kind: 'block', type: 'control_wait', inputs: { SECS: num(1) } },
        { kind: 'block', type: 'control_repeat', inputs: { TIMES: num(4) } },
        { kind: 'block', type: 'control_forever' },
        { kind: 'block', type: 'control_if' },
        { kind: 'block', type: 'control_if_else' },
        { kind: 'block', type: 'control_stop' },
      ],
    },
    {
      kind: 'category',
      name: '声音',
      categorystyle: 'sound_category',
      contents: [{ kind: 'block', type: 'sound_play' }],
    },
    {
      kind: 'category',
      name: '侦测',
      categorystyle: 'sensing_category',
      contents: [
        { kind: 'block', type: 'sensing_key' },
        { kind: 'block', type: 'sensing_touching' },
        { kind: 'block', type: 'sensing_distance' },
        { kind: 'block', type: 'sensing_timer' },
        { kind: 'block', type: 'sensing_reset_timer' },
      ],
    },
    {
      kind: 'category',
      name: '运算',
      categorystyle: 'math_category',
      contents: [
        { kind: 'block', type: 'math_number', fields: { NUM: 1 } },
        { kind: 'block', type: 'math_arithmetic', inputs: { A: num(1), B: num(1) } },
        { kind: 'block', type: 'math_random_int', inputs: { FROM: num(1), TO: num(10) } },
        { kind: 'block', type: 'logic_compare', inputs: { A: num(1), B: num(1) } },
        { kind: 'block', type: 'logic_operation' },
        { kind: 'block', type: 'logic_negate' },
        { kind: 'block', type: 'logic_boolean' },
      ],
    },
    {
      kind: 'category',
      name: '变量',
      categorystyle: 'variable_category',
      custom: 'VARIABLE',
    },
  ],
};
