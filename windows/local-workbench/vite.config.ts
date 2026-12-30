import path from 'path';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const localRequire = createRequire(path.join(process.cwd(), 'package.json'));
// WASI 的文件系统扫描在当前 Windows 环境返回空结果；改用内存内容扫描。
function localTailwindCandidates() {
  const { Scanner } = localRequire('@tailwindcss/oxide');
  const input: { content: string; extension: string }[] = [];
  function collect(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) collect(file);
      else if (/\.(tsx?|jsx?|html)$/.test(entry.name)) {
        input.push({ content: readFileSync(file, 'utf8'), extension: path.extname(file).slice(1) });
      }
    }
  }
  collect(path.resolve(__dirname, 'client/src'));
  return new Scanner({}).scanFiles(input).join(' ');
}
import { defineConfig } from '@lark-apaas/coding-preset-vite-react';

export default defineConfig({
  plugins: [{
    name: 'local-tailwind-content-scan',
    enforce: 'pre',
    load(id) {
      const file = id.split('?')[0];
      if (file.replaceAll('\\', '/').endsWith('/client/src/index.css')) {
        return `${readFileSync(file, 'utf8')}\n@source inline(${JSON.stringify(localTailwindCandidates())});\n`;
      }
    },
    handleHotUpdate(ctx) {
      if (/\.[jt]sx?$/.test(ctx.file)) {
        const css = ctx.server.moduleGraph.getModulesByFile(path.resolve(__dirname, 'client/src/index.css'));
        if (css) for (const mod of css) ctx.server.moduleGraph.invalidateModule(mod);
        ctx.server.ws.send({ type: 'full-reload' });
      }
    },
  }, {
    name: 'local-workbench-entry',
    configureServer(server) {
      // 项目保留 client/ 入口位置；本地 SPA 路由统一由 Vite 提供 HTML。
      server.middlewares.use((req, _res, next) => {
        const url = req.url?.split('?')[0] || '/';
        if (!/^\/(api|openapi|local-files)(\/|$)/.test(url) && req.method === 'GET' && (url === '/' ||
          (req.headers.accept?.includes('text/html') && !url.includes('.')))) {
          req.url = '/client/index.html';
        }
        next();
      });
    },
  }],
  server: {
    host: '127.0.0.1',
    port: 8080,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      '/openapi': 'http://127.0.0.1:3000',
      '/local-files': 'http://127.0.0.1:3000',
    },
  },
  // 固定输出到 dist/client，避免预设把 root 指到 client 后产出 dist/client/client
  build: {
    // 允许构建脚本输出到临时目录，成功后原子切换，避免在线服务出现窗口期
    outDir: process.env.WB_CLIENT_OUT_DIR
      ? path.resolve(__dirname, process.env.WB_CLIENT_OUT_DIR)
      : path.resolve(__dirname, 'dist/client'),
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'client/src'),
      '@client': path.resolve(__dirname, 'client'),
      '@shared': path.resolve(__dirname, 'shared'),
      '@lark-apaas/client-toolkit/utils/getAxiosForBackend': path.resolve(
        __dirname,
        'client/src/lib/local-http.ts',
      ),
    },
  },
});
