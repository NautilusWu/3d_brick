import { tr, getLanguage } from '../i18n/language';
import type { Project, SceneObject, Vec3 } from '../types/scene';
import { createEmptyProject, createObject, curveFromPreset } from './factory';
import { expressionDataURL } from '../texture/stickers';
import { footballDataURL } from '../texture/football';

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
const tumble = (steps: number, degrees: number, height = 0, drop = 0) =>
  blk('motion_tumble', { inputs: { STEPS: num(steps), DEG: num(degrees), HEIGHT: num(height), DROP: num(drop) } });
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
    name: tr('身体'),
    parentId: group.id,
    params: { kind: 'box', width: 1.6, height: 1.4, depth: 1.4 },
    position: [0, 1.3, 0],
    color,
    faces: { front: expressionDataURL('smile') },
  });
  const legL = createObject('cylinder', {
    name: tr('左腿'),
    parentId: group.id,
    params: { kind: 'cylinder', radiusTop: 0.18, radiusBottom: 0.22, height: 0.6 },
    position: [-0.4, 0.3, 0],
    color: '#495057',
  });
  const legR = createObject('cylinder', {
    name: tr('右腿'),
    parentId: group.id,
    params: { kind: 'cylinder', radiusTop: 0.18, radiusBottom: 0.22, height: 0.6 },
    position: [0.4, 0.3, 0],
    color: '#495057',
  });
  const hornL = createObject('cone', {
    name: tr('左角'),
    parentId: group.id,
    params: { kind: 'cone', radius: 0.18, height: 0.45 },
    position: [-0.5, 2.22, 0],
    rotation: [0, 0, 12],
    color: '#ffd43b',
  });
  const hornR = createObject('cone', {
    name: tr('右角'),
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
  return project(tr('笑脸小怪兽'), makeMonster(tr('笑脸小怪兽'), '#69db7c', script), [
    '欢迎来到形状魔法工坊！这是你的第一个角色：笑脸小怪兽 👾',
    '点顶部的 ▶ 运行，然后点一点小怪兽，它会开心地跳起来！',
    '点 🎨 绘画，再点小怪兽的身体，可以在它脸上画画。',
    '点 🧩 编程，看看让它跳起来的积木程序，试着改一改数字。',
  ]);
}

/** 示例 1：创造笑脸方块 */
export function smileBoxExample(): Project {
  const box = createObject('box', {
    name: tr('笑脸方块'),
    params: { kind: 'box', width: 2, height: 2, depth: 2 },
    position: [0, 1, 0],
    color: '#ffd43b',
  });
  return project(tr('创造笑脸方块'), [box], [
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
  return project(tr('让小怪兽跳舞'), makeMonster(tr('跳舞小怪兽'), '#4dabf7', script), [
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
    name: tr('魔法弹簧'),
    params,
    position: [0, 0.15, 0],
    color: '#ff922b',
    material: { roughness: 0.25, metalness: 0.6, opacity: 1 },
  });
  const ball = createObject('sphere', {
    name: tr('小球'),
    params: { kind: 'sphere', radius: 0.5 },
    position: [0, 3.65, 0],
    color: '#ff6b6b',
  });
  ball.script = {
    workspace: workspace(hat('event_click', 20, 20, [jump(2), jump(1)]), hat('event_run', 20, 140, [jump(1.5)])),
  };
  return project(tr('魔法弹簧'), [spring, ball], [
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
    hat('event_run', 20, 20, [say(tr('用方向键带我去找宝石！'), 3)]),
    onKey('up', 20, 180, [forward(1)]),
    onKey('down', 20, 320, [forward(-1)]),
    onMessage(tr('胜利'), 20, 460, [
      blk('looks_backdrop', { fields: { BACKDROP: 'candy' } }),
      face('preset:love'),
      say(tr('耶！我找到宝石啦！')),
      jump(2),
      jump(2),
    ]),
    onKey('left', 420, 180, [turn(90)]),
    onKey('right', 420, 320, [turn(-90)]),
    onKey('space', 420, 460, [sound('boing'), jump(1.5)]),
  );
  const monster = makeMonster(tr('探险小怪兽'), '#ff922b', monsterScript, [0, 0, -2]);
  const gem = createObject('sphere', {
    name: tr('宝石'),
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
      onTouch(20, 260, [sound('tada'), broadcast(tr('胜利')), blk('looks_hide')]),
    ),
  };
  const p = project(tr('宝石大冒险'), [...monster, gem], [
    '这是一个小游戏！点 ▶ 运行，然后用键盘玩 🎮',
    '↑ ↓ 前进后退，← → 转身，空格 跳一跳（会发出“弹跳”声）。',
    '把小怪兽带到蓝色宝石那里：碰到宝石时，宝石会“广播消息 胜利”然后消失。',
    '小怪兽“当收到消息 胜利”就会开心地说话、跳起来，舞台也会换成糖果乐园。去 🧩 编程 看看这些积木吧！',
  ]);
  p.stage = { backdrop: 'grass' };
  return p;
}

/** 示例 5：足球撞破砖墙（滚动、碰撞、广播和翻滚） */
export function footballWallExample(): Project {
  const impact = tr('砖墙散开');
  const radius = 0.46;
  const travel = 6.3;
  const hit = { id: 'wall-hit', name: tr('墙已撞破') };
  const hitVar = { VAR: { id: hit.id } };
  const ball = createObject('sphere', {
    name: tr('足球'),
    params: { kind: 'sphere', radius },
    position: [0, radius, 2.9],
    rotation: [0, 180, 0],
    color: '#ffffff',
    faces: { surface: footballDataURL() },
    script: {
      workspace: {
        variables: [hit],
        ...workspace(
          hat('event_run', 20, 20, [wait(0.45), tumble(travel, Math.round(travel / radius * 180 / Math.PI))]),
          onTouch(20, 240, [
            blk('control_if', {
              inputs: {
                COND: { block: blk('logic_compare', {
                  fields: { OP: 'EQ' },
                  inputs: { A: { block: blk('variables_get', { fields: hitVar }) }, B: num(0) },
                }) },
                DO: { block: chain([
                  blk('variables_set', { fields: hitVar, inputs: { VALUE: num(1) } }),
                  sound('drum'),
                  broadcast(impact),
                ]) },
              },
            }),
          ]),
        ),
      },
    },
  });

  const bricks: SceneObject[] = [];
  const colors = ['#b95742', '#cf7555', '#d48765', '#bd624b'];
  for (let row = 0; row < 4; row++) {
    const courses = row % 2 === 0 ? [1, 1, 1, 1, 1] : [0.5, 1, 1, 1, 1, 0.5];
    const y = 0.22 + row * 0.47;
    let edge = -2.5;
    for (const [column, width] of courses.entries()) {
      const x = edge + width / 2;
      edge += width;
      const yaw = 180 - x * 19 + (column % 2 === 0 ? 6 : -6);
      // 角色朝飞散方向，砖块在组合内反向转回去，开场时仍排成直墙。
      const brick = createObject('group', {
        name: tr('砖块 {0}-{1}', row + 1, column + 1),
        position: [x, y, -1.3],
        rotation: [0, yaw, 0],
        script: {
          workspace: workspace(onMessage(impact, 20, 20, [
            wait(0.025 * (row + Math.abs(x))),
            tumble(2.5 + row * 0.48 + (column % 3) * 0.34, 360, 0.75 + row * 0.22, y - 0.22),
          ])),
        },
      });
      bricks.push(brick, createObject('box', {
        name: tr('红砖'),
        parentId: brick.id,
        params: { kind: 'box', width: width - 0.035, height: 0.44, depth: 0.44 },
        position: [0, 0, 0],
        rotation: [0, -yaw, 0],
        color: colors[(row * 3 + column) % colors.length],
      }));
    }
  }

  const p = project(tr('足球撞破砖墙'), [ball, ...bricks], [
    '点 ▶ 运行。足球会滚向砖墙，撞上时发出一声响，砖块会翻飞出去！',
    '点 🧩 编程，选中「足球」。它的「当碰到其他角色」积木会广播「砖墙散开」。',
    '选一块砖，看看它收到消息后怎样翻滚。可以改一改距离或高度，再运行看看效果。',
    '点 ⟲ 重置，把足球和砖墙恢复到开场的位置。',
  ]);
  p.stage = { backdrop: 'grass' };
  return p;
}

function raceBox(name: string, color: string, position: Vec3, dimensions: Vec3, parentId: string, yaw = 0) {
  const [width, height, depth] = dimensions;
  return createObject('box', {
    name, color, position, parentId, rotation: [0, yaw, 0],
    params: { kind: 'box', width, height, depth },
  });
}

function raceCar(name: string, color: string, radius: number, yaw: number, speed: number): SceneObject[] {
  const angle = yaw * Math.PI / 180;
  const root = createObject('group', {
    name, position: [-radius * Math.cos(angle), 0.125, radius * Math.sin(angle)], rotation: [0, yaw, 0],
    script: {
      workspace: workspace(hat('event_run', 20, 20, [
        blk('control_forever', { inputs: { DO: { block: blk('motion_arc', {
          inputs: { RADIUS: num(radius), ANGLE: num(360), SPEED: num(speed) },
        }) } } }),
      ])),
    },
  });
  const body = (label: string, paint: string, at: Vec3, dimensions: Vec3) =>
    raceBox(label, paint, at, dimensions, root.id);
  const parts = [
    body(tr('车身'), color, [0, 0.17, -0.04], [0.43, 0.16, 0.89]),
    body(tr('车头'), color, [0, 0.15, 0.38], [0.23, 0.12, 0.39]),
    body(tr('前翼'), color, [0, 0.106, 0.56], [0.62, 0.055, 0.15]),
    body(tr('车头条纹'), '#f7f8ef', [0, 0.217, 0.38], [0.075, 0.012, 0.31]),
    body(tr('座舱'), '#182330', [0, 0.25, -0.08], [0.25, 0.075, 0.28]),
    body(tr('尾翼支架'), '#182330', [0, 0.26, -0.45], [0.15, 0.22, 0.1]),
    body(tr('尾翼'), color, [0, 0.36, -0.45], [0.63, 0.055, 0.21]),
    body(tr('尾翼条纹'), '#f7f8ef', [0, 0.392, -0.45], [0.47, 0.01, 0.065]),
    createObject('sphere', {
      name: tr('车手头盔'), parentId: root.id, position: [0, 0.338, -0.1], color: '#f7f8ef',
      params: { kind: 'sphere', radius: 0.085, segments: 16 },
    }),
  ];
  for (const side of [-1, 1]) {
    for (const [axle, z] of [[tr('前'), 0.36], [tr('后'), -0.36]] as const) {
      const label = (side < 0 ? tr('左') : tr('右')) + (getLanguage() === 'en' ? ' ' : '') + axle;
      for (const [part, x, r, depth, paint] of [
        [tr('轮胎'), 0.28, 0.14, 0.12, '#1b2029'],
        [tr('轮毂'), 0.343, 0.076, 0.016, '#b9c9d7'],
      ] as const) {
        parts.push(createObject('cylinder', {
          name: getLanguage() === 'en' ? label + ' ' + part : label + part, color: paint, parentId: root.id,
          position: [side * x, 0.14, z], rotation: [0, 0, 90],
          params: { kind: 'cylinder', radiusTop: r, radiusBottom: r, height: depth, segments: 18 },
        }));
      }
    }
  }
  return [root, ...parts];
}

export function circuitRaceExample(): Project {
  const track = createObject('group', { name: tr('三车道环形赛车场') });
  const objects = [track];
  function surface(name: string, color: string, radius: number, top: number) {
    objects.push(createObject('cylinder', {
      name, color, parentId: track.id, position: [0, top / 2, 0],
      params: { kind: 'cylinder', radiusTop: radius, radiusBottom: radius, height: top, segments: 64 },
    }));
  }
  surface(tr('外圈白边'), '#f5f6ee', 3.82, 0.11);
  surface(tr('沥青路面'), '#333a46', 3.73, 0.125);
  surface(tr('内圈白边'), '#f5f6ee', 1.58, 0.135);
  surface(tr('内场草坪'), '#449453', 1.5, 0.145);

  for (const radius of [2.29, 2.99]) {
    for (let i = 0; i < 20; i++) {
      if (i === 5) continue; // 给起终点棋盘线留出空位
      const yaw = i * 18;
      const angle = yaw * Math.PI / 180;
      objects.push(raceBox(tr('车道虚线'), '#e3e7df', [-radius * Math.cos(angle), 0.131, radius * Math.sin(angle)], [0.024, 0.009, 0.24], track.id, yaw));
    }
  }
  for (let i = 0; i < 24; i++) {
    const yaw = i * 15;
    const angle = yaw * Math.PI / 180;
    objects.push(raceBox(tr('红白路肩'), i % 2 ? '#f6efdb' : '#df3f46', [-3.77 * Math.cos(angle), 0.118, 3.77 * Math.sin(angle)], [0.09, 0.025, 0.78], track.id, yaw));
  }
  for (let row = 0; row < 9; row++) {
    for (let column = 0; column < 2; column++) {
      objects.push(raceBox(tr('起终点棋盘线'), (row + column) % 2 ? '#17232e' : '#f7f8ef',
        [(column - 0.5) * 0.17, 0.133, 1.695 + row * 0.23], [0.17, 0.012, 0.23], track.id));
    }
  }
  for (const [x, height, color] of [[-0.57, 0.27, '#a1b0be'], [0, 0.43, '#f5bd45'], [0.57, 0.19, '#cb8156']] as const) {
    objects.push(raceBox(tr('赛场领奖台'), color, [x, 0.145 + height / 2, 0], [0.54, height, 0.58], track.id));
  }
  objects.unshift(
    ...raceCar(tr('1 号红色赛车'), '#e64850', 1.94, 32, 2.9),
    ...raceCar(tr('2 号蓝色赛车'), '#249bea', 2.64, 140, 4.3),
    ...raceCar(tr('3 号黄色赛车'), '#ffca38', 3.34, 252, 5.8),
  );

  const p = project(tr('三车环道赛'), objects, [
    '点 ▶ 运行。红、蓝、黄三辆赛车会沿各自的车道绕圈，每次经过黑白线就完成一圈。',
    '点 🧩 编程，选一辆赛车。它会一直重复「沿圆弧行驶」，转弯 360 度就是一整圈。',
    '试着改一辆车的速度，再点 ▶ 运行，看看哪辆车最先跑完一圈。点 ⟲ 重置可以回到起点。',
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
  { id: 'football-wall', title: '示例 5：足球撞破砖墙', emoji: '⚽', learn: '足球滚动、碰撞检测和砖块翻飞', create: footballWallExample },
  { id: 'circuit-race', title: '示例 6：三车环道赛', emoji: '🏎️', learn: '圆弧行驶、速度和循环', create: circuitRaceExample },
  { id: 'monster', title: '笑脸小怪兽', emoji: '👾', learn: '默认作品：建模 + 绘画 + 跳跃程序', create: monsterExample },
];
