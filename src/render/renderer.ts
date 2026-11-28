import { V } from '../core/view';
import { G } from '../core/runtime';
import { gameTime } from '../core/game';
import { drawBackground } from './background';
import { drawTiles } from './tiles';
import { drawGuide, drawTrail } from './trail';
import { drawHead } from './head';
import { drawParts } from './effects';
import { drawLyrics } from './lyrics';
import { drawProof } from './proof';
import { drawPipaDeco } from './pipaDeco';
import { drawMenuScene } from './menuScene';

export function render(t: number) {
  const ctx = V.ctx;
  const p = G.world.L.p;
  const gt = G.state === 'menu' ? t : Math.max(0, gameTime() - G.world.phase);
  let pulse = Math.pow(1 - ((gt / G.world.spb) % 1), 5);
  if (!isFinite(pulse)) pulse = 0;
  ctx.save();
  if (G.shake > 0)
    ctx.translate((Math.random() - 0.5) * 10 * V.S * G.shake, (Math.random() - 0.5) * 10 * V.S * G.shake);
  drawBackground(p, t, pulse);
  if (G.state !== 'menu' && G.world.L.pipa) drawPipaDeco();
  if (G.state === 'menu') {
    drawMenuScene(p, t);
  } else {
    drawTiles(p, t, pulse);
    drawGuide(p);
    drawTrail(p);
    drawHead(p, pulse);
  }
  drawParts();
  if (G.state !== 'menu') {
    drawLyrics(t);
    drawProof(t);
  }
  ctx.restore();
}
