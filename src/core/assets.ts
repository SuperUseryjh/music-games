import { assetUrl } from '../util';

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

export function loadAssets() {
  loadImage('dongnan_rock.png', (im) => (ROCK_IMG = im));
  loadImage('frog_head.png', (im) => (FROG_IMG = im));
  loadImage('mosquito_head.png', (im) => (MOSQUITO_IMG = im));
  for (let i = 0; i < 6; i++) {
    const k = i;
    loadImage('pipa_char_' + k + '.png', (im) => {
      PIPA_CHARS[k] = im;
    });
  }
}
