# Consulta CNPJ

Plataforma pública de consulta de empresas brasileiras pelo CNPJ, com dados abertos da Receita Federal obtidos via [BrasilAPI](https://brasilapi.com.br). Sem login, sem cookies, sem anúncios.

- Frontend estático em HTML, CSS e JavaScript puro
- Backend em Node.js + Express como proxy, cache e banco de dados
- Banco SQLite local (módulo nativo `node:sqlite`)
- Pronto para deploy com Docker

---

## Requisitos

| Ferramenta | Versão mínima |
| --- | --- |
| Node.js | 22.18.0 (precisa de `node:sqlite` estável o suficiente) |
| npm | 10+ |

O projeto usa apenas uma dependência de produção: `express`. O banco usa o módulo `node:sqlite` embutido no Node, então não há compilação nativa.

## Rodando localmente

```bash
# dentro da pasta consulta-cnpj
npm install
npm run dev      # reinicia ao salvar arquivos, carrega .env se existir
```

Abra `http://localhost:3000`.

Para rodar em modo produção local:

```bash
npm start
```

No Windows também existe o atalho `iniciar-local.bat`, que instala as dependências na primeira vez, sobe o servidor e abre o navegador.

## Testes

```bash
npm test
```

São 10 testes cobrindo validação de CNPJ, cache, fallback de dados desatualizados, cache negativo, deduplicação de requisições simultâneas, limite por IP, rotas da API e a página 404 personalizada.

## Variáveis de ambiente

Copie `.env.example` para `.env` e ajuste conforme necessário. Todas têm valor padrão sensato, então o servidor sobe sem `.env`.

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `NODE_ENV` | `development` | Use `production` para HSTS e cache de estáticos |
| `HOST` | `0.0.0.0` | Interface de escuta |
| `PORT` | `3000` | Porta HTTP |
| `DATABASE_PATH` | `./data/app.db` | Caminho do arquivo SQLite |
| `CACHE_TTL_HOURS` | `24` | Tempo que um dado positivo é considerado fresco |
| `NOT_FOUND_TTL_MINUTES` | `10` | Cache negativo para CNPJ inexistente |
| `STALE_RETRY_MINUTES` | `5` | Espera antes de tentar a fonte de novo quando ela falha |
| `RATE_LIMIT_MAX` | `30` | Consultas permitidas por IP na janela |
| `RATE_LIMIT_WINDOW_SECONDS` | `60` | Tamanho da janela do limite |
| `BRASILAPI_BASE_URL` | `https://brasilapi.com.br` | Base da API de dados |
| `UPSTREAM_TIMEOUT_MS` | `10000` | Timeout das chamadas à BrasilAPI |
| `APP_USER_AGENT` | `ConsultaCNPJ/1.0` | User-Agent enviado à fonte |
| `TRUST_PROXY` | `0` | Use `1` atrás de Caddy, Nginx, Render, Railway etc. |

## Endpoints

### `GET /api/cnpj/:cnpj`

Consulta uma empresa. Aceita CNPJ com ou sem pontuação. Valida os dígitos verificadores antes de chamar a fonte.

Resposta de sucesso (`200`):

```json
{
  "cnpj": "00000000000191",
  "cnpjFormatado": "00.000.000/0001-91",
  "cached": false,
  "stale": false,
  "warning": null,
  "fetchedAt": "2026-12-14T21:56:45.595Z",
  "consultedAt": "2026-12-14T21:56:46.000Z",
  "data": { "...": "dados completos da Receita Federal" }
}
```

Erros vêm sempre no formato `{ "error": { "code": "...", "message": "..." } }`:

| Status | Código | Situação |
| --- | --- | --- |
| `400` | `INVALID_CNPJ` | CNPJ malformado ou com dígito verificador errado |
| `404` | `NOT_FOUND` | CNPJ não existe na base |
| `429` | `RATE_LIMITED` | Passou do limite por IP |
| `502` | `UPSTREAM_UNAVAILABLE` | BrasilAPI fora do ar ou retornou erro |
| `502` | `UPSTREAM_INVALID` | BrasilAPI devolveu algo inesperado |
| `503` | `UPSTREAM_BUSY` | BrasilAPI respondendo `429` |
| `504` | `UPSTREAM_TIMEOUT` | BrasilAPI demorou além do timeout |

### `GET /api/overview`

Retorna a vitrine pública: total de empresas, total de consultas, últimas consultas e mais consultadas. Cache de 30 segundos.

### `GET /api/health`

Verifica se o banco responde. Usado pelo healthcheck do Docker.

## Como o cache funciona

Cada consulta passa por estas regras, em ordem:

1. **Cache negativo** — CNPJ que não existe fica 10 minutos marcado como ausente, sem bater na fonte de novo.
2. **Cache positivo** — dado com menos de 24h é servido direto do SQLite e incrementa o contador.
3. **Deduplicação** — duas requisições simultâneas do mesmo CNPJ viram uma única chamada à BrasilAPI.
4. **Fallback de erro** — se a fonte falhar e já existir um retrato salvo, serve esse retrato com `stale: true` e aviso na tela. Durante 5 minutos não tenta a fonte de novo para aquele CNPJ.
5. **Contador** — toda consulta bem-sucedida incrementa `search_count` e atualiza `last_searched_at`.

O banco guarda somente o CNPJ, o JSON público da empresa, quando foi buscado e os contadores. **Nenhum IP, cookie ou sessão é armazenado.** O limite por IP vive apenas na memória do processo.

## Deploy com Docker

```bash
docker compose up -d --build
```

O container escuta em `127.0.0.1:3000` e usa o volume `cnpj-data` para o SQLite. Coloque um proxy reverso com HTTPS na frente:

```caddyfile
cnpj.seudominio.com.br {
    reverse_proxy 127.0.0.1:3000
}
```

Com Caddy ou Nginx na frente, mantenha `TRUST_PROXY=1` para o limite por IP enxergar o IP real. Se o app estiver exposto direto, use `TRUST_PROXY=0`.

## Deploy no Vercel

O projeto já está adaptado para o Vercel (função serverless + frontend no CDN):

1. Envie o código para o GitHub.
2. Em [vercel.com/new](https://vercel.com/new), importe o repositório.
3. O Vercel detecta o Express em `src/index.js` sozinho — não configure build nem output.
4. Clique em **Deploy**. Nenhuma variável de ambiente é obrigatória.

O que muda no Vercel:

- `public/**` é servido pelo CDN; `express.static()` é ignorado pela plataforma.
- O banco vira memória (`DATABASE_PATH=:memory:` automático): a consulta funciona, mas cache, contadores e vitrine recomeçam quando a instância esfria.
- `TRUST_PROXY` é ligado automaticamente para o limite por IP ler o IP real.

Para persistência de cache e vitrine, prefira Railway/Render com disco, ou troque o banco por um serviço externo (ex.: Upstash Redis).

## Estrutura

```
consulta-cnpj/
├── src/            backend Node.js (ESM)
├── public/         frontend estático
├── test/           testes com node:test
├── Dockerfile
├── docker-compose.yml
└── .env.example
```

Detalhes de cada arquivo, fluxo de requisição e decisões técnicas estão em [`ARQUITETURA.md`](./ARQUITETURA.md).

## Aviso legal

Os dados são públicos e vêm da Receita Federal por meio da BrasilAPI, que podem estar defasados. Esta consulta é informativa e **não substitui certidões ou comprovantes oficiais**. O quadro societário contém dados pessoais públicos; use-os com finalidade legítima, conforme a LGPD. A BrasilAPI não permite varredura massiva automatizada — o cache e o limite por IP existem justamente para respeitar isso.
