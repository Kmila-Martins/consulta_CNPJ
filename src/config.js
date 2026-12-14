import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function inteiro(nome, padrao, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const bruto = process.env[nome];
  if (bruto === undefined || bruto === '') return padrao;
  const valor = Number(bruto);
  if (!Number.isInteger(valor) || valor < min || valor > max) {
    throw new Error(`Variável de ambiente ${nome} inválida: "${bruto}".`);
  }
  return valor;
}

function booleano(nome, padrao) {
  const bruto = process.env[nome];
  if (bruto === undefined || bruto === '') return padrao;
  return ['1', 'true', 'sim', 'yes', 'on'].includes(bruto.toLowerCase());
}

export const config = {
  root,
  env: process.env.NODE_ENV ?? 'development',
  host: process.env.HOST ?? '0.0.0.0',
  port: inteiro('PORT', 3000, { min: 0, max: 65535 }),
  // No Vercel não há disco persistente: usa banco em memória automaticamente.
  databasePath:
    process.env.DATABASE_PATH ??
    (process.env.VERCEL ? ':memory:' : path.join(root, 'data', 'app.db')),
  cacheTtlMs: inteiro('CACHE_TTL_HOURS', 24, { min: 1, max: 720 }) * 3_600_000,
  notFoundTtlMs: inteiro('NOT_FOUND_TTL_MINUTES', 10, { min: 1, max: 1_440 }) * 60_000,
  staleRetryMs: inteiro('STALE_RETRY_MINUTES', 5, { min: 1, max: 120 }) * 60_000,
  rateLimit: {
    max: inteiro('RATE_LIMIT_MAX', 30, { min: 1, max: 1_000 }),
    windowMs: inteiro('RATE_LIMIT_WINDOW_SECONDS', 60, { min: 1, max: 3_600 }) * 1_000,
  },
  upstream: {
    baseUrl: process.env.BRASILAPI_BASE_URL ?? 'https://brasilapi.com.br',
    timeoutMs: inteiro('UPSTREAM_TIMEOUT_MS', 10_000, { min: 1_000, max: 60_000 }),
    userAgent: process.env.APP_USER_AGENT ?? 'ConsultaCNPJ/1.0',
  },
  // No Vercel a requisição chega por um proxy; confiar nele para ler o IP real.
  trustProxy: booleano('TRUST_PROXY', Boolean(process.env.VERCEL)),
};
