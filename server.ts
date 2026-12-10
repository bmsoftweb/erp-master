import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createApp } from './server/app.js';

/** Entrada para execução local (npm run dev / start). Na Vercel quem serve as rotas é api/index.ts */
const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = createApp();
  // HMR do Vite na mesma porta do app: nada de porta extra disputada com os outros projetos
  const servidor = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({ server: { middlewareMode: true, hmr: process.env.DISABLE_HMR === 'true' ? false : { server: servidor } }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  servidor.listen(PORT, '0.0.0.0', () => {
    console.log(`BM-Master rodando em http://0.0.0.0:${PORT}`);
    console.log(`MySQL: ${process.env.MYSQL_HOST} / ${process.env.MYSQL_DATABASE}`);
  });
}

startServer().catch((err) => {
  console.error('Falha crítica ao iniciar o servidor:', err);
  process.exit(1);
});
