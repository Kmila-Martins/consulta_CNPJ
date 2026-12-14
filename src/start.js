import { config } from './config.js';
import { createApp } from './create-app.js';
import { openDatabase } from './db.js';
import { createBrasilApiClient } from './brasilapi.js';
import { createCnpjService } from './service.js';
import { createOverview } from './overview.js';
import { createRateLimiter } from './rate-limit.js';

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

const server = app.listen(config.port, config.host, () => {
  const href = config.host === '0.0.0.0' ? 'localhost' : config.host;
  console.log('');
  console.log('  Consulta CNPJ');
  console.log(`  → http://${href}:${config.port}`);
  console.log(`  banco: ${config.databasePath}`);
  console.log(`  cache: ${config.cacheTtlMs / 3_600_000}h · limite: ${config.rateLimit.max}/${config.rateLimit.windowMs / 1_000}s por IP`);
  console.log('');
});

server.on('error', (error) => {
  console.error('Não foi possível iniciar o servidor:', error.message);
  db.close();
  process.exit(1);
});

let encerrando = false;

function encerrar(sinal) {
  if (encerrando) return;
  encerrando = true;

  console.log(`\n${sinal} recebido. Encerrando...`);

  server.close(() => {
    limiter.stop();
    db.close();
    process.exit(0);
  });

  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => encerrar('SIGINT'));
process.on('SIGTERM', () => encerrar('SIGTERM'));
