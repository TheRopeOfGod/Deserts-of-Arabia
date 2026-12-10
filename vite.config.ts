import { defineConfig } from 'vite';

// base './' keeps every asset URL relative so the build reloads correctly on any nested path.
export default defineConfig({
  base: './',
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 4000, rollupOptions: { input: { yard: 'index.html', review: 'review.html' } } },
  server: { port: 5173, strictPort: true },
});
