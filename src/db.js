import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Banco em memória com o mesmo contrato do SQLite.
 *
 * Usado no Vercel (serverless), onde não há disco persistente nem garantia de
 * instância fixa. Mantém cache e vitrine apenas enquanto a instância estiver
 * quente, sem depender de módulo nativo nem de escrita em disco.
 */
export function createMemoryDatabase() {
  const rows = new Map();

  return {
    getCompany(cnpj) {
      return rows.get(cnpj) ?? null;
    },

    upsertCompany(cnpj, dataJson, fetchedAt) {
      const existente = rows.get(cnpj);
      rows.set(cnpj, {
        cnpj,
        data: dataJson,
        fetched_at: fetchedAt,
        search_count: existente?.search_count ?? 0,
        last_searched_at: existente?.last_searched_at ?? null,
      });
    },

    recordSearch(cnpj, at) {
      const row = rows.get(cnpj);
      if (!row) return;
      row.search_count += 1;
      row.last_searched_at = at;
    },

    recent(limit) {
      return [...rows.values()]
        .filter((row) => row.last_searched_at !== null)
        .sort((a, b) => b.last_searched_at - a.last_searched_at)
        .slice(0, limit)
        .map((row) => ({ ...row }));
    },

    popular(limit) {
      return [...rows.values()]
        .filter((row) => row.search_count > 0)
        .sort(
          (a, b) =>
            b.search_count - a.search_count ||
            (b.last_searched_at ?? 0) - (a.last_searched_at ?? 0),
        )
        .slice(0, limit)
        .map((row) => ({ ...row }));
    },

    stats() {
      let companies = 0;
      let lookups = 0;
      for (const row of rows.values()) {
        companies += 1;
        lookups += row.search_count;
      }
      return { companies, lookups };
    },

    close() {},
  };
}

/**
 * Armazenamento local.
 *
 * Com um caminho de arquivo usa SQLite (disco). Com ':memory:' usa o banco em
 * memória acima, indicado para ambientes serverless como o Vercel.
 *
 * Guardamos apenas:
 *  - o retrato (snapshot) dos dados públicos de cada CNPJ;
 *  - quando foi atualizado;
 *  - quantas vezes foi consultado e a última consulta.
 *
 * Não guardamos IP, sessão, cookie ou qualquer identificação de quem consultou.
 */
export function openDatabase(databasePath) {
  if (databasePath === ':memory:') {
    return createMemoryDatabase();
  }

  mkdirSync(path.dirname(databasePath), { recursive: true });

  const db = new DatabaseSync(databasePath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS companies (
      cnpj             TEXT PRIMARY KEY,
      data             TEXT NOT NULL,
      fetched_at       INTEGER NOT NULL,
      search_count     INTEGER NOT NULL DEFAULT 0,
      last_searched_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS companies_last_searched
      ON companies (last_searched_at DESC);

    CREATE INDEX IF NOT EXISTS companies_search_count
      ON companies (search_count DESC);
  `);

  const selectCompany = db.prepare(`
    SELECT cnpj, data, fetched_at, search_count, last_searched_at
    FROM companies
    WHERE cnpj = ?
  `);

  const upsertCompany = db.prepare(`
    INSERT INTO companies (cnpj, data, fetched_at)
    VALUES (?, ?, ?)
    ON CONFLICT (cnpj) DO UPDATE SET
      data = excluded.data,
      fetched_at = excluded.fetched_at
  `);

  const recordSearch = db.prepare(`
    UPDATE companies
    SET search_count = search_count + 1,
        last_searched_at = ?
    WHERE cnpj = ?
  `);

  const selectRecent = db.prepare(`
    SELECT cnpj, data, fetched_at, search_count, last_searched_at
    FROM companies
    WHERE last_searched_at IS NOT NULL
    ORDER BY last_searched_at DESC
    LIMIT ?
  `);

  const selectPopular = db.prepare(`
    SELECT cnpj, data, fetched_at, search_count, last_searched_at
    FROM companies
    WHERE search_count > 0
    ORDER BY search_count DESC, last_searched_at DESC
    LIMIT ?
  `);

  const selectStats = db.prepare(`
    SELECT
      COUNT(*) AS companies,
      COALESCE(SUM(search_count), 0) AS lookups
    FROM companies
  `);

  return {
    getCompany(cnpj) {
      return selectCompany.get(cnpj) ?? null;
    },

    upsertCompany(cnpj, dataJson, fetchedAt) {
      upsertCompany.run(cnpj, dataJson, fetchedAt);
    },

    recordSearch(cnpj, at) {
      recordSearch.run(at, cnpj);
    },

    recent(limit) {
      return selectRecent.all(limit);
    },

    popular(limit) {
      return selectPopular.all(limit);
    },

    stats() {
      return selectStats.get();
    },

    close() {
      db.close();
    },
  };
}
