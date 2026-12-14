import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Armazenamento local em SQLite.
 *
 * Guardamos apenas:
 *  - o retrato (snapshot) dos dados públicos de cada CNPJ;
 *  - quando foi atualizado;
 *  - quantas vezes foi consultado e a última consulta.
 *
 * Não guardamos IP, sessão, cookie ou qualquer identificação de quem consultou.
 */
export function openDatabase(databasePath) {
  if (databasePath !== ':memory:') {
    mkdirSync(path.dirname(databasePath), { recursive: true });
  }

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
