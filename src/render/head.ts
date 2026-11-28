import { TAU, clamp } from '../util';
import type { Palette } from '../types';
import { V, project } from '../core/view';
import { G } from '../core/runtime';
import { FROG_IMG, MOSQUITO_IMG, ROCK_IMG } from '../core/assets';
import { diamond } from './shapes';

/** 线头：普通关卡是发光菱形，第四 / 六 / 九关用专属贴图。 */
export function drawHead(p: Palette, pulse: number) {
  const ctx = V.ctx;
  const S = V.S;
  let drop = 0;
  let scale = 1;
  if (G.state === 'dying') {
    drop = G.dieT * G.dieT * 260 * S;
    scale = clamp(1 - G.dieT * 0.55, 0.3, 1);
  }
  const pr = project(G.vhead.x, G.vhead.z, G.vhead.lift);
  pr.y += drop;

  const rock = G.world.L.rockHead && ROCK_IMG && ROCK_IMG.complete && ROCK_IMG.naturalWidth ? ROCK_IMG : null;
  if (rock) {
    const w = 52 * S * scale * (1 + 0.05 * pulse);
    const hh = (w * rock.naturalHeight) / rock.naturalWidth;
    ctx.save();
    ctx.translate(pr.x, pr.y);
    ctx.fillStyle = 'rgba(0,0,0,.38)';
    ctx.beginPath();
    ctx.ellipse(0, -hh * 0.03, w * 0.42, hh * 0.1, 0, 0, TAU);
    ctx.fill();
    ctx.shadowColor = p.glow;
    ctx.shadowBlur = 10 * S + 4 * S * pulse;
    ctx.drawImage(rock, -w / 2, -hh * 0.9, w, hh);
    ctx.restore();
    return;
  }

  if (G.world.L.frog && FROG_IMG && FROG_IMG.complete && FROG_IMG.naturalWidth) {
    const w = 46 * S * scale * (1 + 0.05 * pulse);
    const hh = (w * FROG_IMG.naturalHeight) / FROG_IMG.naturalWidth;
    ctx.save();
    ctx.translate(pr.x, pr.y);
    ctx.fillStyle = 'rgba(0,0,0,.34)';
    ctx.beginPath();
    ctx.ellipse(0, hh * 0.24, w * 0.32, hh * 0.09, 0, 0, TAU);
    ctx.fill();
    ctx.shadowColor = p.glow;
    ctx.shadowBlur = 12 * S + 5 * S * pulse;
    ctx.drawImage(FROG_IMG, -w / 2, -hh * 0.78, w, hh);
    ctx.restore();
    return;
  }

  if (G.world.L.mosquito && MOSQUITO_IMG && MOSQUITO_IMG.complete && MOSQUITO_IMG.naturalWidth) {
    const w = 60 * S * scale * (1 + 0.05 * pulse);
    const hh = (w * MOSQUITO_IMG.naturalHeight) / MOSQUITO_IMG.naturalWidth;
    ctx.save();
    ctx.translate(pr.x, pr.y);
    ctx.fillStyle = 'rgba(0,0,0,.34)';
    ctx.beginPath();
    ctx.ellipse(0, hh * 0.22, w * 0.3, hh * 0.08, 0, 0, TAU);
    ctx.fill();
    ctx.shadowColor = p.glow;
    ctx.shadowBlur = 12 * S + 5 * S * pulse;
    ctx.drawImage(MOSQUITO_IMG, -w / 2, -hh * 0.82, w, hh);
    ctx.restore();
    return;
  }

  const r = 10 * S * scale;
  ctx.save();
  ctx.translate(pr.x, pr.y);
  ctx.scale(scale, scale);
  ctx.shadowColor = p.glow;
  ctx.shadowBlur = 26 * S + 10 * S * pulse;
  ctx.fillStyle = p.line;
  diamond(0, 0, r * 2, r * 1.25);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = p.glow;
  ctx.globalAlpha = 0.65;
  diamond(0, -r * 0.32, r * 1.25, r * 0.8);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#fff';
  diamond(0, -r * 0.55, r * 0.6, r * 0.4);
  ctx.fill();
  if (G.world.L.frog) {
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#0b2415';
    ctx.beginPath();
    ctx.arc(-r * 0.52, -r * 0.6, r * 0.32, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.52, -r * 0.6, r * 0.32, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#eaffd8';
    ctx.beginPath();
    ctx.arc(-r * 0.52, -r * 0.66, r * 0.12, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.52, -r * 0.66, r * 0.12, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}
