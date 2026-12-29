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

Use Node.js 24.x. A aplicação usa o SQLite integrado ao Node (`node:sqlite`).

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

## Calendário econômico

O endpoint autenticado `/api/events` consulta a API pública da biquote (https://biquote.io/api/calendar), sem chave. Exibe somente eventos do Brasil (BR) e dos Estados Unidos (US), de importância média e alta do dia corrente no fuso `America/Sao_Paulo`, com valores anterior, previsto e divulgado, quando disponíveis. O horário exato só aparece quando o provedor o confirma. Próximos eventos: somente programados para o dia corrente, ainda sem resultado, com horário futuro ou a confirmar. Divulgados: somente eventos com resultado informado; eventos com horário passado e sem resultado ficam visíveis na subseção de eventos transcorridos, sem serem classificados falsamente como confirmados. Os títulos são traduzidos por um glossário local de termos econômicos, preservando o original para eventos sem tradução cadastrada. A consulta é compartilhada em cache por 30 segundos; em caso de erro, o cache do mesmo dia pode ser exibido por até 10 minutos, sinalizado como desatualizado. Sem dados válidos, a interface informa indisponibilidade (não utiliza dados simulados).

Antes de comercializar o painel, valide a cobertura, a latência e as condições de redistribuição do provedor. Os eventos podem não ter os mesmos níveis de importância que Profit/Investing e nomes inéditos podem exigir novas entradas no glossário.

Teste local: `node --test test/events.test.js`.

O servidor consulta todos os níveis de importância para BR/US e filtra localmente. Para os indicadores identificados no calendário de referência do usuário (Empréstimos Bancários do Brasil, Focus e Manufatura do Fed de Dallas), aplica-se uma classificação mínima de relevância do Radar de 2, 3 e 2 estrelas, respectivamente, quando o provedor atribui menos. A interface sinaliza os ajustes com `(Radar)`. Não são criados eventos ausentes na fonte. O log `[calendar] reference event coverage` registra mudanças na cobertura desses indicadores e permite identificar ausência ou divergência de classificação.

## Comparação com Investing.com (homologação)

A página /app inclui o widget oficial de calendário econômico do Investing.com em português, com parâmetros de Brasil (32), EUA (5), importância média/alta (2,3), agenda diária e seletor de fuso. O iframe só é carregado quando o usuário consulta os termos e aciona o botão de carregamento. O parâmetro de fuso foi adotado de um exemplo publicado do widget brasileiro e deve ser conferido no navegador (GMT-3 para Brasília). O calendário da biquote permanece abaixo para comparação. Os dados do iframe não alimentam o Radar Score nem o endpoint /api/events. Antes de disponibilizar comercialmente, confirme as condições do provedor. 
