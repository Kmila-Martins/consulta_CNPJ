import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createMemoryDatabase, openDatabase } from '../src/db.js';

test('banco em memória mantém o mesmo contrato do SQLite', () => {
  const db = createMemoryDatabase();

  db.upsertCompany('00000000000191', JSON.stringify({ cnpj: '00000000000191' }), 1_000);
  db.recordSearch('00000000000191', 2_000);
  db.recordSearch('00000000000191', 3_000);

  const row = db.getCompany('00000000000191');
  assert.equal(row.search_count, 2);
  assert.equal(row.last_searched_at, 3_000);

  db.upsertCompany('00000000000191', JSON.stringify({ cnpj: '00000000000191', atualizado: true }), 4_000);
  const atualizado = db.getCompany('00000000000191');
  assert.equal(atualizado.fetched_at, 4_000);
  assert.equal(atualizado.search_count, 2, 'atualizar não pode zerar o contador');

  db.upsertCompany('33000167000101', JSON.stringify({ cnpj: '33000167000101' }), 5_000);
  db.recordSearch('33000167000101', 6_000);

  const stats = db.stats();
  assert.deepEqual(stats, { companies: 2, lookups: 3 });

  assert.equal(db.recent(1)[0].cnpj, '33000167000101');
  assert.equal(db.popular(1)[0].search_count, 2);

  assert.equal(db.getCompany('99999999999999'), null);
  db.close();
});

test('SQLite em arquivo persiste e atualiza contadores', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'consulta-cnpj-'));
  const file = path.join(dir, 'teste.db');

  try {
    const db = openDatabase(file);

    db.upsertCompany('00000000000191', JSON.stringify({ cnpj: '00000000000191' }), 1_000);
    db.recordSearch('00000000000191', 2_000);
    db.recordSearch('00000000000191', 3_000);

    const stats = db.stats();
    assert.equal(stats.companies, 1);
    assert.equal(stats.lookups, 2);
    assert.equal(db.getCompany('00000000000191').last_searched_at, 3_000);

    db.close();
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    } catch {
      // No Windows o arquivo do SQLite pode continuar preso por alguns instantes
      // após o close; a limpeza é só higiene do teste, não afeta o resultado.
    }
  }
});
