import path from 'node:path';
import express from 'express';
import { AppError } from './errors.js';
import { formatCnpj, isValidCnpj, onlyDigits } from './cnpj.js';

const CNPJ_INPUT = /^[\d.\-/\s]+$/;

export function createApp({ config, service, overview, limiter }) {
  const app = express();
  const publicDir = path.join(config.root, 'public');

  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  // Cabeçalhos de segurança. A página não usa nada externo, então o CSP pode ser rígido.
  app.use((req, res, next) => {
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src 'self'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        "object-src 'none'",
      ].join('; '),
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

    if (config.env === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    next();
  });

  app.get('/api/health', (req, res) => {
    try {
      overview(1);
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'error' });
    }
  });

  app.get('/api/overview', (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json(overview());
  });

  app.get('/api/cnpj/:cnpj', limiter.middleware, async (req, res, next) => {
    try {
      const bruto = String(req.params.cnpj);

      if (bruto.length > 32 || !CNPJ_INPUT.test(bruto)) {
        throw new AppError('INVALID_CNPJ', 'CNPJ inválido. Use apenas números e pontuação.', 400);
      }

      const cnpj = onlyDigits(bruto);

      if (!isValidCnpj(cnpj)) {
        throw new AppError('INVALID_CNPJ', 'CNPJ inválido. Confira os 14 dígitos.', 400);
      }

      const resultado = await service.lookup(cnpj);

      res.setHeader(
        'Cache-Control',
        resultado.stale ? 'no-store' : 'public, max-age=300',
      );

      res.json({
        cnpj,
        cnpjFormatado: formatCnpj(cnpj),
        cached: resultado.cached,
        stale: resultado.stale,
        warning: resultado.stale
          ? 'A fonte de dados está indisponível agora. Estes são os últimos dados salvos.'
          : null,
        fetchedAt: resultado.fetchedAt,
        consultedAt: new Date().toISOString(),
        data: resultado.data,
      });
    } catch (error) {
      next(error);
    }
  });

  app.use('/api', (req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: 'Rota não encontrada.' },
    });
  });

  // No Vercel o express.static não é usado e a raiz não é resolvida pelo CDN.
  // Servimos o index.html direto; em produção o arquivo entra no bundle da
  // função via "includeFiles" no vercel.json.
  app.get('/', (req, res, next) => {
    res.sendFile(path.join(publicDir, 'index.html'), (error) => {
      if (error) next();
    });
  });

  app.use(
    express.static(publicDir, {
      index: 'index.html',
      maxAge: config.env === 'production' ? '1h' : 0,
      setHeaders(res, filePath) {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }),
  );

  app.use((req, res) => {
    res.status(404).sendFile(path.join(publicDir, '404.html'), (error) => {
      if (error && !res.headersSent) {
        res
          .status(404)
          .type('html')
          .send('<!doctype html><meta charset="utf-8"><title>Página não encontrada</title><h1>Página não encontrada</h1>');
      }
    });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);

    const status = Number.isInteger(error.status) ? error.status : 500;

    if (status >= 500) {
      console.error(`[erro] ${req.method} ${req.originalUrl}:`, error);
    }

    const mensagem =
      status >= 500 && !(error instanceof AppError)
        ? 'Erro interno. Tente novamente em instantes.'
        : error.message;

    res.status(status).json({
      error: {
        code: error.code ?? 'INTERNAL_ERROR',
        message: mensagem,
      },
    });
  });

  return app;
}
