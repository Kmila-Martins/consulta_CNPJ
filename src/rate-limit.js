/**
 * Limite simples de consultas por IP, em memória.
 * O IP existe apenas no processo e é descartado quando a janela expira.
 */
export function createRateLimiter({ max, windowMs, now = Date.now }) {
  const hits = new Map();

  const cleanup = setInterval(() => {
    const at = now();
    for (const [ip, entry] of hits) {
      if (entry.resetAt <= at) hits.delete(ip);
    }
  }, Math.max(windowMs, 60_000));
  cleanup.unref?.();

  function middleware(req, res, next) {
    const ip = req.ip ?? req.socket?.remoteAddress ?? 'desconhecido';
    const at = now();

    let entry = hits.get(ip);
    if (!entry || entry.resetAt <= at) {
      entry = { count: 0, resetAt: at + windowMs };
      hits.set(ip, entry);
    }

    entry.count += 1;

    const remaining = Math.max(0, max - entry.count);
    const secondsToReset = Math.max(1, Math.ceil((entry.resetAt - at) / 1_000));

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(secondsToReset));

    if (entry.count > max) {
      res.setHeader('Retry-After', String(secondsToReset));
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Muitas consultas em pouco tempo. Aguarde um instante e tente novamente.',
        },
      });
      return;
    }

    next();
  }

  return {
    middleware,
    stop() {
      clearInterval(cleanup);
    },
  };
}
