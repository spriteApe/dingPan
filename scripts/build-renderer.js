/* eslint-disable @typescript-eslint/no-var-requires */
// 渲染层打包：把 src/renderer/app.ts 及其依赖打成一个自包含 IIFE，
// 避免 file:// 下 ESM 模块解析问题。同时复制静态资源。
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const root = process.cwd();
const srcDir = path.join(root, 'src', 'renderer');
const outDir = path.join(root, 'dist', 'web');

(async () => {
  fs.mkdirSync(outDir, { recursive: true });

  await esbuild.build({
    entryPoints: [path.join(srcDir, 'app.ts')],
    bundle: true,
    format: 'iife',
    target: 'chrome120',
    outfile: path.join(outDir, 'app.js'),
    minify: false,
    sourcemap: false,
    logLevel: 'warning'
  });

  for (const name of ['index.html', 'style.css']) {
    const src = path.join(srcDir, name);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(outDir, name));
      console.log(`copied ${name}`);
    } else {
      console.warn(`missing ${src}`);
    }
  }
  console.log('renderer bundled -> dist/web/app.js');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
