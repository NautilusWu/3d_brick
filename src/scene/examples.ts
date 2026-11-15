import type { Project, SceneObject } from '../types/scene';
import { createEmptyProject, createObject, curveFromPreset } from './factory';
import { expressionDataURL } from '../texture/stickers';

/* ---------------------- 用代码描述 Blockly 工作区 ---------------------- */

type B = Record<string, unknown> & { type: string };
const num = (v: number) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });

function blk(type: string, extra: { inputs?: Record<string, unknown>; fields?: Record<string, unknown> } = {}): B {
  return { type, ...extra };
}

/** 把一串积木连接起来 */
function chain(blocks: B[]): B | undefined {
  if (!blocks.length) return undefined;
  const [first, ...rest] = blocks.map((b) => ({ ...b }));
  let cur: B = first;
  for (const b of rest) {
    cur.next = { block: b };
    cur = b;
  }
  return first;
}

function hat(type: 'event_run' | 'event_click', x: number, y: number, body: B[]): B {
  const h: B = { type, x, y };
  const first = chain(body);
  if (first) h.next = { block: first };
  return h;
}

const repeat = (times: number, body: B[]): B => ({
  type: 'control_repeat',
  inputs: { TIMES: num(times), DO: { block: chain(body) } },
});

export const workspace = (...tops: B[]) => ({ blocks: { languageVersion: 0, blocks: tops } });

const jump = (h: number) => blk('motion_jump', { inputs: { HEIGHT: num(h) } });
const turn = (d: number) => blk('motion_turn', { inputs: { DEG: num(d) } });
const wait = (s: number) => blk('control_wait', { inputs: { SECS: num(s) } });
const face = (id: string) => blk('looks_expression', { fields: { EXPR: id } });
const size = (p: number) => blk('looks_size', { inputs: { SIZE: num(p) } });
const say = (text: string, secs?: number) =>
  secs === undefined
    ? blk('looks_say', { fields: { TEXT: text } })
    : blk('looks_say_for', { fields: { TEXT: text }, inputs: { SECS: num(secs) } });
const sound = (id: string) => blk('sound_play', { fields: { SOUND: id } });
const forward = (n: number) => blk('motion_forward', { inputs: { STEPS: num(n) } });
const broadcast = (msg: string) => blk('event_broadcast', { fields: { MSG: msg } });

function onKey(key: string, x: number, y: number, body: B[]): B {
  const h = hat('event_click', x, y, body);
  return { ...h, type: 'event_key', fields: { KEY: key } };
}
function onMessage(msg: string, x: number, y: number, body: B[]): B {
  const h = hat('event_click', x, y, body);
  return { ...h, type: 'event_message', fields: { MSG: msg } };
}
function onTouch(x: number, y: number, body: B[]): B {
  return { ...hat('event_click', x, y, body), type: 'event_touch' };
}

/* ------------------------------ 小怪兽 ------------------------------ */

function makeMonster(name: string, color: string, script: unknown, position: [number, number, number] = [0, 0, 0]) {
  const group = createObject('group', { name, position, script: { workspace: script } });
  const body = createObject('box', {
    name: '身体',
    parentId: group.id,
    params: { kind: 'box', width: 1.6, height: 1.4, depth: 1.4 },
    position: [0, 1.3, 0],
    color,
    faces: { front: expressionDataURL('smile') },
  });
  const legL = createObject('cylinder', {
    name: '左腿',
    parentId: group.id,
    params: { kind: 'cylinder', radiusTop: 0.18, radiusBottom: 0.22, height: 0.6 },
    position: [-0.4, 0.3, 0],
    color: '#495057',
  });
  const legR = createObject('cylinder', {
    name: '右腿',
    parentId: group.id,
    params: { kind: 'cylinder', radiusTop: 0.18, radiusBottom: 0.22, height: 0.6 },
    position: [0.4, 0.3, 0],
    color: '#495057',
  });
  const hornL = createObject('cone', {
    name: '左角',
    parentId: group.id,
    params: { kind: 'cone', radius: 0.18, height: 0.45 },
    position: [-0.5, 2.22, 0],
    rotation: [0, 0, 12],
    color: '#ffd43b',
  });
  const hornR = createObject('cone', {
    name: '右角',
    parentId: group.id,
    params: { kind: 'cone', radius: 0.18, height: 0.45 },
    position: [0.5, 2.22, 0],
    rotation: [0, 0, -12],
    color: '#ffd43b',
  });
  return [group, body, legL, legR, hornL, hornR];
}

function project(name: string, objects: SceneObject[], guide?: string[]): Project {
  const p = createEmptyProject(name);
  p.objects = objects;
  if (guide) p.meta.guide = guide;
  return p;
}

/** 默认作品：笑脸小怪兽（带跳跃程序） */
export function monsterExample(): Project {
  const script = workspace(
    hat('event_run', 20, 20, [jump(1.5)]),
    hat('event_click', 20, 160, [face('preset:happy'), jump(2), jump(1), wait(0.3), face('original')]),
  );
  return project('笑脸小怪兽', makeMonster('笑脸小怪兽', '#69db7c', script), [
    '欢迎来到形状魔法工坊！这是你的第一个角色：笑脸小怪兽 👾',
    '点顶部的 ▶ 运行，然后点一点小怪兽，它会开心地跳起来！',
    '点 🎨 绘画，再点小怪兽的身体，可以在它脸上画画。',
    '点 🧩 编程，看看让它跳起来的积木程序，试着改一改数字。',
  ]);
}

/** 示例 1：创造笑脸方块 */
export function smileBoxExample(): Project {
  const box = createObject('box', {
    name: '笑脸方块',
    params: { kind: 'box', width: 2, height: 2, depth: 2 },
    position: [0, 1, 0],
    color: '#ffd43b',
  });
  return project('创造笑脸方块', [box], [
    '这里有一个黄色方块。先用鼠标拖动空白处，转着看看它 🧊',
    '在右边属性面板里改改“宽、高、厚”，把它变成你喜欢的形状。',
    '点顶部的 🎨 绘画，左边选择“正面”。',
    '用画笔在画布上画一张笑脸，或者点表情贴纸 —— 3D 方块会立刻显示出来！',
    '换一个面继续画，给方块的每一面都画上不同的图案吧。',
  ]);
}

/** 示例 2：让小怪兽跳舞 */
export function danceExample(): Project {
  const script = workspace(
    hat('event_run', 20, 20, [
      face('preset:happy'),
      repeat(4, [jump(1.2), turn(90)]),
      size(140),
      face('preset:love'),
      wait(0.5),
      size(100),
      repeat(2, [blk('motion_forward', { inputs: { STEPS: num(1) } }), blk('motion_forward', { inputs: { STEPS: num(-1) } })]),
      face('original'),
    ]),
    hat('event_click', 340, 20, [
      blk('looks_color', { fields: { COLOR: '#f783ac' } }),
      face('preset:shy'),
      jump(2.5),
      wait(0.5),
      blk('looks_color', { fields: { COLOR: '#4dabf7' } }),
      face('original'),
    ]),
  );
  return project('让小怪兽跳舞', makeMonster('跳舞小怪兽', '#4dabf7', script), [
    '点 ▶ 运行，看小怪兽跳一段舞 💃',
    '它用了“重复 4 次”：每次跳一下再转 90 度，正好转一整圈！',
    '点 🧩 编程，把“重复 4 次”改成 8 次，把 90 度改成 45 度，再运行试试。',
    '试玩时点一下小怪兽，它会害羞得变成粉色～',
  ]);
}

/** 示例 3：魔法弹簧 */
export function springExample(): Project {
  const params = curveFromPreset('helix');
  params.tube = true;
  params.tubeRadius = 0.12;
  const spring = createObject('curve', {
    name: '魔法弹簧',
    params,
    position: [0, 0.15, 0],
    color: '#ff922b',
    material: { roughness: 0.25, metalness: 0.6, opacity: 1 },
  });
  const ball = createObject('sphere', {
    name: '小球',
    params: { kind: 'sphere', radius: 0.5 },
    position: [0, 3.65, 0],
    color: '#ff6b6b',
  });
  ball.script = {
    workspace: workspace(hat('event_click', 20, 20, [jump(2), jump(1)]), hat('event_run', 20, 140, [jump(1.5)])),
  };
  return project('魔法弹簧', [spring, ball], [
    '这根弹簧是用数学公式画出来的：x = R·cos(t)，y = R·sin(t)，z = h·t 🌀',
    '点一下弹簧，在右边的“魔法曲线”面板里拖动 R —— 弹簧会变粗变细。',
    '拖动 h，弹簧会被拉长或压扁。改 t 的终点，可以增加圈数。',
    '关掉“变成管子”看看细线，再打开并调节粗细。',
    '试试换成“心形”或“花朵”预设，看看数学还能画出什么！',
  ]);
}

/** 示例 4：宝石大冒险（键盘控制 + 碰撞 + 广播 + 说话 + 声音） */
export function gemGameExample(): Project {
  const monsterScript = workspace(
    hat('event_run', 20, 20, [say('用方向键带我去找宝石！', 3)]),
    onKey('up', 20, 180, [forward(1)]),
    onKey('down', 20, 320, [forward(-1)]),
    onMessage('胜利', 20, 460, [
      blk('looks_backdrop', { fields: { BACKDROP: 'candy' } }),
      face('preset:love'),
      say('耶！我找到宝石啦！'),
      jump(2),
      jump(2),
    ]),
    onKey('left', 420, 180, [turn(90)]),
    onKey('right', 420, 320, [turn(-90)]),
    onKey('space', 420, 460, [sound('boing'), jump(1.5)]),
  );
  const monster = makeMonster('探险小怪兽', '#ff922b', monsterScript, [0, 0, -2]);
  const gem = createObject('sphere', {
    name: '宝石',
    params: { kind: 'sphere', radius: 0.45 },
    position: [0, 0.8, 3],
    color: '#4dabf7',
    material: { roughness: 0.1, metalness: 0.5, opacity: 1 },
  });
  gem.script = {
    workspace: workspace(
      hat('event_run', 20, 20, [
        blk('control_forever', { inputs: { DO: { block: chain([turn(30), blk('motion_up', { inputs: { DIST: num(0.2) } }), blk('motion_up', { inputs: { DIST: num(-0.2) } })]) } } }),
      ]),
      onTouch(20, 260, [sound('tada'), broadcast('胜利'), blk('looks_hide')]),
    ),
  };
  const p = project('宝石大冒险', [...monster, gem], [
    '这是一个小游戏！点 ▶ 运行，然后用键盘玩 🎮',
    '↑ ↓ 前进后退，← → 转身，空格 跳一跳（会发出“弹跳”声）。',
    '把小怪兽带到蓝色宝石那里：碰到宝石时，宝石会“广播消息 胜利”然后消失。',
    '小怪兽“当收到消息 胜利”就会开心地说话、跳起来，舞台也会换成糖果乐园。去 🧩 编程 看看这些积木吧！',
  ]);
  p.stage = { backdrop: 'grass' };
  return p;
}

export interface ExampleEntry {
  id: string;
  title: string;
  emoji: string;
  learn: string;
  create: () => Project;
}

export const EXAMPLES: ExampleEntry[] = [
  { id: 'smile-box', title: '示例 1：创造笑脸方块', emoji: '🙂', learn: '学习建模和绘画', create: smileBoxExample },
  { id: 'dance', title: '示例 2：让小怪兽跳舞', emoji: '💃', learn: '学习事件、重复循环和动作', create: danceExample },
  { id: 'spring', title: '示例 3：魔法弹簧', emoji: '🌀', learn: '用数学参数生成三维螺旋线', create: springExample },
  { id: 'gem', title: '示例 4：宝石大冒险', emoji: '💎', learn: '键盘控制、碰撞、广播消息、说话和声音', create: gemGameExample },
  { id: 'monster', title: '笑脸小怪兽', emoji: '👾', learn: '默认作品：建模 + 绘画 + 跳跃程序', create: monsterExample },
];
