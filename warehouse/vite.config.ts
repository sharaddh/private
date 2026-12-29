import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API_URL = process.env.VITE_API_URL || '';

const proxy: Record<string, unknown> = {};
if (API_URL) {
  proxy['/api'] = {
    target: API_URL,
    changeOrigin: true,
    secure: false,
    configure(proxyInstance) {
      proxyInstance.on('error', (err: Error, req, res) => {
        if ((err as any).code === 'ECONNREFUSED' || (err as any).code === 'ECONNRESET') {
          if (typeof res?.writeHead === 'function') {
            res.writeHead(502, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Backend unavailable' }));
          }
          return;
        }
        console.error('Proxy error:', err.message);
      });
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: process.env.VITE_BASE || (command === 'build' ? '/warehouse/' : '/'),
  server: {
    port: 5174,
    host: true,
    proxy,
  },
  build: {
    target: 'es2020',
    minify: 'esbuild',
    cssCodeSplit: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-ui': ['lucide-react'],
        },
        chunkFileNames: 'assets/js/[name]-[hash].js',
        entryFileNames: 'assets/js/[name]-[hash].js',
        assetFileNames: 'assets/[ext]/[name]-[hash].[ext]',
        compact: true,
      },
    },
    chunkSizeWarningLimit: 500,
    cssMinify: 'esbuild',
    minifyIdentifiers: true,
    minifySyntax: true,
    minifyWhitespace: true,
    reportCompressedSize: true,
  },
  optimizeDeps: {
    include: ['react', 'react-dom', 'react-router-dom', 'lucide-react'],
  },
}));
