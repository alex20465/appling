import { fileURLToPath } from 'node:url';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
    root: 'src/client',
    publicDir: '../../public',
    // the pages are the files of src/client/routes; the plugin writes their tree and must stand before react()
    plugins: [
        tanstackRouter({ target: 'react', routesDirectory: fileURLToPath(new URL('src/client/routes', import.meta.url)), generatedRouteTree: fileURLToPath(new URL('src/client/routeTree.gen.ts', import.meta.url)), semicolons: true }),
        react()
    ],
    build: { outDir: '../../dist/client', emptyOutDir: true }
});
