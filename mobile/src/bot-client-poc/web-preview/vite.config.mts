// A browser preview of PodChat on the in-memory host, through react-native-web. It is for UI review
// and headless screenshots only; the app itself builds with Metro. Ports and output are explicit:
//   POD_PREVIEW_PORT=5317 node_modules/.bin/vite --config src/bot-client-poc/web-preview/vite.config.mts
//   POD_PREVIEW_OUT=/tmp/pod-preview node_modules/.bin/vite build --config src/bot-client-poc/web-preview/vite.config.mts
import { join } from 'node:path'
import { defineConfig } from 'vite'

const here = import.meta.dirname
const mobile = join(here, '..', '..', '..')
const repo = join(mobile, '..')
const port = Number(process.env.POD_PREVIEW_PORT)
const outDir = process.env.POD_PREVIEW_OUT
// The shared sources' tsconfig extends desktop packages mobile/ doesn't install; transform without it,
// as mobile/vitest.config.ts does.
const oxcWithoutTsconfig = { tsconfig: false } as never

export default defineConfig(({ command }) => {
  if (command === 'serve' && (!Number.isInteger(port) || port <= 0)) {
    throw new Error('Set POD_PREVIEW_PORT to a free port; the preview never picks one on its own.')
  }
  if (command === 'build' && !outDir) {
    throw new Error('Set POD_PREVIEW_OUT to a folder outside the repository.')
  }
  return {
    root: here,
    oxc: oxcWithoutTsconfig,
    resolve: {
      alias: [
        { find: /^react-native$/, replacement: 'react-native-web' },
        // PodChat's four SVG elements, drawn by the browser itself (see the shim's note).
        {
          find: /^react-native-svg$/,
          replacement: join(here, 'react-native-svg-preview-shim.tsx')
        },
        // The shared desktop sources resolve packages from mobile/, as mobile/tsconfig.json maps them.
        { find: /^zod$/, replacement: join(mobile, 'node_modules', 'zod') }
      ],
      extensions: ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.mjs', '.js', '.jsx', '.json']
    },
    define: {
      // react-native-web's Animated stops a running animation through `global`, as Metro provides it.
      global: 'globalThis',
      __DEV__: 'true',
      'process.env.NODE_ENV': JSON.stringify('development'),
      'process.env.EXPO_PUBLIC_ORCA_POD_CHAT': JSON.stringify('')
    },
    optimizeDeps: {
      include: ['react-native-web', 'react-dom/client'],
      // Plain ES modules whose worker loads its own WebAssembly; served as they are.
      exclude: ['chibi-runtime'],
      rolldownOptions: { tsconfig: false }
    },
    server: {
      host: '127.0.0.1',
      port,
      strictPort: true,
      fs: { allow: [repo] }
    },
    preview: { host: '127.0.0.1', port, strictPort: true },
    build: { outDir, emptyOutDir: true, sourcemap: true, rolldownOptions: { tsconfig: false } },
    logLevel: 'info'
  }
})
