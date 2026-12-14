(() => {
  'use strict';

  const BASE_TITLE = 'Consulta CNPJ · Dados públicos de empresas';

  const form = document.getElementById('search-form');
  const input = document.getElementById('cnpj-input');
  const button = document.getElementById('search-button');
  const buttonLabel = button.querySelector('.btn-label');
  const formError = document.getElementById('form-error');
  const results = document.getElementById('results');
  const statusEl = document.getElementById('status');
  const recentSection = document.getElementById('recentes');
  const overviewTabs = document.getElementById('overview-tabs');
  const overviewList = document.getElementById('overview-list');
  const overviewStats = document.getElementById('overview-stats');
  const toastEl = document.getElementById('toast');

  const state = {
    loading: false,
    current: null,
    currentName: '',
    overview: null,
    tab: 'recent',
    toastTimer: null,
    overviewTimer: null,
  };

  // ---------------------------------------------------------
  // Utilidades
  // ---------------------------------------------------------

  const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPES[char]);

  function onlyDigits(value) {
    return String(value ?? '').replace(/\D/g, '');
  }

  function isValidCnpj(value) {
    const cnpj = onlyDigits(value);
    if (cnpj.length !== 14) return false;
    if (/^(\d)\1{13}$/.test(cnpj)) return false;

    const dv = (base) => {
      let peso = base.length - 7;
      let soma = 0;
      for (const digito of base) {
        soma += Number(digito) * peso;
        peso -= 1;
        if (peso < 2) peso = 9;
      }
      const resto = soma % 11;
      return resto < 2 ? 0 : 11 - resto;
    };

    const primeiro = dv(cnpj.slice(0, 12));
    const segundo = dv(cnpj.slice(0, 12) + primeiro);
    return cnpj.slice(12) === `${primeiro}${segundo}`;
  }

  function formatCnpj(value) {
    const cnpj = onlyDigits(value);
    if (cnpj.length !== 14) return cnpj;
    return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`;
  }

  function maskCnpj(value) {
    const cnpj = onlyDigits(value).slice(0, 14);
    if (cnpj.length <= 2) return cnpj;
    if (cnpj.length <= 5) return `${cnpj.slice(0, 2)}.${cnpj.slice(2)}`;
    if (cnpj.length <= 8) return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5)}`;
    if (cnpj.length <= 12) return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8)}`;
    return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`;
  }

  function icon(name, size = 18) {
    return `<svg class="ico" width="${size}" height="${size}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }

  const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  });

  const moneyFormatter = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });

  const intFormatter = new Intl.NumberFormat('pt-BR');

  function formatDate(value) {
    if (!value) return '—';
    const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : String(value);
  }

  function formatDateTime(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : dateTimeFormatter.format(date);
  }

  function formatMoney(value) {
    if (value === null || value === undefined || value === '') return '—';
    const number = Number(value);
    return Number.isFinite(number) ? moneyFormatter.format(number) : '—';
  }

  function formatInt(value) {
    return intFormatter.format(Number(value) || 0);
  }

  function formatCep(value) {
    const digits = onlyDigits(value);
    return digits.length === 8 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : String(value ?? '');
  }

  function formatPhone(value) {
    const digits = onlyDigits(value);
    if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
    return value ? String(value) : '';
  }

  function formatCnae(value) {
    const digits = onlyDigits(value);
    if (digits.length !== 7) return value ? String(value) : '—';
    return `${digits.slice(0, 4)}-${digits.slice(4, 5)}/${digits.slice(5)}`;
  }

  const PORTES = {
    MEI: 'MEI',
    'MICRO EMPRESA': 'Microempresa',
    'EMPRESA DE PEQUENO PORTE': 'Empresa de pequeno porte',
    DEMAIS: 'Demais',
  };

  function formatPorte(value) {
    if (!value) return '—';
    return PORTES[String(value).toUpperCase()] ?? String(value);
  }

  function situacaoBadge(situacao, small = false) {
    const texto = String(situacao || 'Não informada').trim();
    const chave = texto.toUpperCase();
    let tipo = 'neutral';

    if (chave === 'ATIVA') tipo = 'ok';
    else if (chave === 'BAIXADA' || chave === 'INAPTA' || chave === 'NULA') tipo = 'bad';
    else if (chave === 'SUSPENSA') tipo = 'warn';

    return `<span class="badge badge-${tipo}${small ? ' badge-sm' : ''}"><span class="badge-dot"></span>${esc(texto)}</span>`;
  }

  function yesNo(value) {
    return value
      ? '<span class="pill pill-ok">Sim</span>'
      : '<span class="pill">Não</span>';
  }

  function field(label, valueHtml, wide = false) {
    return `<div class="field${wide ? ' field--wide' : ''}"><dt class="field-label">${esc(label)}</dt><dd class="field-value">${valueHtml}</dd></div>`;
  }

  function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  // ---------------------------------------------------------
  // Comunicação com o servidor
  // ---------------------------------------------------------

  class ApiError extends Error {
    constructor(message, code = 'ERROR', status = 0) {
      super(message);
      this.name = 'ApiError';
      this.code = code;
      this.status = status;
    }
  }

  async function fetchOverview() {
    try {
      const response = await fetch('/api/overview', { headers: { accept: 'application/json' } });
      if (!response.ok) return;
      state.overview = await response.json();
      renderOverview();
    } catch {
      // A vitrine é um extra: se falhar, a busca continua funcionando.
    }
  }

  async function search(raw, { push = true, scroll = true } = {}) {
    if (state.loading) return;

    const cnpj = onlyDigits(raw);
    clearFormError();

    if (!isValidCnpj(cnpj)) {
      showFormError('CNPJ inválido. Confira os 14 dígitos.');
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      setStatus('CNPJ inválido.');
      return;
    }

    input.value = formatCnpj(cnpj);
    state.current = cnpj;
    setLoading(true);
    renderSkeleton();
    results.hidden = false;
    setStatus(`Consultando o CNPJ ${formatCnpj(cnpj)}...`);

    if (scroll) {
      results.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start',
      });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);

    try {
      const response = await fetch(`/api/cnpj/${cnpj}`, {
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      const body = await response.json().catch(() => null);

      if (!response.ok) {
        throw new ApiError(
          body?.error?.message || 'Não foi possível concluir a consulta.',
          body?.error?.code || 'ERROR',
          response.status,
        );
      }

      renderCompany(body);
      state.currentName = body?.data?.razao_social || '';

      if (push) {
        const url = new URL(window.location.href);
        url.searchParams.set('cnpj', cnpj);
        window.history.pushState({ cnpj }, '', url);
      }

      setStatus(`Consulta concluída: ${state.currentName || formatCnpj(cnpj)}.`);
      scheduleOverviewRefresh();
    } catch (error) {
      if (error.name === 'AbortError') {
        const timeoutError = new ApiError('A consulta demorou demais. Tente novamente.', 'UPSTREAM_TIMEOUT', 504);
        renderError(timeoutError, cnpj);
        setStatus('A consulta demorou demais.');
      } else {
        const apiError = error instanceof ApiError
          ? error
          : new ApiError('Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.', 'NETWORK', 0);
        renderError(apiError, cnpj);
        setStatus(`Erro: ${apiError.message}`);
      }
    } finally {
      clearTimeout(timeout);
      setLoading(false);
    }
  }

  // ---------------------------------------------------------
  // Renderização
  // ---------------------------------------------------------

  function setLoading(loading) {
    state.loading = loading;
    button.disabled = loading;
    button.classList.toggle('is-loading', loading);
    button.setAttribute('aria-busy', String(loading));
    results.setAttribute('aria-busy', String(loading));
    buttonLabel.textContent = loading ? 'Consultando…' : 'Consultar';
  }

  function setStatus(message) {
    statusEl.textContent = message;
  }

  function renderSkeleton() {
    results.innerHTML = `
      <div class="skeleton" aria-hidden="true">
        <div class="sk-line sk-title"></div>
        <div class="sk-line sk-sub"></div>
        <div class="sk-line sk-w-40"></div>
      </div>
      <div class="sk-grid" aria-hidden="true">
        <div class="sk-card"></div>
        <div class="sk-card"></div>
      </div>
    `;
  }

  function renderCompany(result) {
    const d = result.data || {};
    const socios = Array.isArray(d.qsa) ? d.qsa : [];
    const secundarios = Array.isArray(d.cnaes_secundarios) ? d.cnaes_secundarios : [];
    const regimes = Array.isArray(d.regime_tributario)
      ? [...d.regime_tributario]
          .filter((item) => item && item.ano)
          .sort((a, b) => Number(b.ano) - Number(a.ano))
          .slice(0, 3)
      : [];

    const fantasia = d.nome_fantasia && d.nome_fantasia !== '***' ? d.nome_fantasia : '';
    const tipo = d.descricao_identificador_matriz_filial
      || (d.identificador_matriz_filial === 1 ? 'Matriz' : d.identificador_matriz_filial === 2 ? 'Filial' : '');
    const cidade = [d.municipio, d.uf].filter(Boolean).join('/');
    const meta = [
      tipo,
      cidade,
      d.data_inicio_atividade ? `Aberta em ${formatDate(d.data_inicio_atividade)}` : '',
    ].filter(Boolean);

    const rua = [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(' ');
    const numero = d.numero === 'SN' ? 'S/N' : (d.numero || '');
    const complemento = d.complemento || '';
    const bairro = d.bairro || '';
    const cep = d.cep ? `CEP ${formatCep(d.cep)}` : '';
    const enderecoCompleto = [rua, numero, complemento, bairro, cidade, cep].filter(Boolean);

    const enderecoLinhas = [];
    if (rua) enderecoLinhas.push(esc(rua) + (numero ? `, ${esc(numero)}` : ''));
    else if (numero) enderecoLinhas.push(esc(numero));
    if (complemento) enderecoLinhas.push(`<span class="address-muted">${esc(complemento)}</span>`);
    if (bairro) enderecoLinhas.push(esc(bairro));
    if (cidade || cep) enderecoLinhas.push(`${esc(cidade)}${cep ? ` · ${esc(cep)}` : ''}`);

    const enderecoHtml = enderecoLinhas.length
      ? `
        <address class="address">${enderecoLinhas.join('<br>')}</address>
        <a class="text-link" href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(enderecoCompleto.join(', '))}" target="_blank" rel="noopener noreferrer">Ver no mapa ${icon('external', 13)}</a>
      `
      : '<p class="muted-note">Endereço não informado na base.</p>';

    const telefones = [d.ddd_telefone_1, d.ddd_telefone_2].map(formatPhone).filter(Boolean);
    const email = typeof d.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email) ? d.email : '';

    const sociosRows = socios.map((socio) => `
      <tr>
        <td>${esc(socio.nome_socio || '—')}</td>
        <td>${esc(socio.qualificacao_socio || '—')}</td>
        <td>${esc(formatDate(socio.data_entrada_sociedade))}</td>
        <td>${esc(socio.faixa_etaria || '—')}</td>
      </tr>
    `).join('');

    const staleNotice = result.stale
      ? `<div class="notice notice-warn">${icon('alert')}<span><strong>Dados podem estar desatualizados.</strong> ${esc(result.warning || 'Estes são os últimos dados salvos.')}</span></div>`
      : '';

    const cnpjFormatado = result.cnpjFormatado || formatCnpj(result.cnpj);

    results.innerHTML = `
      <article class="company-card">
        <div class="company-head">
          <div class="company-id">
            <h2 class="company-name">${esc(d.razao_social || 'Empresa sem razão social')}</h2>
            ${fantasia ? `<p class="company-fantasia">${esc(fantasia)}</p>` : ''}
            <div class="company-meta">
              <span class="cnpj-line">
                <span class="cnpj-value">${esc(cnpjFormatado)}</span>
                <button type="button" class="icon-btn" data-copy="${esc(cnpjFormatado)}" aria-label="Copiar CNPJ" title="Copiar CNPJ">${icon('copy', 15)}</button>
              </span>
              ${meta.map((item) => `<span>${esc(item)}</span>`).join('')}
            </div>
          </div>
          <div class="company-side">
            ${situacaoBadge(d.descricao_situacao_cadastral)}
            <div class="company-actions">
              <button type="button" class="btn btn-ghost btn-sm" data-share>${icon('share', 15)}<span>Compartilhar</span></button>
              <button type="button" class="btn btn-ghost btn-sm" data-print>${icon('print', 15)}<span>Imprimir</span></button>
            </div>
          </div>
        </div>

        ${staleNotice}

        <div class="result-grid">
          <section class="info-card info-card--half">
            <h3 class="info-title">${icon('building')} Empresa</h3>
            <dl class="field-grid">
              ${field('CNPJ', `<span class="mono">${esc(cnpjFormatado)}</span>`)}
              ${field('Tipo', esc(tipo || '—'))}
              ${field('Data de abertura', esc(formatDate(d.data_inicio_atividade)))}
              ${field('Porte', esc(formatPorte(d.porte)))}
              ${field('Natureza jurídica', esc(d.natureza_juridica || '—'))}
              ${field('Capital social', esc(formatMoney(d.capital_social)))}
              ${field('Situação cadastral', `${situacaoBadge(d.descricao_situacao_cadastral, true)}${d.data_situacao_cadastral ? `<span class="field-extra">desde ${esc(formatDate(d.data_situacao_cadastral))}</span>` : ''}`)}
              ${field('Motivo da situação', esc(d.descricao_motivo_situacao_cadastral || '—'))}
            </dl>
          </section>

          <section class="info-card info-card--half">
            <h3 class="info-title">${icon('chart')} Atividade</h3>
            <div class="cnae-main">
              ${d.cnae_fiscal ? `<span class="cnae-code">${esc(formatCnae(d.cnae_fiscal))}</span>` : ''}
              <p class="cnae-desc">${esc(d.cnae_fiscal_descricao || 'Atividade principal não informada.')}</p>
            </div>
            ${secundarios.length
              ? `
                <p class="mini-label">Atividades secundárias (${secundarios.length})</p>
                <ul class="cnae-list">
                  ${secundarios.map((item) => `<li><code>${esc(formatCnae(item.codigo))}</code><span>${esc(item.descricao || '—')}</span></li>`).join('')}
                </ul>
              `
              : '<p class="mini-label">Atividades secundárias</p><p class="muted-note">Nenhuma atividade secundária informada.</p>'}
          </section>

          <section class="info-card">
            <h3 class="info-title">${icon('pin')} Endereço</h3>
            ${enderecoHtml}
          </section>

          <section class="info-card">
            <h3 class="info-title">${icon('phone')} Contato</h3>
            <dl class="field-grid">
              <div class="field field--wide">
                <dt class="field-label">Telefones</dt>
                <dd class="field-value">${telefones.length
                  ? telefones.map((telefone) => `<a class="phone-link" href="tel:+55${onlyDigits(telefone)}">${esc(telefone)}</a>`).join('<br>')
                  : 'Não informado'}</dd>
              </div>
              <div class="field field--wide">
                <dt class="field-label">E-mail</dt>
                <dd class="field-value">${email
                  ? `<a class="inline-link" href="mailto:${encodeURI(email)}">${esc(email)}</a>`
                  : (d.email ? esc(d.email) : 'Não informado')}</dd>
              </div>
            </dl>
          </section>

          <section class="info-card">
            <h3 class="info-title">${icon('database')} Tributação</h3>
            <div class="trib-row">
              <div>
                <p class="field-label">Simples Nacional</p>
                <p class="field-value">${yesNo(d.opcao_pelo_simples)}</p>
              </div>
              <div>
                <p class="field-label">MEI</p>
                <p class="field-value">${yesNo(d.opcao_pelo_mei)}</p>
              </div>
            </div>
            <div class="regime">
              <p class="field-label">Regime tributário (últimos anos)</p>
              ${regimes.length
                ? `<ul class="regime-list">${regimes.map((item) => `<li><span>${esc(item.ano)}</span><span>${esc(item.forma_de_tributacao || '—')}</span></li>`).join('')}</ul>`
                : '<p class="muted-note">Não informado.</p>'}
            </div>
          </section>

          <section class="info-card info-card--wide">
            <h3 class="info-title">${icon('users')} Quadro societário${socios.length ? ` <span class="count">${socios.length}</span>` : ''}</h3>
            ${socios.length
              ? `
                <div class="table-scroll">
                  <table class="qsa-table">
                    <thead>
                      <tr><th>Nome</th><th>Qualificação</th><th>Entrada</th><th>Faixa etária</th></tr>
                    </thead>
                    <tbody>${sociosRows}</tbody>
                  </table>
                </div>
              `
              : '<p class="muted-note">Nenhum sócio informado na base.</p>'}
          </section>
        </div>

        <div class="result-foot">
          <span>Fonte: Receita Federal via BrasilAPI</span>
          <span>Dados de ${esc(formatDateTime(result.fetchedAt))} · Consultado em ${esc(formatDateTime(result.consultedAt))}</span>
        </div>
      </article>
    `;

    document.title = `${d.razao_social || cnpjFormatado} · Consulta CNPJ`;
    state.currentName = d.razao_social || '';
  }

  function renderError(error, cnpj) {
    const mensagens = {
      NOT_FOUND: {
        titulo: 'CNPJ não encontrado',
        icone: 'search',
        dica: 'Confira se os 14 dígitos estão corretos. Empresas recém-abertas podem levar alguns dias para aparecer na base.',
      },
      INVALID_CNPJ: {
        titulo: 'CNPJ inválido',
        icone: 'alert',
        dica: 'Confira os dígitos verificadores e tente novamente.',
      },
      RATE_LIMITED: {
        titulo: 'Muitas consultas em pouco tempo',
        icone: 'clock',
        dica: 'Aguarde cerca de um minuto e tente novamente.',
      },
      UPSTREAM_BUSY: {
        titulo: 'Fonte de dados ocupada',
        icone: 'clock',
        dica: 'A BrasilAPI está recebendo muitas consultas. Tente novamente em instantes.',
      },
      UPSTREAM_TIMEOUT: {
        titulo: 'A fonte demorou para responder',
        icone: 'clock',
        dica: 'Tente novamente em alguns segundos.',
      },
      UPSTREAM_UNAVAILABLE: {
        titulo: 'Fonte de dados indisponível',
        icone: 'alert',
        dica: 'Não conseguimos falar com a BrasilAPI agora. Tente novamente em instantes.',
      },
      NETWORK: {
        titulo: 'Sem conexão com o servidor',
        icone: 'alert',
        dica: 'Verifique sua internet e tente novamente.',
      },
    };

    const info = mensagens[error.code] || {
      titulo: 'Não foi possível concluir a consulta',
      icone: 'alert',
      dica: 'Tente novamente em instantes.',
    };

    results.innerHTML = `
      <div class="state-card">
        <span class="state-icon">${icon(info.icone, 26)}</span>
        <h2>${esc(info.titulo)}</h2>
        <p>${esc(error.message || info.dica)}</p>
        ${error.message && error.message !== info.dica ? `<p>${esc(info.dica)}</p>` : ''}
        <div class="state-actions">
          ${cnpj ? `<button type="button" class="btn btn-primary" data-retry="${esc(cnpj)}">${icon('refresh', 16)} Tentar novamente</button>` : ''}
          <button type="button" class="btn btn-ghost" data-example="00000000000191">Ver um exemplo</button>
        </div>
      </div>
    `;

    document.title = `${info.titulo} · Consulta CNPJ`;
  }

  function renderOverview() {
    const dados = state.overview || { stats: { companies: 0, lookups: 0 }, recent: [], popular: [] };
    const stats = dados.stats || {};
    const temEmpresas = Number(stats.companies) > 0;

    recentSection.hidden = false;
    overviewTabs.hidden = !temEmpresas;

    if (temEmpresas) {
      const empresas = `${formatInt(stats.companies)} ${stats.companies === 1 ? 'empresa consultada' : 'empresas consultadas'}`;
      const consultas = `${formatInt(stats.lookups)} ${stats.lookups === 1 ? 'consulta' : 'consultas'}`;
      overviewStats.textContent = `${empresas} · ${consultas}`;
    } else {
      overviewStats.textContent = 'As empresas consultadas aparecerão aqui.';
    }

    const lista = state.tab === 'popular' ? (dados.popular || []) : (dados.recent || []);

    if (!lista.length) {
      overviewList.innerHTML = `<p class="empty-note">${temEmpresas
        ? 'Nenhuma empresa nesta lista ainda.'
        : 'Faça a primeira consulta para começar o movimento.'}</p>`;
      return;
    }

    overviewList.innerHTML = lista.map((item) => {
      const nome = item.razaoSocial || 'Empresa sem razão social';
      const local = [item.municipio, item.uf].filter(Boolean).join('/');
      const consultas = Number(item.searchCount) || 0;

      return `
        <button type="button" class="recent-card" data-cnpj="${esc(item.cnpj)}" aria-label="Consultar ${esc(nome)}">
          <span class="recent-top">${situacaoBadge(item.situacao, true)}</span>
          <span class="recent-name">${esc(nome)}</span>
          <span class="recent-cnpj">${esc(item.cnpjFormatado || formatCnpj(item.cnpj))}</span>
          <span class="recent-bottom">
            <span>${esc(local || '—')}</span>
            <span class="recent-count">${icon('clock', 12)} ${consultas} ${consultas === 1 ? 'consulta' : 'consultas'}</span>
          </span>
        </button>
      `;
    }).join('');
  }

  // ---------------------------------------------------------
  // Ações da interface
  // ---------------------------------------------------------

  function showFormError(message) {
    formError.textContent = message;
    formError.hidden = false;
  }

  function clearFormError() {
    formError.hidden = true;
    formError.textContent = '';
    input.removeAttribute('aria-invalid');
  }

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('is-visible');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => toastEl.classList.remove('is-visible'), 2_600);
  }

  async function copyText(text, message) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showToast(message);
        return;
      }
    } catch {
      // Tenta o método antigo abaixo.
    }

    try {
      const helper = document.createElement('textarea');
      helper.className = 'clipboard-helper';
      helper.value = text;
      helper.setAttribute('readonly', '');
      document.body.appendChild(helper);
      helper.select();
      const copiou = document.execCommand('copy');
      helper.remove();
      if (!copiou) throw new Error('copy failed');
      showToast(message);
    } catch {
      showToast('Não foi possível copiar. Selecione o texto manualmente.');
    }
  }

  async function shareCurrent() {
    if (!state.current) return;

    const url = `${window.location.origin}${window.location.pathname}?cnpj=${state.current}`;
    const nome = state.currentName || formatCnpj(state.current);

    if (navigator.share) {
      try {
        await navigator.share({
          title: `Consulta CNPJ · ${nome}`,
          text: `Dados públicos de ${nome}`,
          url,
        });
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }

    copyText(url, 'Link copiado.');
  }

  function scheduleOverviewRefresh() {
    window.clearTimeout(state.overviewTimer);
    state.overviewTimer = window.setTimeout(fetchOverview, 600);
  }

  // ---------------------------------------------------------
  // Eventos
  // ---------------------------------------------------------

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    search(input.value);
  });

  input.addEventListener('input', () => {
    const posicao = input.selectionStart ?? input.value.length;
    const digitosAntes = onlyDigits(input.value.slice(0, posicao)).length;

    input.value = maskCnpj(input.value);

    let novaPosicao = input.value.length;
    let vistos = 0;

    for (let i = 0; i < input.value.length; i += 1) {
      if (/\d/.test(input.value[i])) {
        vistos += 1;
        if (vistos === digitosAntes) {
          novaPosicao = i + 1;
          break;
        }
      }
    }

    input.setSelectionRange(novaPosicao, novaPosicao);
    clearFormError();
  });

  input.addEventListener('blur', () => {
    if (onlyDigits(input.value).length === 14 && isValidCnpj(input.value)) {
      input.value = formatCnpj(input.value);
    }
  });

  document.addEventListener('click', (event) => {
    const exemplo = event.target.closest('[data-example]');
    if (!exemplo) return;

    const cnpj = exemplo.dataset.example;
    input.value = formatCnpj(cnpj);
    search(cnpj);
  });

  results.addEventListener('click', (event) => {
    const copiar = event.target.closest('[data-copy]');
    if (copiar) {
      copyText(copiar.dataset.copy, 'CNPJ copiado.');
      return;
    }

    const compartilhar = event.target.closest('[data-share]');
    if (compartilhar) {
      shareCurrent();
      return;
    }

    const imprimir = event.target.closest('[data-print]');
    if (imprimir) {
      window.print();
      return;
    }

    const tentar = event.target.closest('[data-retry]');
    if (tentar) {
      input.value = formatCnpj(tentar.dataset.retry);
      search(tentar.dataset.retry);
    }
  });

  overviewList.addEventListener('click', (event) => {
    const card = event.target.closest('[data-cnpj]');
    if (!card) return;

    input.value = formatCnpj(card.dataset.cnpj);
    search(card.dataset.cnpj);
  });

  overviewTabs.addEventListener('click', (event) => {
    const aba = event.target.closest('[data-tab]');
    if (!aba) return;

    state.tab = aba.dataset.tab;

    for (const botao of overviewTabs.querySelectorAll('[data-tab]')) {
      const ativo = botao === aba;
      botao.classList.toggle('is-active', ativo);
      botao.setAttribute('aria-pressed', String(ativo));
    }

    renderOverview();
  });

  window.addEventListener('popstate', () => {
    const parametro = new URLSearchParams(window.location.search).get('cnpj');

    if (!parametro) {
      state.current = null;
      state.currentName = '';
      results.hidden = true;
      results.innerHTML = '';
      document.title = BASE_TITLE;
      return;
    }

    const cnpj = onlyDigits(parametro);
    if (!isValidCnpj(cnpj) || cnpj === state.current) return;

    input.value = formatCnpj(cnpj);
    search(cnpj, { push: false, scroll: false });
  });

  // ---------------------------------------------------------
  // Inicialização
  // ---------------------------------------------------------

  fetchOverview();

  const inicial = new URLSearchParams(window.location.search).get('cnpj');

  if (inicial) {
    const cnpj = onlyDigits(inicial);

    if (isValidCnpj(cnpj)) {
      input.value = formatCnpj(cnpj);
      search(cnpj, { push: false, scroll: true });
    } else {
      input.value = String(inicial).slice(0, 18);
    }
  }
})();
