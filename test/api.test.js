import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/create-app.js';
import { openDatabase } from '../src/db.js';
import { createCnpjService } from '../src/service.js';
import { createOverview } from '../src/overview.js';
import { createRateLimiter } from '../src/rate-limit.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function montarApi({ rateLimitMax = 100 } = {}) {
  const db = openDatabase(':memory:');

  const client = {
    async fetchCnpj(cnpj) {
      return {
        cnpj,
        razao_social: 'Empresa Teste LTDA',
        nome_fantasia: 'Teste',
        municipio: 'São Paulo',
        uf: 'SP',
        descricao_situacao_cadastral: 'ATIVA',
      };
    },
  };

  const service = createCnpjService({
    db,
    client,
    cacheTtlMs: 60_000,
    notFoundTtlMs: 1_000,
    staleRetryMs: 1_000,
  });

  const limiter = createRateLimiter({ max: rateLimitMax, windowMs: 60_000 });

  const app = createApp({
    config: { root, env: 'test', trustProxy: false },
    service,
    overview: createOverview({ db }),
    limiter,
  });

  return { app, db, limiter };
}

async function subir(app) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  return {
    server,
    base: `http://127.0.0.1:${server.address().port}`,
  };
}

test('API responde saúde, valida, consulta, cacheia e monta a vitrine', async (t) => {
  const { app, db, limiter } = montarApi();
  const { server, base } = await subir(app);

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    limiter.stop();
    db.close();
  });

  let response = await fetch(`${base}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });

  response = await fetch(`${base}/api/cnpj/123`);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'INVALID_CNPJ');

  response = await fetch(`${base}/api/cnpj/00000000000191`);
  assert.equal(response.status, 200);

  const consulta = await response.json();
  assert.equal(consulta.cnpj, '00000000000191');
  assert.equal(consulta.cnpjFormatado, '00.000.000/0001-91');
  assert.equal(consulta.data.razao_social, 'Empresa Teste LTDA');
  assert.equal(consulta.cached, false);
  assert.equal(consulta.stale, false);

  response = await fetch(`${base}/api/cnpj/00000000000191`);
  const segunda = await response.json();
  assert.equal(segunda.cached, true);

  response = await fetch(`${base}/api/overview`);
  const vitrine = await response.json();
  assert.equal(vitrine.stats.companies, 1);
  assert.equal(vitrine.stats.lookups, 2);
  assert.equal(vitrine.recent[0].cnpj, '00000000000191');
  assert.equal(vitrine.popular[0].searchCount, 2);

  response = await fetch(`${base}/api/rota-inexistente`);
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, 'NOT_FOUND');
});

test('API aplica limite de consultas por IP', async (t) => {
  const { app, db, limiter } = montarApi({ rateLimitMax: 1 });
  const { server, base } = await subir(app);

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    limiter.stop();
    db.close();
  });

  const primeira = await fetch(`${base}/api/cnpj/00000000000191`);
  assert.equal(primeira.status, 200);

  const segunda = await fetch(`${base}/api/cnpj/00000000000191`);
  assert.equal(segunda.status, 429);
  assert.equal((await segunda.json()).error.code, 'RATE_LIMITED');
  assert.ok(Number(segunda.headers.get('retry-after')) >= 1);
});

test('404 de página entrega o HTML personalizado', async (t) => {
  const { app, db, limiter } = montarApi();
  const { server, base } = await subir(app);

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    limiter.stop();
    db.close();
  });

  const response = await fetch(`${base}/pagina-que-nao-existe`);
  assert.equal(response.status, 404);
  assert.match(await response.text(), /Página não encontrada/);
});
