# Arquitetura — Consulta CNPJ

Documento técnico da plataforma: como os arquivos se organizam, quais linguagens cada camada usa, como uma consulta percorre o sistema e por que as decisões foram tomadas.

---

## 1. Visão geral

Três camadas dentro de um único serviço Node.js:

```
Navegador (HTML/CSS/JS)
        │  fetch JSON
        ▼
Express (Node.js)  ──►  Serviço de cache  ──►  SQLite (node:sqlite)
        │                     │
        │                     └──► Cliente BrasilAPI (HTTPS)
        ▼
Arquivos estáticos em /public
```

O navegador nunca fala direto com a BrasilAPI. Todo acesso externo passa pelo backend, que centraliza validação, cache, contadores, limite por IP e os cabeçalhos de segurança. Isso protege a fonte pública e permite servir dados antigos quando ela cai.

---

## 2. Árvore de arquivos

```
consulta-cnpj/
├── src/                        Backend — JavaScript (ESM), roda no Node.js
│   ├── start.js                Entrada local/Docker: monta dependências, sobe o HTTP, trata sinais
│   ├── index.js                Entrada do Vercel: exporta o app como função serverless
│   ├── create-app.js           Aplicação Express: rotas, segurança, estáticos, erros
│   ├── config.js               Leitura e validação de variáveis de ambiente
│   ├── cnpj.js                 Normalização, validação (dígitos) e formatação de CNPJ
│   ├── errors.js               Classe AppError com código HTTP e código de negócio
│   ├── brasilapi.js            Cliente HTTP da BrasilAPI com timeout e tradução de erros
│   ├── db.js                   SQLite: schema, prepared statements e consultas
│   ├── service.js              Regras de cache, fallback, cache negativo e deduplicação
│   ├── overview.js             Monta a vitrine (totais, recentes, populares)
│   └── rate-limit.js           Limite de consultas por IP em memória
│
├── public/                     Frontend — HTML, CSS e JavaScript no navegador
│   ├── index.html              Estrutura da página e sprite de ícones SVG
│   ├── 404.html                Página de erro personalizada
│   ├── favicon.svg             Ícone da marca
│   ├── robots.txt              Regras para buscadores (API bloqueada)
│   ├── css/
│   │   └── style.css           Design completo, responsivo e de impressão
│   └── js/
│       └── app.js              Busca, máscara, renderização, histórico, ações
│
├── test/                       Testes — JavaScript com node:test (sem framework externo)
│   ├── cnpj.test.js            Validação, normalização e formatação
│   ├── service.test.js         Cache, fallback, cache negativo, deduplicação
│   └── api.test.js             Rotas HTTP, limite por IP e página 404
│
├── data/                       Criada em execução — arquivo SQLite (fora do controle de versão)
│   └── app.db                  Banco local (mais app.db-wal / app.db-shm do modo WAL)
│
├── package.json                Metadados, scripts e dependência express
├── package-lock.json           Árvore exata de dependências
├── .env.example                Modelo de variáveis de ambiente
├── .gitignore                  Ignora node_modules, data, .env
├── .dockerignore               Reduz o contexto de build da imagem
├── Dockerfile                  Imagem de produção (node:24-alpine, usuário não-root)
├── docker-compose.yml          Serviço + volume persistente + healthcheck
├── iniciar-local.bat           Atalho Windows: instala, sobe e abre o navegador
├── README.md                   Guia de uso, configuração e deploy
└── ARQUITETURA.md              Este documento
```

---

## 3. Linguagens e responsabilidades por camada

| Camada | Linguagem | Onde | Papel |
| --- | --- | --- | --- |
| Apresentação | HTML5 | `public/index.html`, `public/404.html` | Estrutura semântica, acessibilidade, sprite SVG |
| Estilo | CSS3 | `public/css/style.css` | Layout com grid, responsivo, tema claro, impressão |
| Interação | JavaScript (navegador, ESM por script clássico) | `public/js/app.js` | Máscara, fetch, render, URL, compartilhar, copiar |
| HTTP | JavaScript (Node.js, ESM) | `src/create-app.js`, `src/start.js`, `src/index.js` | Rotas, middleware, subida local e entrada serverless |
| Domínio | JavaScript (Node.js, ESM) | `src/cnpj.js`, `src/service.js`, `src/overview.js` | Regras de CNPJ, cache, vitrine |
| Integração | JavaScript (Node.js, ESM) | `src/brasilapi.js` | Cliente da fonte externa |
| Persistência | SQL (via `node:sqlite`) | `src/db.js` | Schema e queries |
| Configuração | JavaScript + `.env` | `src/config.js`, `.env.example` | Parâmetros de execução |
| Infra | Dockerfile e YAML | `Dockerfile`, `docker-compose.yml` | Empacotamento e volume |
| Qualidade | JavaScript (node:test) | `test/*.js` | Testes automatizados |

Nada de CDN, framework de frontend ou compilador. O navegador recebe só o que precisa e o servidor não tem etapa de build.

---

## 4. Fluxo de uma consulta

```
1. Usuário digita 00.000.000/0001-91 e envia.

2. public/js/app.js
   - limpa para dígitos, valida os 2 dígitos verificadores
   - mostra skeleton, desabilita botão, chama GET /api/cnpj/00000000000191

3. src/create-app.js
   - valida formato do parâmetro (só dígitos e pontuação, até 32 chars)
   - valida dígitos verificadores com src/cnpj.js
   - aplica o limite por IP (src/rate-limit.js)
   - chama service.lookup(cnpj)

4. src/service.js
   a. cache negativo?          → responde 404 sem chamar a fonte
   b. linha fresca no SQLite?  → devolve cached:true e incrementa contador
   c. requisição já em voo?    → reutiliza a mesma Promise
   d. cooldown de erro ativo?  → devolve stale:true do banco
   e. senão                    → client.fetchCnpj(cnpj)

5. src/brasilapi.js
   - GET https://brasilapi.com.br/api/cnpj/v1/:cnpj com timeout
   - 404 → NOT_FOUND, 429 → UPSTREAM_BUSY, timeout → UPSTREAM_TIMEOUT
   - confere se o CNPJ devolvido é o mesmo consultado

6. src/db.js
   - grava/atualiza o snapshot e incrementa search_count

7. Resposta JSON volta ao navegador, que renderiza a ficha completa
   e atualiza a vitrine de empresas consultadas.
```

Se a BrasilAPI falhar em qualquer ponto 5, o passo 4e captura o erro: existindo snapshot salvo, ele volta como `stale: true` com aviso na tela; o CNPJ entra em cooldown por 5 minutos para evitar insistir numa fonte fora do ar.

---

## 5. Banco de dados

Uma única tabela, criada automaticamente na primeira execução:

```sql
CREATE TABLE companies (
  cnpj             TEXT PRIMARY KEY,   -- 14 dígitos, sem pontuação
  data             TEXT NOT NULL,      -- JSON completo devolvido pela BrasilAPI
  fetched_at       INTEGER NOT NULL,   -- epoch ms da última busca na fonte
  search_count     INTEGER NOT NULL DEFAULT 0,
  last_searched_at INTEGER             -- epoch ms da última consulta
);

CREATE INDEX companies_last_searched ON companies (last_searched_at DESC);
CREATE INDEX companies_search_count  ON companies (search_count DESC);
```

Modo WAL habilitado, `busy_timeout` de 5s. O JSON é guardado como veio da fonte: assim novos campos da API não exigem migração de schema.

O que **não** existe no banco, por decisão de privacidade: IP, user-agent, cookie, sessão, identificador de usuário. A contagem é agregada por empresa, nunca por pessoa.

Quando o caminho é `:memory:`, `openDatabase` devolve um banco em memória com o mesmo contrato, sem tocar no disco. É o modo usado no Vercel, onde não há persistência entre instâncias.

---

## 6. API HTTP

| Método | Rota | Função |
| --- | --- | --- |
| `GET` | `/api/cnpj/:cnpj` | Consulta uma empresa (com limite por IP) |
| `GET` | `/api/overview` | Vitrine: totais, recentes, populares |
| `GET` | `/api/health` | Checagem de saúde do banco |
| `GET` | `/*` | Frontend estático e página 404 |

Formato de erro único: `{ "error": { "code": "CODIGO", "message": "texto" } }`.

---

## 7. Segurança

Cabeçalhos aplicados a todas as respostas em `src/create-app.js`:

- `Content-Security-Policy` restritivo (`default-src 'self'`), já que a página não usa nada externo
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY` e `frame-ancestors 'none'`
- `Referrer-Policy` e `Permissions-Policy`
- `Cross-Origin-Opener-Policy` e `Cross-Origin-Resource-Policy`
- `Strict-Transport-Security` em produção

No backend: validação de entrada antes de qualquer chamada externa, timeout nas requisições à fonte, confirmação de que a resposta é da empresa consultada, limite por IP e mensagens de erro que não vazam detalhes internos em `500`.

No frontend: todo texto vindo da API passa por escape HTML antes de entrar no DOM, evitando injeção via dados da empresa.

---

## 8. Decisões de projeto

**Por que backend em vez de chamar a BrasilAPI no navegador?**
Centraliza cache e contadores (que precisam persistir), permite o fallback de dados antigos, protege contra abuso com limite por IP e evita depender de CORS da fonte. Também deixa a chave de arquitetura pronta para trocar de fonte sem mexer no frontend.

**Por que `node:sqlite` e não um ORM?**
Zero dependência nativa, zero compilação, banco em um arquivo só. Para um cache de leitura intensa com uma tabela, um ORM seria peso desnecessário.

**Por que cachear o JSON bruto?**
Simplicidade e resiliência: campos novos da BrasilAPI aparecem sem migração. O frontend lê só o que conhece.

**Por que limite em memória?**
O limite é antiabuso, não cobrança. Em memória é suficiente para uma instância e não cria dado pessoal persistido. Para várias réplicas, o próximo passo seria um contador compartilhado (Redis), mas isso não é necessário no tamanho atual.

**Por que frontend sem framework?**
A página tem uma interação principal (buscar e mostrar). HTML e JS puros carregam instantaneamente, não têm etapa de build e são fáceis de editar no VS Code.

**Por que servir dados desatualizados em vez de erro?**
Uma consulta com dados de ontem ajuda mais que uma tela de erro, desde que o aviso seja claro. Por isso existe o `stale: true` com banner amarelo.

**Por que dois pontos de entrada (`start.js` e `index.js`)?**
`start.js` sobe um servidor HTTP normal, com `app.listen`, sinais e banco em disco — ideal para local e Docker. `index.js` apenas exporta o app como default, que é o formato que o Vercel procura para rodar tudo como uma função serverless. Separar evita que o Vercel tente executar o bootstrap de servidor.

**Por que banco em memória no Vercel?**
Funções serverless não têm disco persistente nem instância fixa. O banco em memória mantém cache e vitrine enquanto a instância estiver quente; ao esfriar, eles recomeçam. Consulta, validação e dados em si continuam funcionando normalmente.

---

## 9. Como estender

- **Nova fonte de dados:** implemente outro cliente com a mesma interface de `brasilapi.js` (`fetchCnpj(cnpj)`) e injete em `start.js` e `index.js`.
- **Nova rota:** crie o handler em `app.js` e a lógica em um módulo próprio em `src/`.
- **Novo campo na ficha:** já vem no JSON salvo; basta renderizar em `public/js/app.js`.
- **Múltiplas instâncias:** troque o limite em memória por um contador compartilhado e mantenha o SQLite em um volume, ou migre o cache para Postgres.

---

## 10. Abrindo no VS Code

```bash
code "C:\Users\neoma\OneDrive\Documentos\Projeto Padrão\consulta-cnpj"
```

Ou: VS Code → **File → Open Folder** → selecione `consulta-cnpj`. Depois, no terminal integrado:

```bash
npm install
npm run dev
```

A pasta `src/` é backend, `public/` é frontend, `test/` são os testes. O editor já reconhece tudo como JavaScript/HTML/CSS, sem plugins obrigatórios.
