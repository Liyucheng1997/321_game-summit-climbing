/* 打包：先把生成器 worker 打成字符串，再和主程序一起打成单个经典脚本（双击 index.html 也能运行） */
import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const workerPlugin = {
  name: 'inline-worker',
  setup(b) {
    b.onResolve({ filter: /\?worker$/ }, a => ({ path: path.join(a.resolveDir, a.path.replace('?worker', '')), namespace: 'iw' }));
    b.onLoad({ filter: /.*/, namespace: 'iw' }, async (a) => {
      const r = await esbuild.build({ entryPoints: [a.path], bundle: true, write: false, format: 'iife', minify: true, target: 'es2022', metafile: true, absWorkingDir: root });
      return { contents: `export default ${JSON.stringify(r.outputFiles[0].text)}`, loader: 'js', watchFiles: Object.keys(r.metafile.inputs).map(f => path.join(root, f)) };
    });
  },
};
const opt = { entryPoints: [path.join(root, 'src/main.js')], bundle: true, outfile: path.join(root, 'build/summit.js'), format: 'iife', target: 'es2022', minify: !process.argv.includes('--dev'), legalComments: 'none', charset: 'utf8', plugins: [workerPlugin], logLevel: 'info' };
if (process.argv.includes('--watch')) { const c = await esbuild.context(opt); await c.watch(); } else await esbuild.build(opt);
