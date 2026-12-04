import { assetUrl } from '../util';
import type { LevelDef } from '../types';

/** 关卡专属线头贴图 / 琵琶曲装饰卡片。缺图时对应绘制直接跳过。 */
export let ROCK_IMG: HTMLImageElement | null = null;
export let FROG_IMG: HTMLImageElement | null = null;
export let MOSQUITO_IMG: HTMLImageElement | null = null;
export const PIPA_CHARS: (HTMLImageElement | undefined)[] = [];

function loadImage(path: string, onReady: (im: HTMLImageElement) => void) {
  const im = new Image();
  im.onload = () => {
    if (im.naturalWidth) onReady(im);
  };
  im.src = assetUrl('images/' + path);
}

let rockLoaded = false;
let frogLoaded = false;
let mosquitoLoaded = false;
let pipaLoaded = false;

/** 只加载当前关卡真正用到的贴图：首屏不再请求全部 9 张图。 */
export function ensureLevelAssets(L: LevelDef | null | undefined) {
  if (!L) return;
  if (L.rockHead && !rockLoaded) {
    rockLoaded = true;
    loadImage('dongnan_rock.png', (im) => (ROCK_IMG = im));
  }
  if (L.frog && !frogLoaded) {
    frogLoaded = true;
    loadImage('frog_head.png', (im) => (FROG_IMG = im));
  }
  if (L.mosquito && !mosquitoLoaded) {
    mosquitoLoaded = true;
    loadImage('mosquito_head.png', (im) => (MOSQUITO_IMG = im));
  }
  if (L.pipa && !pipaLoaded) {
    pipaLoaded = true;
    for (let i = 0; i < 6; i++) {
      const k = i;
      loadImage('pipa_char_' + k + '.png', (im) => {
        PIPA_CHARS[k] = im;
      });
    }
  }
}
