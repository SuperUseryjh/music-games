/**
 * Vite 构建后的收尾：
 * 1. 把入口 JS（含被拆出的共享 chunk）重新打成一个 IIFE，和 CSS 一起内联进 index.html。
 *    这样 Android 用 file:// 加载时不会遇到 ES Module 的跨域限制。
 * 2. 生成 manifest.json（版本 + 媒体文件列表），供 Android 端做增量缓存判断。
 */
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';

const dist = resolve('dist');
const indexPath = join(dist, 'index.html');
if (!existsSync(indexPath)) {
  console.error('dist/index.html 不存在，请先执行 vite build');
  process.exit(1);
}

let html = readFileSync(indexPath, 'utf8');

/* ---------- 1. 内联样式 ---------- */
let css = '';
for (const tag of html.match(/<link[^>]*rel="stylesheet"[^>]*>/g) || []) {
  const m = /href="([^"]+)"/.exec(tag);
  if (!m) continue;
  const file = join(dist, m[1].replace(/^\.?\//, ''));
  if (existsSync(file)) css += '\n' + readFileSync(file, 'utf8');
}
html = html.replace(/<link[^>]*rel="stylesheet"[^>]*>/g, '');
html = html.replace(/<link[^>]*rel="modulepreload"[^>]*>/g, '');

/* ---------- 2. 把入口打成 IIFE 并内联 ---------- */
const scriptMatch = /<script[^>]*type="module"[^>]*src="([^"]+)"[^>]*><\/script>/.exec(html);
if (!scriptMatch) {
  console.error('未找到入口 module 脚本');
  process.exit(1);
}
const entry = join(dist, scriptMatch[1].replace(/^\.?\//, ''));
const out = await build({
  entryPoints: [entry],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2019',
  write: false,
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
});
const js = out.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
html = html.replace(scriptMatch[0], '');

html = html.replace('</head>', `<style>${css}</style>\n</head>`);
html = html.replace('</body>', `<script>${js}</script>\n</body>`);
writeFileSync(indexPath, html, 'utf8');

/* ---------- 3. 生成版本清单 ---------- */
function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const keep = (rel) =>
  rel === 'index.html' ||
  rel.startsWith('audio/') ||
  rel.startsWith('images/') ||
  rel.startsWith('charts/');

const files = walk(dist)
  .map((p) => relative(dist, p).split('\\').join('/'))
  .filter((rel) => rel !== 'manifest.json' && keep(rel))
  .sort();

const hash = createHash('sha1');
for (const rel of files) {
  hash.update(rel + ':');
  hash.update(createHash('sha1').update(readFileSync(join(dist, rel))).digest('hex'));
  hash.update('\n');
}
const version = hash.digest('hex').slice(0, 16);

writeFileSync(
  join(dist, 'manifest.json'),
  JSON.stringify({ version, generatedAt: Date.now(), files }, null, 2),
  'utf8',
);

console.log(`index.html 已内联；清单版本 ${version}（${files.length} 个文件）`);
