import { tr } from '../i18n/language';
import type { SceneObject, Vec3 } from '../types/scene';
import type { EventKind, Expr, Program, Stmt } from './program';
import { EXPRESSION_ORIGINAL, LIMITS } from './program';
import { drivingLine } from './drivingLine';
import { toMatrix } from '../scene/transforms';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

/**
 * 受控执行器：逐条解释结构化指令，通过“覆盖层(overrides)”改变物体的
 * 位置、旋转、大小、颜色、表情和显示状态。场景里保存的原始数据不会被修改，
 * 所以“重置”可以完美恢复到运行前的样子。
 */

export interface Override {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  color?: string;
  visible?: boolean;
  expression?: string;
  /** 说话气泡里的文字 */
  say?: string;
}

export interface RuntimeHost {
  now(): number;
  frame(): Promise<void>;
  /** 颜色 / 表情 / 显示 变化时通知界面重绘 */
  onVisualChange(): void;
  onError(message: string): void;
  /** 找到角色身上用于显示表情的方块 id */
  findFaceBox(ownerId: string): string | undefined;
  /** 某个键是否按着（'any' 表示任意键） */
  isKeyDown?(key: string): boolean;
  /** 角色是否碰到了其他角色（targetId：只看是否碰到这个角色） */
  isTouching?(ownerId: string, targetId?: string): boolean;
  playSound?(name: string): void;
  /** “停止全部”积木被执行 */
  onStopAll?(): void;
}

class Halt extends Error {}

interface ThreadCtx {
  ownerId: string;
  gen: number;
  vars: Map<string, number>;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const easeInOut = (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export class Runtime {
  readonly overrides = new Map<string, Override>();
  active = false;
  private objects = new Map<string, SceneObject>();
  private programs = new Map<string, Program>();
  private running = new Set<string>();
  private ownerVars = new Map<string, Map<string, number>>();
  private generation = 0;
  private steps = 0;
  private sayToken = 0;
  private timerStart = 0;
  /** 程序换的舞台背景（undefined = 用作品自己的背景） */
  backdrop: string | undefined;

  constructor(private host: RuntimeHost) {}

  /** 正在运行的程序数量 */
  get threads() {
    return this.running.size;
  }

  /** 准备运行：记录物体初始状态和每个角色的程序 */
  start(objects: SceneObject[], programs: Map<string, Program>) {
    this.halt();
    this.overrides.clear();
    this.objects = new Map(objects.map((o) => [o.id, o]));
    this.programs = programs;
    this.steps = 0;
    this.timerStart = this.host.now();
    this.backdrop = undefined;
    this.active = true;
  }

  /** 停止所有程序（物体停在当前位置） */
  halt() {
    this.generation++;
    this.running.clear();
    this.programs = new Map();
    this.ownerVars.clear();
  }

  /** 停止并恢复到运行前的状态。工坊自己保存原场景，重置时可释放执行器里的引用。 */
  reset({ releaseScene = false } = {}) {
    this.halt();
    if (releaseScene) this.objects.clear();
    this.overrides.clear();
    this.backdrop = undefined;
    this.active = false;
    this.host.onVisualChange();
  }

  hasHandler(ownerId: string, event: EventKind): boolean {
    return !!this.programs.get(ownerId)?.handlers.some((h) => h.event === event);
  }

  /** 有没有角色在等这个事件（例如有没有“当按下…键”） */
  hasAnyHandler(event: EventKind): boolean {
    for (const p of this.programs.values()) if (p.handlers.some((h) => h.event === event)) return true;
    return false;
  }

  /** 沿父级查找第一个有对应事件的角色 */
  findHandlerOwner(objectId: string, event: EventKind): string | undefined {
    let cur: SceneObject | undefined = this.objects.get(objectId);
    let guard = 0;
    while (cur && guard++ < this.objects.size) {
      if (this.hasHandler(cur.id, event)) return cur.id;
      cur = cur.parentId ? this.objects.get(cur.parentId) : undefined;
    }
    return undefined;
  }

  /**
   * 触发事件。返回启动的程序数量。
   * objectId：只触发这个物体（或它所属角色）的程序；arg：按键名或消息名。
   */
  fire(event: EventKind, objectId?: string, arg?: string): number {
    if (!this.active) return 0;
    const owners = objectId
      ? [this.findHandlerOwner(objectId, event)].filter((x): x is string => !!x)
      : [...this.programs.keys()];
    let started = 0;
    for (const ownerId of owners) {
      const program = this.programs.get(ownerId);
      if (!program || !this.objects.has(ownerId)) continue;
      program.handlers.forEach((h, i) => {
        if (h.event !== event) return;
        if (event === 'key' && h.arg !== 'any' && h.arg !== arg) return;
        if (event === 'message' && h.arg !== arg) return;
        const key = `${ownerId}:${i}`;
        if (this.running.has(key)) return; // 同一段程序正在跑，不重复启动
        if (this.running.size >= LIMITS.maxThreads) return;
        this.running.add(key);
        started++;
        const gen = this.generation;
        let vars = this.ownerVars.get(ownerId);
        if (!vars) {
          vars = new Map();
          this.ownerVars.set(ownerId, vars);
        }
        this.runBody({ ownerId, gen, vars }, h.body)
          .catch((e) => {
            if (gen !== this.generation || e instanceof Halt) return;
            this.host.onError(e instanceof Error ? e.message : String(e));
            this.halt();
          })
          .finally(() => {
            if (gen === this.generation) this.running.delete(key);
          });
      });
    }
    return started;
  }

  /* --------------------------- 状态读写 --------------------------- */

  private ov(id: string): Override {
    let o = this.overrides.get(id);
    if (!o) {
      const src = this.objects.get(id);
      o = {
        position: [...(src?.position ?? [0, 0, 0])] as Vec3,
        rotation: [...(src?.rotation ?? [0, 0, 0])] as Vec3,
        scale: [...(src?.scale ?? [1, 1, 1])] as Vec3,
      };
      this.overrides.set(id, o);
    }
    return o;
  }

  /** 当前位置（不创建覆盖层） */
  positionOf(id: string): Vec3 {
    return this.overrides.get(id)?.position ?? this.objects.get(id)?.position ?? [0, 0, 0];
  }

  /** 包括程序刚刚改动、还没绘制到下一帧的父级变换。 */
  private worldMatrix(id?: string | null) {
    const matrix = new Matrix4();
    let obj = id ? this.objects.get(id) : undefined;
    for (let depth = 0; obj && depth < this.objects.size; depth++) {
      matrix.premultiply(toMatrix(this.overrides.get(obj.id) ?? obj));
      obj = obj.parentId ? this.objects.get(obj.parentId) : undefined;
    }
    return matrix;
  }

  private check(ctx: ThreadCtx) {
    if (ctx.gen !== this.generation) throw new Halt();
  }

  private async step(ctx: ThreadCtx) {
    this.check(ctx);
    if (++this.steps > LIMITS.maxSteps) {
      throw new Error(tr('程序运行的步数太多啦，已经自动停下来（检查一下有没有太多的重复？）'));
    }
    // 每 300 步让浏览器喘口气，避免卡死
    if (this.steps % 300 === 0) {
      await this.host.frame();
      this.check(ctx);
    }
  }

  private async tween(ctx: ThreadCtx, seconds: number, fn: (k: number) => void) {
    const start = this.host.now();
    const dur = Math.max(0.001, seconds) * 1000;
    for (;;) {
      await this.host.frame();
      this.check(ctx);
      const k = clamp((this.host.now() - start) / dur, 0, 1);
      fn(k);
      if (k >= 1) break;
    }
  }

  /* ----------------------------- 求值 ----------------------------- */

  evalExpr(e: Expr, ctx: ThreadCtx): number {
    switch (e.k) {
      case 'num':
        return e.v;
      case 'bool':
        return e.v ? 1 : 0;
      case 'var':
        return ctx.vars.get(e.name) ?? 0;
      case 'arith': {
        const a = this.evalExpr(e.a, ctx);
        const b = this.evalExpr(e.b, ctx);
        let r = 0;
        if (e.op === '+') r = a + b;
        else if (e.op === '-') r = a - b;
        else if (e.op === '*') r = a * b;
        else if (e.op === '/') r = b === 0 ? 0 : a / b;
        else r = Math.pow(a, b);
        return Number.isFinite(r) ? clamp(r, -1e9, 1e9) : 0;
      }
      case 'cmp': {
        const a = this.evalExpr(e.a, ctx);
        const b = this.evalExpr(e.b, ctx);
        const eq = Math.abs(a - b) < 1e-9;
        const r =
          e.op === '='
            ? eq
            : e.op === '!='
              ? !eq
              : e.op === '<'
                ? a < b
                : e.op === '<='
                  ? a <= b || eq
                  : e.op === '>'
                    ? a > b
                    : a >= b || eq;
        return r ? 1 : 0;
      }
      case 'logic': {
        const a = this.evalExpr(e.a, ctx) !== 0;
        if (e.op === 'and') return a && this.evalExpr(e.b, ctx) !== 0 ? 1 : 0;
        return a || this.evalExpr(e.b, ctx) !== 0 ? 1 : 0;
      }
      case 'not':
        return this.evalExpr(e.a, ctx) !== 0 ? 0 : 1;
      case 'keyDown':
        return this.host.isKeyDown?.(e.key) ? 1 : 0;
      case 'touching':
        return this.host.isTouching?.(ctx.ownerId, e.target) ? 1 : 0;
      case 'timer':
        return Math.round((this.host.now() - this.timerStart) / 10) / 100;
      case 'distance': {
        if (!this.objects.has(e.target)) return 0;
        const a = new Vector3().setFromMatrixPosition(this.worldMatrix(ctx.ownerId));
        const b = new Vector3().setFromMatrixPosition(this.worldMatrix(e.target));
        return Math.round(a.distanceTo(b) * 100) / 100;
      }
      case 'random': {
        let lo = Math.round(this.evalExpr(e.a, ctx));
        let hi = Math.round(this.evalExpr(e.b, ctx));
        if (lo > hi) [lo, hi] = [hi, lo];
        return Math.floor(Math.random() * (hi - lo + 1)) + lo;
      }
    }
  }

  /* ----------------------------- 执行 ----------------------------- */

  private async runBody(ctx: ThreadCtx, body: Stmt[]) {
    for (const s of body) await this.exec(ctx, s);
  }

  private async exec(ctx: ThreadCtx, s: Stmt) {
    await this.step(ctx);
    this.check(ctx);
    const id = ctx.ownerId;
    switch (s.k) {
      case 'forward': {
        const d = clamp(this.evalExpr(s.dist, ctx), -LIMITS.maxDistance, LIMITS.maxDistance);
        const o = this.ov(id);
        const yaw = (o.rotation[1] * Math.PI) / 180;
        const from = [...o.position] as Vec3;
        const to: Vec3 = [from[0] + Math.sin(yaw) * d, from[1], from[2] + Math.cos(yaw) * d];
        await this.tween(ctx, clamp(0.25 + Math.abs(d) * 0.15, 0.25, 2.5), (k) => {
          const e = easeInOut(k);
          o.position = [lerp(from[0], to[0], e), lerp(from[1], to[1], e), lerp(from[2], to[2], e)];
        });
        break;
      }
      case 'driveLap': {
        const route = this.objects.get(s.route);
        if (route?.params.kind !== 'polyline' || !route.params.closed || route.params.points.length < 3) {
          throw new Error(tr('沿路线行驶需要一条至少有三个点的闭合折线。'));
        }
        // 车的位置和朝向都相对于其父级。先把整条路线换算到同一坐标系，
        // 模板整体移动、旋转或缩放时，就不会给车重复应用外层变换。
        const matrix = this.worldMatrix(this.objects.get(id)?.parentId).invert().multiply(this.worldMatrix(route.id));
        const points = route.params.points.map(p => new Vector3(...p).applyMatrix4(matrix).toArray() as Vec3);
        const speed = clamp(this.evalExpr(s.speed, ctx), 0.5, s.terrain ? 65 : 30);
        const line = drivingLine(points, speed, route.params.speedLimits);
        if (!line) throw new Error(tr('这条折线太短，无法行驶。'));
        const start = line.length * clamp(this.evalExpr(s.start, ctx), 0, 100) / 100;
        const offset = clamp(this.evalExpr(s.offset, ctx), -5, 5);
        const o = this.ov(id);
        const [pitch, , roll] = o.rotation;
        const y = o.position[1];
        const rad = Math.PI / 180;
        const heading = new Euler(0, 0, 0, 'YXZ');
        const rotation = new Euler();
        const quaternion = new Quaternion();
        const place = (distance: number) => {
          const p = line.pose(distance, offset);
          o.position = [p.x, s.terrain ? p.y + 0.05 : y, p.z];
          if (s.terrain) {
            heading.set(p.pitch * rad, p.yaw * rad, 0);
            rotation.setFromQuaternion(quaternion.setFromEuler(heading));
            o.rotation = [rotation.x / rad, rotation.y / rad, rotation.z / rad];
          } else {
            o.rotation = [pitch, p.yaw, roll];
          }
        };
        let distance = 0;
        let last = this.host.now();
        place(start);
        while (distance < line.length) {
          await this.host.frame();
          this.check(ctx);
          const now = this.host.now();
          const dt = clamp((now - last) / 1000, 0, 0.1);
          last = now;
          distance = Math.min(line.length, distance + line.speed(start + distance) * dt);
          place(distance === line.length ? start : start + distance);
        }
        break;
      }
      case 'arc': {
        const radius = clamp(this.evalExpr(s.radius, ctx), 0.1, 50);
        const angle = clamp(this.evalExpr(s.angle, ctx), -360, 360);
        const speed = clamp(this.evalExpr(s.speed, ctx), 0.25, 30);
        if (angle === 0) break;
        const o = this.ov(id);
        const [x, y, z] = o.position;
        const [pitch, yaw, roll] = o.rotation;
        const rad = Math.PI / 180;
        const sweep = angle * rad;
        const signedRadius = radius * Math.sign(angle);
        const start = yaw * rad;
        const centerX = x + signedRadius * Math.cos(start);
        const centerZ = z - signedRadius * Math.sin(start);
        await this.tween(ctx, Math.abs(radius * sweep) / speed, (k) => {
          if (k === 1 && Math.abs(angle) === 360) {
            o.position = [x, y, z];
            o.rotation = [pitch, yaw, roll];
            return;
          }
          const heading = start + sweep * k;
          o.position = [centerX - signedRadius * Math.cos(heading), y, centerZ + signedRadius * Math.sin(heading)];
          o.rotation = [pitch, yaw + angle * k, roll];
        });
        break;
      }
      case 'tumble': {
        const dist = clamp(this.evalExpr(s.dist, ctx), -LIMITS.maxDistance, LIMITS.maxDistance);
        const height = clamp(this.evalExpr(s.height, ctx), 0, 20);
        const drop = clamp(this.evalExpr(s.drop, ctx), -LIMITS.maxDistance, LIMITS.maxDistance);
        const deg = clamp(this.evalExpr(s.deg, ctx), -3600, 3600);
        const o = this.ov(id);
        const [x, y, z] = o.position;
        const [pitch, yaw, roll] = o.rotation;
        const radians = (yaw * Math.PI) / 180;
        const dx = Math.sin(radians);
        const dz = Math.cos(radians);
        await this.tween(ctx, clamp(0.35 + Math.abs(dist) * 0.17, 0.35, 2.5), (k) => {
          const progress = height > 0 ? k : easeInOut(k);
          o.position = [
            x + dx * dist * progress,
            y - drop * progress + 4 * height * k * (1 - k),
            z + dz * dist * progress,
          ];
          o.rotation = [pitch + dz * deg * progress, yaw, roll - dx * deg * progress];
        });
        break;
      }
      case 'up': {
        const d = clamp(this.evalExpr(s.dist, ctx), -LIMITS.maxDistance, LIMITS.maxDistance);
        const o = this.ov(id);
        const y0 = o.position[1];
        await this.tween(ctx, clamp(0.25 + Math.abs(d) * 0.15, 0.25, 2.5), (k) => {
          o.position = [o.position[0], lerp(y0, y0 + d, easeInOut(k)), o.position[2]];
        });
        break;
      }
      case 'turn': {
        const deg = clamp(this.evalExpr(s.deg, ctx), -3600, 3600);
        const o = this.ov(id);
        const r0 = o.rotation[1];
        await this.tween(ctx, clamp(0.2 + (Math.abs(deg) / 360) * 0.7, 0.2, 3), (k) => {
          o.rotation = [o.rotation[0], r0 + deg * easeInOut(k), o.rotation[2]];
        });
        break;
      }
      case 'jump': {
        const h = clamp(this.evalExpr(s.height, ctx), 0, 20);
        const o = this.ov(id);
        const base = [...o.scale] as Vec3;
        const y0 = o.position[1];
        const setScale = (sx: number, sy: number) => {
          o.scale = [base[0] * sx, base[1] * sy, base[2] * sx];
        };
        // 1. 下蹲蓄力
        await this.tween(ctx, 0.12, (k) => setScale(lerp(1, 1.15, k), lerp(1, 0.8, k)));
        // 2. 腾空（抛物线），身体拉长
        const air = 0.3 + Math.sqrt(h) * 0.22;
        await this.tween(ctx, air, (k) => {
          o.position = [o.position[0], y0 + 4 * h * k * (1 - k), o.position[2]];
          const stretch = Math.sin(k * Math.PI);
          setScale(lerp(1.15, 1, Math.min(1, k * 3)) - stretch * 0.06, lerp(0.8, 1, Math.min(1, k * 3)) + stretch * 0.12);
        });
        // 3. 落地缓冲
        await this.tween(ctx, 0.16, (k) => {
          const b = Math.sin(k * Math.PI);
          setScale(1 + b * 0.12, 1 - b * 0.18);
        });
        o.position = [o.position[0], y0, o.position[2]];
        setScale(1, 1);
        break;
      }
      case 'home': {
        const src = this.objects.get(id);
        if (!src) break;
        const o = this.ov(id);
        const p0 = [...o.position] as Vec3;
        const r0 = [...o.rotation] as Vec3;
        await this.tween(ctx, 0.5, (k) => {
          const e = easeInOut(k);
          o.position = p0.map((v, i) => lerp(v, src.position[i], e)) as Vec3;
          o.rotation = r0.map((v, i) => lerp(v, src.rotation[i], e)) as Vec3;
        });
        break;
      }
      case 'wait': {
        const secs = clamp(this.evalExpr(s.secs, ctx), 0, LIMITS.maxWait);
        await this.tween(ctx, secs, () => {});
        break;
      }
      case 'color':
        this.ov(id).color = s.color;
        this.host.onVisualChange();
        break;
      case 'expression': {
        const faceId = this.host.findFaceBox(id);
        if (faceId) {
          const o = this.ov(faceId);
          o.expression = s.name === EXPRESSION_ORIGINAL ? undefined : s.name;
          this.host.onVisualChange();
        }
        break;
      }
      case 'visible':
        this.ov(id).visible = s.visible;
        this.host.onVisualChange();
        break;
      case 'size': {
        const pct = clamp(this.evalExpr(s.percent, ctx), 5, 1000) / 100;
        const src = this.objects.get(id);
        const o = this.ov(id);
        const from = [...o.scale] as Vec3;
        const target = (src?.scale ?? [1, 1, 1]).map((v) => v * pct) as Vec3;
        await this.tween(ctx, 0.3, (k) => {
          o.scale = from.map((v, i) => lerp(v, target[i], easeInOut(k))) as Vec3;
        });
        break;
      }
      case 'repeat': {
        const n = Math.floor(clamp(this.evalExpr(s.times, ctx), 0, LIMITS.maxRepeat));
        for (let i = 0; i < n; i++) {
          await this.runBody(ctx, s.body);
          await this.step(ctx);
        }
        break;
      }
      case 'forever': {
        for (;;) {
          await this.runBody(ctx, s.body);
          // 每一圈至少等一帧，保证不会卡死浏览器
          await this.host.frame();
          this.check(ctx);
        }
      }
      case 'if': {
        for (const br of s.branches) {
          if (this.evalExpr(br.cond, ctx) !== 0) {
            await this.runBody(ctx, br.body);
            return;
          }
        }
        if (s.otherwise) await this.runBody(ctx, s.otherwise);
        break;
      }
      case 'set':
        ctx.vars.set(s.name, this.evalExpr(s.value, ctx));
        break;
      case 'broadcast':
        // 广播后自己继续往下执行（和 Scratch 一样）；先让一帧，避免无限互相广播卡住
        this.fire('message', undefined, s.name);
        await this.host.frame();
        this.check(ctx);
        break;
      case 'say': {
        const o = this.ov(id);
        const token = ++this.sayToken;
        o.say = s.text || undefined;
        this.host.onVisualChange();
        if (s.secs) {
          const secs = clamp(this.evalExpr(s.secs, ctx), 0, LIMITS.maxWait);
          await this.tween(ctx, secs, () => {});
          this.check(ctx);
          // 期间没有说别的话，才把气泡收起来
          if (this.sayToken === token || o.say === s.text) {
            o.say = undefined;
            this.host.onVisualChange();
          }
        }
        break;
      }
      case 'sound':
        this.host.playSound?.(s.name);
        break;
      case 'stopAll':
        this.halt();
        this.host.onStopAll?.();
        throw new Halt();
      case 'resetTimer':
        this.timerStart = this.host.now();
        break;
      case 'backdrop':
        this.backdrop = s.name;
        this.host.onVisualChange();
        break;
      case 'change':
        ctx.vars.set(s.name, (ctx.vars.get(s.name) ?? 0) + this.evalExpr(s.delta, ctx));
        break;
    }
  }

  /** 给渲染层用：考虑父级覆盖的颜色 */
  colorFor(id: string): string | undefined {
    let cur: SceneObject | undefined = this.objects.get(id);
    let guard = 0;
    while (cur && guard++ < this.objects.size) {
      const c = this.overrides.get(cur.id)?.color;
      if (c) return c;
      cur = cur.parentId ? this.objects.get(cur.parentId) : undefined;
    }
    return undefined;
  }
}
