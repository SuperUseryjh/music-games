import { defineConfig } from 'vite';

export default defineConfig({
  // 相对路径产物，方便直接放到静态空间的任意子目录
  base: './',
  server: { host: true },
  build: {
    target: 'es2019',
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        main: 'index.html',
        editor: 'editor.html'
      }
    }
  }
});
