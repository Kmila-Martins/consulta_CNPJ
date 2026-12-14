import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db.js';
import { createCnpjService } from '../src/service.js';
import { createOverview } from '../src/overview.js';
import { AppError } from '../src/errors.js';

function criarClienteFalso() {
  const estado = { chamadas: 0, falha: null };

  return {
    estado,
    async fetchCnpj(cnpj) {
      estado.chamadas += 1;
      if (estado.falha) throw estado.falha;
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
}

test('cacheia consultas e contabiliza a vitrine', async () => {
  const db = openDatabase(':memory:');
  const cliente = criarClienteFalso();
  const service = createCnpjService({
    db,
    client: cliente,
    cacheTtlMs: 60_000,
    notFoundTtlMs: 1_000,
    staleRetryMs: 1_000,
  });

  const primeira = await service.lookup('00000000000191');
  const segunda = await service.lookup('00000000000191');

  assert.equal(primeira.cached, false);
  assert.equal(segunda.cached, true);
  assert.equal(cliente.estado.chamadas, 1);

  const overview = createOverview({ db })();
  assert.equal(overview.stats.companies, 1);
  assert.equal(overview.stats.lookups, 2);
  assert.equal(overview.recent[0].razaoSocial, 'Empresa Teste LTDA');
  assert.equal(overview.recent[0].situacao, 'ATIVA');

  db.close();
});

test('serve a última versão salva quando a fonte falha', async () => {
  const db = openDatabase(':memory:');
  const cliente = criarClienteFalso();
  let agora = 1_000_000;

  const service = createCnpjService({
    db,
    client: cliente,
    cacheTtlMs: 1_000,
    notFoundTtlMs: 1_000,
    staleRetryMs: 60_000,
    now: () => agora,
  });

  await service.lookup('00000000000191');
  agora += 5_000;
  cliente.estado.falha = new AppError('UPSTREAM_UNAVAILABLE', 'fonte fora', 502);

  const desatualizada = await service.lookup('00000000000191');
  assert.equal(desatualizada.stale, true);
  assert.equal(desatualizada.cached, true);

  const novamente = await service.lookup('00000000000191');
  assert.equal(novamente.stale, true);
  assert.equal(cliente.estado.chamadas, 2, 'não deve tentar a fonte de novo durante o cooldown');

  db.close();
});

test('cache negativo evita repetir consulta de CNPJ inexistente', async () => {
  const db = openDatabase(':memory:');
  const cliente = criarClienteFalso();
  cliente.estado.falha = new AppError('NOT_FOUND', 'não encontrado', 404);

  const service = createCnpjService({
    db,
    client: cliente,
    cacheTtlMs: 1_000,
    notFoundTtlMs: 60_000,
    staleRetryMs: 1_000,
  });

  await assert.rejects(() => service.lookup('00000000000191'), { code: 'NOT_FOUND' });
  await assert.rejects(() => service.lookup('00000000000191'), { code: 'NOT_FOUND' });
  assert.equal(cliente.estado.chamadas, 1);

  db.close();
});

test('deduplica consultas simultâneas do mesmo CNPJ', async () => {
  const db = openDatabase(':memory:');
  const cliente = criarClienteFalso();
  const service = createCnpjService({
    db,
    client: cliente,
    cacheTtlMs: 60_000,
    notFoundTtlMs: 1_000,
    staleRetryMs: 1_000,
  });

  const resultados = await Promise.all([
    service.lookup('00000000000191'),
    service.lookup('00000000000191'),
    service.lookup('00000000000191'),
  ]);

  assert.equal(cliente.estado.chamadas, 1);
  assert.equal(resultados.length, 3);
  assert.equal(resultados[0].data.razao_social, 'Empresa Teste LTDA');

  db.close();
});
