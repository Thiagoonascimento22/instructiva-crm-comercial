import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Clara embutida no CRM: abre dentro de um <iframe> em /ia/ e fala com o servidor do CRM em /api/ia/...
// O build vai direto para public/ia/ do CRM (o build do CRM copia public/ para dist/).
const alvo = process.env.API_URL || 'http://localhost:3000';
const proxy = { '/api': alvo };

export default defineConfig({
  base: '/ia/',
  plugins: [react(), tailwindcss()],
  build: { outDir: '../public/ia', emptyOutDir: true },
  server: { proxy },
  preview: { proxy },
});
