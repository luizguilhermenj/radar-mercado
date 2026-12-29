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

## Calendário econômico híbrido

O endpoint autenticado `/api/events` consulta o Biquote (calendário geral, previsões quando disponíveis) e fontes complementares sem chave paga:

- FGV IBRE: agenda oficial do IGP-M; resultado mensal via BCB SGS 189, com alternativa de título da divulgação oficial datada.
- IBGE: API pública de releases para taxa de desocupação, com período de referência e horário oficial de publicação.
- BCB: agenda oficial de estatísticas monetárias e de crédito, com variação mensal calculada sobre a série SGS 20539; agenda Focus e confirmação do PDF da edição (sem transformar o relatório em um valor numérico).
- American Petroleum Institute: agenda WSB publicada em 10/11/2026, incluindo 29/12/2026 e 2027; horário aproximado convertido de Nova York para Brasília. Datas podem mudar e precisam ser atualizadas anualmente. Não acessa resultados reservados a assinantes.

O calendário mantém exclusivamente Brasil/EUA e médio/alto impacto do dia corrente em `America/Sao_Paulo`. As regras de relevância Radar complementam a importância do fornecedor. O IGP-M e o Focus não são descartados apenas porque o Biquote os classificou como baixos. Não cria resultados, datas ou previsões fictícias.

A consolidação usa país, dia, indicador canônico e período quando disponível. Para séries semelhantes, preserva diferenças mensal/anual e ajuste sazonal; eventos não mapeados só são fundidos quando o nome normalizado e horário/ID coincidem. Fonte oficial com valor disponível precede o Biquote, que complementa campos ausentes. As fontes são identificadas na interface. Verde/vermelho significam surpresa numérica acima/abaixo da previsão (não sinal direcional de WIN/WDO); sem previsão comparável, neutro. Os demais nomes usam glossário em português.

Cache compartilhado de 30 segundos e fallback individual do mesmo dia por até dez minutos; falha parcial aparece no status. Resultados não confirmados permanecem pendentes depois do horário. A agenda não implica garantia de cobertura completa ou igualdade das previsões com o Profit. Não há widget externo.

Testes: `node --test test/*.test.js`. A integração inicial cobre os indicadores brasileiros acima e agenda WSB; ampliar IBGE, FRED/BLS/EIA e cobertura de consenso exige validação adicional antes de redistribuição comercial.
