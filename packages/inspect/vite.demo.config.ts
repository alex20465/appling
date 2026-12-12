import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import config from './vite.config.js';

// The browser only demo served by the landing site at /inspect/: the same client with the server calls answered in the page
export default mergeConfig(config, defineConfig({
    base: '/inspect/',
    resolve: { alias: [{ find: /^.*\/host\/api\.js$/, replacement: fileURLToPath(new URL('src/demo/api.ts', import.meta.url)) }] },
    build: {
        outDir: '../../dist/demo',
        rollupOptions: { input: [fileURLToPath(new URL('src/client/index.html', import.meta.url)), fileURLToPath(new URL('src/client/stories.html', import.meta.url))] }
    }
}));
