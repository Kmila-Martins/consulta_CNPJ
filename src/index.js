import { config } from './config.js';
import { createApp } from './create-app.js';
// O Vercel descobre o entrypoint procurando um import de "express" neste
// arquivo. O app é montado em create-app.js; este import é exigido pela
// detecção da plataforma.
import express from 'express';
import { openDatabase } from './db.js';
import { createBrasilApiClient } from './brasilapi.js';
import { createCnpjService } from './service.js';
import { createOverview } from './overview.js';
import { createRateLimiter } from './rate-limit.js';

/**
 * Entrada do Vercel.
 *
 * O Vercel detecta este arquivo (src/index.js), executa o app Express como uma
 * única função serverless e serve public/** pelo CDN. No serverless não há disco
 * persistente, então config.js usa automaticamente um banco em memória.
 *
 * Para rodar localmente ou em Docker, o ponto de entrada é src/start.js.
 */
const db = openDatabase(config.databasePath);
const client = createBrasilApiClient(config.upstream);
const service = createCnpjService({
  db,
  client,
  cacheTtlMs: config.cacheTtlMs,
  notFoundTtlMs: config.notFoundTtlMs,
  staleRetryMs: config.staleRetryMs,
});
const overview = createOverview({ db });
const limiter = createRateLimiter(config.rateLimit);

const app = createApp({ config, service, overview, limiter });

export default app;
