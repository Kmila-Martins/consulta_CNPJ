import { AppError } from './errors.js';

/**
 * Regras de consulta:
 *
 *  1. empresa em cache e "fresca" -> responde na hora;
 *  2. consulta simultânea do mesmo CNPJ -> uma única chamada à BrasilAPI;
 *  3. fonte fora do ar -> serve a última versão salva e avisa que está desatualizada;
 *  4. CNPJ inexistente -> cache negativo curto para não martelar a fonte;
 *  5. toda consulta bem-sucedida incrementa o contador público.
 */
export function createCnpjService({
  db,
  client,
  cacheTtlMs,
  notFoundTtlMs,
  staleRetryMs,
  now = Date.now,
}) {
  const inFlight = new Map();
  const notFoundCache = new Map();
  const staleRetryAt = new Map();

  function toResult(row, { cached, stale }) {
    return {
      data: JSON.parse(row.data),
      cached,
      stale,
      fetchedAt: new Date(row.fetched_at).toISOString(),
    };
  }

  function prune(map, maxSize = 5_000) {
    if (map.size <= maxSize) return;
    const at = now();
    for (const [key, value] of map) {
      if (value <= at) map.delete(key);
    }
  }

  async function fetchAndStore(cnpj) {
    const data = await client.fetchCnpj(cnpj);
    const fetchedAt = now();

    db.upsertCompany(cnpj, JSON.stringify(data), fetchedAt);
    db.recordSearch(cnpj, fetchedAt);

    notFoundCache.delete(cnpj);
    staleRetryAt.delete(cnpj);

    return {
      data,
      cached: false,
      stale: false,
      fetchedAt: new Date(fetchedAt).toISOString(),
    };
  }

  return {
    async lookup(cnpj) {
      const at = now();

      const notFoundUntil = notFoundCache.get(cnpj);
      if (notFoundUntil && notFoundUntil > at) {
        throw new AppError('NOT_FOUND', 'CNPJ não encontrado na base da Receita Federal.', 404);
      }

      const row = db.getCompany(cnpj);

      if (row && at - row.fetched_at < cacheTtlMs) {
        db.recordSearch(cnpj, at);
        return toResult(row, { cached: true, stale: false });
      }

      if (inFlight.has(cnpj)) {
        return inFlight.get(cnpj);
      }

      const retryAt = staleRetryAt.get(cnpj);
      if (row && retryAt && retryAt > at) {
        db.recordSearch(cnpj, at);
        return toResult(row, { cached: true, stale: true });
      }

      const promise = (async () => {
        try {
          return await fetchAndStore(cnpj);
        } catch (error) {
          if (error.code === 'NOT_FOUND') {
            notFoundCache.set(cnpj, now() + notFoundTtlMs);
            prune(notFoundCache);
          }

          const upstreamFailure = [
            'UPSTREAM_UNAVAILABLE',
            'UPSTREAM_TIMEOUT',
            'UPSTREAM_BUSY',
            'UPSTREAM_INVALID',
          ].includes(error.code);

          if (row && upstreamFailure) {
            staleRetryAt.set(cnpj, now() + staleRetryMs);
            prune(staleRetryAt);
            db.recordSearch(cnpj, now());
            return toResult(row, { cached: true, stale: true });
          }

          throw error;
        }
      })().finally(() => inFlight.delete(cnpj));

      inFlight.set(cnpj, promise);
      return promise;
    },
  };
}
