import { formatCnpj } from './cnpj.js';

function resumo(row) {
  let data = {};

  try {
    data = JSON.parse(row.data);
  } catch {
    data = {};
  }

  return {
    cnpj: row.cnpj,
    cnpjFormatado: formatCnpj(row.cnpj),
    razaoSocial: data.razao_social ?? null,
    nomeFantasia: data.nome_fantasia || null,
    municipio: data.municipio ?? null,
    uf: data.uf ?? null,
    situacao: data.descricao_situacao_cadastral ?? null,
    cnae: data.cnae_fiscal_descricao ?? null,
    searchCount: row.search_count,
    lastSearchedAt: row.last_searched_at
      ? new Date(row.last_searched_at).toISOString()
      : null,
  };
}

/**
 * Monta a vitrine pública: totais, últimas consultas e mais consultadas.
 */
export function createOverview({ db }) {
  return function overview(limit = 12) {
    const stats = db.stats();

    return {
      stats: {
        companies: stats.companies,
        lookups: stats.lookups,
      },
      recent: db.recent(limit).map(resumo),
      popular: db.popular(limit).map(resumo),
    };
  };
}
