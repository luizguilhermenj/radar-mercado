# Radar Mercado

Projeto do radar/dashboard do índice com:

- login com sessão
- painel principal do radar
- área administrativa para criação e manutenção de usuários
- backend Express organizado em `src/`
- banco SQLite local para autenticação
- cache de cotações para reduzir chamadas externas

## Estrutura

```text
src/
  app.js
  server.js
  config/
  db/
  middleware/
  routes/
  services/
  utils/

views/
  login.html
  app.html
  admin.html

public/
  assets/
    css/
    js/

data/
  auth.db
```

## Rodar local

Use Node.js 24.x. O módulo nativo better-sqlite3 precisa ser instalado com a mesma versão de Node usada para iniciar o servidor.

```bash
npm ci
npm start
```

## Render

- Build Command `npm ci`
- Start Command `npm start`
- Se `NODE_VERSION` estiver definido no painel, use `24.x` ou remova a variável para respeitar o `package.json`.
- Ao mudar de versão do Node, use **Manual Deploy → Clear build cache & deploy**.

## Variáveis opcionais

Copie `.env.example` se quiser personalizar:

- `PORT`
- `SESSION_SECRET`
- `MASTER_USERNAME`
- `MASTER_PASSWORD`
- `MARKET_CACHE_TTL_MS`
- `MARKET_REQUEST_TIMEOUT_MS`

## Observações

- `data/auth.db` é um banco local e não deve ser versionado em produção.
- o projeto agora usa apenas `src/server.js` como entrada.
- arquivos legados duplicados da raiz foram removidos para evitar editar a versão errada.
