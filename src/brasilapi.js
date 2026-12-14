import { AppError } from './errors.js';

/**
 * Cliente da BrasilAPI.
 * Documentação: https://brasilapi.com.br/docs#tag/CNPJ
 */
export function createBrasilApiClient({ baseUrl, timeoutMs, userAgent }) {
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/api/cnpj/v1`;

  return {
    async fetchCnpj(cnpj) {
      let response;

      try {
        response = await fetch(`${endpoint}/${cnpj}`, {
          headers: {
            accept: 'application/json',
            'user-agent': userAgent,
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
          throw new AppError(
            'UPSTREAM_TIMEOUT',
            'A fonte de dados demorou para responder. Tente novamente em instantes.',
            504,
          );
        }
        throw new AppError(
          'UPSTREAM_UNAVAILABLE',
          'Não foi possível falar com a fonte de dados agora.',
          502,
        );
      }

      const body = await response.json().catch(() => null);

      if (response.status === 404) {
        throw new AppError('NOT_FOUND', 'CNPJ não encontrado na base da Receita Federal.', 404);
      }

      if (response.status === 429) {
        throw new AppError(
          'UPSTREAM_BUSY',
          'A fonte de dados está recebendo muitas consultas. Tente novamente em instantes.',
          503,
        );
      }

      if (!response.ok) {
        throw new AppError(
          'UPSTREAM_UNAVAILABLE',
          body?.message ?? 'A fonte de dados retornou um erro inesperado.',
          502,
        );
      }

      if (!body || typeof body !== 'object' || !body.cnpj) {
        throw new AppError(
          'UPSTREAM_INVALID',
          'A fonte de dados retornou uma resposta inesperada.',
          502,
        );
      }

      if (String(body.cnpj).replace(/\D/g, '') !== cnpj) {
        throw new AppError(
          'UPSTREAM_INVALID',
          'A fonte de dados retornou uma empresa diferente da consultada.',
          502,
        );
      }

      return body;
    },
  };
}
