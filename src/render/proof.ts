import { nowSec } from '../util';
import { V } from '../core/view';
import { G } from '../core/runtime';

export interface ProofGlyph {
  t: 'g';
  ch: string;
  x: number;
  y: number;
  fs: number;
  it: boolean;
  w: number;
  asc: number;
  desc: number;
  left: number;
  right: number;
  unknown?: boolean;
}

export interface ProofBar {
  t: 'r';
  x: number;
  y: number;
  w: number;
  fs: number;
  asc: number;
  desc: number;
  unknown?: boolean;
}

export type ProofOp = ProofGlyph | ProofBar;

export interface ProofCard {
  src: string[];
  side: number;
  step: number;
  t0: number;
  ops?: ProofOp[];
  fs?: number;
  mn?: number;
  mx?: number;
  tw?: number;
  h?: number;
}

export interface ProofLog {
  step: number;
  side: number;
}

const LTX_SYM: Record<string, string> = {
  infty: '∞',
  le: '≤',
  ge: '≥',
  times: '×',
  cdot: '·',
  in: '∈',
  notin: '∉',
  Rightarrow: '⇒',
  ldots: '…',
  cdots: '…',
  dots: '…',
  therefore: '∴',
  varnothing: '∅',
  cap: '∩',
  forall: '∀',
  ell: 'ℓ'
};

function ltxFont(fs: number, it: boolean) {
  return (
    (it ? 'italic ' : '') +
    Math.round(fs) +
    'px "Cambria Math","Times New Roman",' +
    '"PingFang SC","Microsoft YaHei",serif'
  );
}

function ltxAtom(ops: ProofOp[], ch: string, x: number, y: number, fs: number, it: boolean) {
  const ctx = V.ctx;
  ctx.font = ltxFont(fs, it);
  const m = ctx.measureText(ch);
  const w = m.width;
  const asc = m.actualBoundingBoxAscent || fs * 0.75;
  const desc = m.actualBoundingBoxDescent || fs * 0.22;
  /* 斜体 p/q 的降部会向右下斜出 advance width，左侧也可能有 overhang；
     Write 动画的逐字裁切必须按真实墨迹边界，不能只按 advance width。 */
  const left = typeof m.actualBoundingBoxLeft === 'number' ? m.actualBoundingBoxLeft : 0;
  const right = typeof m.actualBoundingBoxRight === 'number' ? m.actualBoundingBoxRight : w;
  ops.push({ t: 'g', ch, x, y, fs, it: !!it, w, asc, desc, left, right });
  return w;
}

function ltxBounds(ops: ProofOp[]) {
  let mn = 1e9;
  let mx = -1e9;
  let top = 1e9;
  let bot = -1e9;
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    const a = o.asc || 0;
    const d = o.desc || 0;
    mn = Math.min(mn, o.x);
    mx = Math.max(mx, o.x + (o.w || 0));
    top = Math.min(top, o.y - a);
    bot = Math.max(bot, o.y + d);
  }
  if (!ops.length) return { mn: 0, mx: 0, top: 0, bot: 0, w: 0, h: 0 };
  return { mn, mx, top, bot, w: mx - mn, h: bot - top };
}

function ltxShift(ops: ProofOp[], dx: number, dy: number) {
  for (let i = 0; i < ops.length; i++) {
    ops[i].x += dx;
    ops[i].y += dy;
  }
}

function ltxGroup(src: string, i: number): [string, number] {
  if (i >= src.length) return ['', i];
  const c = src.charAt(i);
  if (c === '{') {
    let d = 1;
    let j = i + 1;
    let s = '';
    while (j < src.length && d > 0) {
      const q = src.charAt(j);
      if (q === '{') d++;
      else if (q === '}') {
        d--;
        if (!d) {
          j++;
          break;
        }
      }
      if (d) s += q;
      j++;
    }
    return [s, j];
  }
  if (c === '\\') {
    if (i + 1 < src.length && !/[a-zA-Z]/.test(src.charAt(i + 1))) return [src.substring(i, i + 2), i + 2];
    let k = i + 1;
    while (k < src.length && /[a-zA-Z]/.test(src.charAt(k))) k++;
    return [src.substring(i, k), k];
  }
  return [c, i + 1];
}

function ltxLayout(src: string, ox: number, oy: number, fs: number, ops: ProofOp[]): number {
  let i = 0;
  let cx = ox;
  let k: number;
  while (i < src.length) {
    const c = src.charAt(i);
    if (c === '\\') {
      const g = ltxGroup(src, i);
      const cmd = g[0].substring(1);
      i = g[1];
      if (cmd === 'frac') {
        const a = ltxGroup(src, i);
        i = a[1];
        const b = ltxGroup(src, i);
        i = b[1];
        const oa: ProofOp[] = [];
        const ob: ProofOp[] = [];
        ltxLayout(a[0], 0, 0, fs * 0.8, oa);
        ltxLayout(b[0], 0, 0, fs * 0.8, ob);
        const ba = ltxBounds(oa);
        const bb = ltxBounds(ob);
        const w = Math.max(ba.w, bb.w) + fs * 0.3;
        const barY = oy - fs * 0.2;
        const gap = fs * 0.16;
        const half = fs * 0.04;
        ltxShift(oa, cx + (w - ba.w) / 2 - ba.mn, barY - gap - half - ba.bot);
        ltxShift(ob, cx + (w - bb.w) / 2 - bb.mn, barY + gap + half - bb.top);
        for (k = 0; k < oa.length; k++) ops.push(oa[k]);
        ops.push({ t: 'r', x: cx + fs * 0.12, y: barY, w: w - fs * 0.24, fs, asc: 0, desc: 0 });
        for (k = 0; k < ob.length; k++) ops.push(ob[k]);
        cx += w;
        continue;
      }
      if (cmd === 'sum' || cmd === 'prod') {
        const sym = cmd === 'sum' ? '∑' : '∏';
        const sw = ltxAtom(ops, sym, cx, oy, fs * 1.32, false);
        const big = ops[ops.length - 1];
        let lo: string | null = null;
        let hi: string | null = null;
        while (i < src.length && (src.charAt(i) === '_' || src.charAt(i) === '^')) {
          const wch = src.charAt(i);
          const gg = ltxGroup(src, i + 1);
          i = gg[1];
          if (wch === '_') lo = gg[0];
          else hi = gg[0];
        }
        const top = big.y - big.asc;
        const bot = big.y + big.desc;
        let mx = sw;
        if (hi) {
          const ho: ProofOp[] = [];
          ltxLayout(hi, 0, 0, fs * 0.58, ho);
          const hb = ltxBounds(ho);
          ltxShift(ho, cx + (sw - hb.w) / 2 - hb.mn, top - fs * 0.1 - hb.bot);
          for (k = 0; k < ho.length; k++) ops.push(ho[k]);
          mx = Math.max(mx, hb.w);
        }
        if (lo) {
          const loo: ProofOp[] = [];
          ltxLayout(lo, 0, 0, fs * 0.58, loo);
          const lb = ltxBounds(loo);
          ltxShift(loo, cx + (sw - lb.w) / 2 - lb.mn, bot + fs * 0.1 - lb.top);
          for (k = 0; k < loo.length; k++) ops.push(loo[k]);
          mx = Math.max(mx, lb.w);
        }
        cx += mx;
        continue;
      }
      if (cmd === 'text' || cmd === 'mathbb') {
        const tg = ltxGroup(src, i);
        i = tg[1];
        const val = tg[0];
        if (cmd === 'mathbb') {
          const mm: Record<string, string> = { Q: 'ℚ', Z: 'ℤ', N: 'ℕ', R: 'ℝ' };
          cx += ltxAtom(ops, mm[val] || val, cx, oy, fs, false);
        } else {
          for (k = 0; k < val.length; k++) cx += ltxAtom(ops, val.charAt(k), cx, oy, fs * 0.86, false);
        }
        continue;
      }
      if (cmd === 'left' || cmd === 'right') {
        if (i < src.length) {
          cx += ltxAtom(ops, src.charAt(i), cx, oy, fs, false);
          i++;
        }
        continue;
      }
      if (cmd === 'quad') {
        cx += fs * 0.8;
        continue;
      }
      if (cmd === ',' || cmd === ';' || cmd === '!' || cmd === ' ') {
        cx += fs * 0.16;
        continue;
      }
      if (LTX_SYM[cmd]) {
        cx += ltxAtom(ops, LTX_SYM[cmd], cx, oy, fs, false);
        continue;
      }
      const uw = ltxAtom(ops, cmd, cx, oy, fs, true);
      (ops[ops.length - 1] as ProofGlyph).unknown = true;
      cx += uw;
      continue;
    }
    if (c === '^' || c === '_') {
      const e = ltxGroup(src, i + 1);
      i = e[1];
      const sub: ProofOp[] = [];
      ltxLayout(e[0], 0, 0, fs * 0.68, sub);
      const sb = ltxBounds(sub);
      const dy = c === '^' ? oy - fs * 0.12 - sb.bot : oy + fs * 0.12 - sb.top;
      ltxShift(sub, cx - sb.mn, dy);
      for (k = 0; k < sub.length; k++) ops.push(sub[k]);
      cx += sb.w * 0.96;
      continue;
    }
    if (c === '{') {
      const gr = ltxGroup(src, i);
      i = gr[1];
      const so: ProofOp[] = [];
      ltxLayout(gr[0], 0, 0, fs, so);
      const sb2 = ltxBounds(so);
      ltxShift(so, cx - sb2.mn, oy);
      for (k = 0; k < so.length; k++) ops.push(so[k]);
      cx += sb2.w;
      continue;
    }
    if (c === '$') {
      i++;
      continue;
    }
    cx += ltxAtom(ops, c, cx, oy, fs, /[a-zA-Z]/.test(c));
    i++;
  }
  return cx - ox;
}

export interface LatexBlock {
  ops: ProofOp[];
  mn: number;
  mx: number;
  w: number;
  h: number;
  overlap: number;
  collide: number;
  unknown: number;
  bars: number;
}

export function ltxBlock(src: string[], fs: number): LatexBlock {
  const ops: ProofOp[] = [];
  let y = 0;
  const gap = fs * 0.55;
  const lines: { top: number; bot: number }[] = [];
  for (let i = 0; i < src.length; i++) {
    const lo: ProofOp[] = [];
    ltxLayout(src[i], 0, 0, fs, lo);
    const b = ltxBounds(lo);
    ltxShift(lo, 0, y - b.top);
    for (let j = 0; j < lo.length; j++) ops.push(lo[j]);
    lines.push({ top: y, bot: y + b.h });
    y += b.h + gap;
  }
  const bb = ltxBounds(ops);
  let overlap = 0;
  for (let i = 1; i < lines.length; i++) if (lines[i].top < lines[i - 1].bot - 0.5) overlap++;
  let collide = 0;
  let unknown = 0;
  let bars = 0;
  for (let k = 0; k < ops.length; k++) {
    const o = ops[k];
    if (o.unknown) unknown++;
    if (o.t !== 'r') continue;
    bars++;
    const half = o.fs * 0.04;
    for (let q = 0; q < ops.length; q++) {
      const g = ops[q];
      if (g.t !== 'g') continue;
      const ga = g.asc || g.fs * 0.75;
      const gd = g.desc || g.fs * 0.22;
      if (g.x < o.x + o.w && g.x + g.w > o.x && g.y - ga < o.y + half && g.y + gd > o.y - half) collide++;
    }
  }
  return {
    ops,
    mn: bb.mn,
    mx: bb.mx,
    w: Math.max(1, bb.w),
    h: Math.max(1, bb.h),
    overlap,
    collide,
    unknown,
    bars
  };
}

/** 逐字揭示的裁切框：左缘从字形真实墨迹开始，宽度按 pr 推进。绘制与排版自检共用。 */
export function glyphClip(op: ProofOp, scale: number, pr: number) {
  const ofs = op.fs * scale;
  const l = (('left' in op && op.left) || 0) * scale;
  const r = (('right' in op && op.right != null ? op.right : op.w) as number) * scale;
  const pad = 2 + ofs * 0.06;
  return { dx: -l - pad, w: (l + r + pad * 2) * pr, up: ofs * 2.0, down: ofs * 2.0 };
}

export function spawnProof(step: number, src: string[] | undefined) {
  if (!src) return;
  const side = step % 2 === 0 ? 1 : -1; /* 左 / 右交替，各 13 步 */
  G.proofCards.push({
    src: typeof src === 'string' ? [src] : src,
    side,
    step,
    t0: G.frameT || nowSec()
  });
  G.proofLog.push({ step, side });
  if (G.proofCards.length > 3) G.proofCards.shift();
}

/* Manim 风格 Write：atom 按生成顺序从左到右逐笔揭示，先描边后填充。
   文字写在屏幕左右两侧的大块空白处，每侧最多占 42% 宽，按真实行高自适应缩放。 */
export function drawProof(t: number) {
  if (!G.proofCards.length) return;
  const ctx = V.ctx;
  const { W, H } = V;
  const WRITE = 1.1;
  const HOLD = 3.5;
  const FADE = 0.6;
  const LIFE = WRITE + HOLD + FADE;
  const keep: ProofCard[] = [];
  const p = G.world.L.p;
  const fs = Math.max(20, Math.min(44, W * 0.045));
  const margin = W * 0.035;
  const sideW = W * 0.42;

  for (let i = 0; i < G.proofCards.length; i++) {
    const d = G.proofCards[i];
    const age = t - d.t0;
    if (age >= LIFE) continue;
    keep.push(d);
    if (age < 0) continue;
    if (!d.ops || d.fs !== fs) {
      const B = ltxBlock(d.src, fs);
      d.ops = B.ops;
      d.fs = fs;
      d.mn = B.mn;
      d.mx = B.mx;
      d.tw = B.w;
      d.h = B.h;
    }
    const scale = Math.min(1, sideW / d.tw!, (H * 0.34) / d.h!);
    const x0 = d.side > 0 ? margin - d.mn! * scale : W - margin - d.mx! * scale;
    let y0 = H * 0.7 - (d.h! * scale) / 2;
    y0 = Math.min(y0, H * 0.9 - d.h! * scale);
    y0 = Math.max(y0, H * 0.1);
    const a = age > WRITE + HOLD ? 1 - (age - WRITE - HOLD) / FADE : 1;
    const N = d.ops!.length;
    ctx.save();
    ctx.globalAlpha = Math.max(0, a);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    for (let k = 0; k < N; k++) {
      const op = d.ops![k];
      const ofs = op.fs * scale;
      let pr = (age - (k / N) * WRITE) / 0.2;
      if (pr <= 0) continue;
      if (pr > 1) pr = 1;
      const ox = x0 + op.x * scale;
      const oy = y0 + op.y * scale;
      ctx.save();
      const cl = glyphClip(op, scale, pr);
      ctx.beginPath();
      ctx.rect(ox + cl.dx, oy - cl.up, cl.w, cl.up + cl.down);
      ctx.clip();
      if (op.t === 'r') {
        ctx.strokeStyle = '#f4fff0';
        ctx.lineWidth = Math.max(1, ofs * 0.055);
        ctx.beginPath();
        ctx.moveTo(x0 + op.x * scale, oy);
        ctx.lineTo(x0 + (op.x + op.w) * scale, oy);
        ctx.stroke();
      } else {
        ctx.font = ltxFont(ofs, op.it);
        if (pr < 1) {
          ctx.strokeStyle = p.ac;
          ctx.lineWidth = Math.max(1, ofs * 0.05);
          ctx.strokeText(op.ch, ox, oy);
        }
        ctx.fillStyle = '#f4fff0';
        ctx.fillText(op.ch, ox, oy);
      }
      ctx.restore();
    }
    ctx.restore();
  }
  G.proofCards = keep;
}
