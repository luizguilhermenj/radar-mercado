// Keep distinct series (monthly vs annual, API vs EIA, etc.) separate.
const canonical = [
  ['BR','igpm-mom', /\b(?:igp[ -]?m|indice geral de precos.?mercado)\b/, 'Inflação IGP-M (mensal)', 3],
  ['BR','focus', /\bfocus\b/, 'Relatório Focus do BCB', 3],
  ['BR','bank-lending-mom', /\b(?:bank (?:lending|loans|credit)|loans outstanding|emprestimos bancarios)\b/, 'Empréstimos Bancários (mensal)', 2],
  ['BR','unemployment', /\b(?:unemployment rate|taxa de desemprego|taxa de desocupacao)\b/, 'Taxa de Desemprego', 3],
  ['US','case-shiller', /\b(?:case[ -]?shiller|s&p\s*\/\s*cs|s&p\s*cs)\b/, 'Índice de Preços de Imóveis S&P/CS', 2],
  ['US','oil-api', /(?:\bapi\b.*\b(?:crude|oil|petroleo)\b|\b(?:crude|oil|petroleo)\b.*\bapi\b)/, 'Estoques de Petróleo Bruto (API)', 2],
  ['US','oil-eia', /(?:\beia\b.*\b(?:crude|oil|petroleo)\b|\b(?:crude|oil|petroleo)\b.*\beia\b)/, 'Estoques de Petróleo Bruto (EIA)', 2]
];
function clean(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g,' ').trim();
}
function frequency(name) {
  if (/\b(?:yoy|y\/y|annual|anual|year over year|12 meses)\b/.test(name)) return 'annual';
  if (/\b(?:mom|m\/m|monthly|mensal|month over month)\b/.test(name)) return 'monthly';
  if (/\b(?:qoq|quarterly|trimestral)\b/.test(name)) return 'quarterly';
  return '';
}
function identify(country, name) {
  const n = clean(name);
  const f = frequency(n);
  const match = canonical.find(([c,,pattern]) => c === country && pattern.test(n));
  if (!match) return null;
  let [,key,,title,impact] = match;
  if (['igpm-mom','bank-lending-mom'].includes(key)) {
    if (f && f !== 'monthly') return null;
    // Previews are distinct releases, never merge with the final monthly number.
    if (/\b(?:prelim|preliminar|preview|previa|decendio|flash)\b/.test(n)) return null;
  }
  if (key === 'case-shiller') {
    if (!f || !/\b20\b/.test(n)) return null;
    key += '-' + f + (/(?:\bsa\b|\bs\.a\.|seasonally adjusted)/.test(n) && !/(?:\bnsa\b|\bn\.s\.a\.|unadjusted)/.test(n) ? '-sa' : '-nsa');
    title += ' Composto-20 (' + (f === 'annual' ? 'anual' : 'mensal') + ')';
    if (key.endsWith('-sa')) { title += ' com ajuste sazonal'; impact = 0; }
  }
  return {key,title,impact};
}
const monthNames = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const enMonths = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function periodFor(event) {
  if (event.period) return String(event.period).slice(0,7);
  const match = clean(event.eventOriginal).match(/\((jan|feb|fev|mar|apr|abr|may|mai|jun|jul|aug|ago|sep|set|oct|out|nov|dec|dez)(?:\s+(\d{4}))?\)/);
  if (!match) return null;
  const month = (monthNames.includes(match[1]) ? monthNames : enMonths).indexOf(match[1])+1;
  const year = Number(match[2] || event.date.slice(0,4)) - (!match[2] && month > Number(event.date.slice(5,7)) ? 1 : 0);
  return year + '-' + String(month).padStart(2,'0');
}
function mergeEvents(events) {
  const result = [];
  for (const input of events) {
    const known = identify(input.country, input.eventOriginal || input.event);
    const period = periodFor(input);
    const event = {...input, indicatorKey: known?.key || clean(input.eventOriginal || input.event), period,
      sources: input.sources || [input.source || 'biquote']};
    if (known) event.event = known.title;
    const matches = result.filter(other => other.country === event.country && other.date === event.date &&
      other.indicatorKey === event.indicatorKey &&
      (!other.period || !period || other.period === period) &&
      (known || other.id === event.id || (event.timestamp && other.timestamp === event.timestamp)));
    // Ambiguous unmatched reference periods: do not guess.
    const other = matches.length === 1 ? matches[0] : null;
    if (!other) { result.push(event); continue; }
    const priority = e => e.source && e.source !== 'biquote' ? 2 : 1;
    const preferred = priority(event) > priority(other) ? event : other;
    const secondary = preferred === event ? other : event;
    const actualOwner = preferred.actual != null ? preferred : secondary;
    const forecastOwner = preferred.forecast != null ? preferred : secondary;
    const previousOwner = preferred.previous != null ? preferred : secondary;
    const timeOwner = preferred.timestamp && (!preferred.timeApproximate || !secondary.timestamp) ? preferred : secondary;
    Object.assign(other, {...secondary, ...preferred,
      id: other.id, period: preferred.period || secondary.period,
      timestamp: timeOwner.timestamp || null,
      time: timeOwner.time || null, timeApproximate: Boolean(timeOwner.timeApproximate),
      actual: actualOwner.actual ?? null, actualSource: actualOwner.actual != null ? actualOwner.actualSource || actualOwner.source : null,
      forecast: forecastOwner.forecast ?? null, forecastSource: forecastOwner.forecast != null ? forecastOwner.forecastSource || forecastOwner.source : null,
      previous: previousOwner.previous ?? null, published: Boolean(preferred.published || secondary.published),
      impact: Math.max(preferred.impact,secondary.impact),
      sources: [...new Set([...other.sources,...event.sources])],
    });
  }
  return result;
}
// Compare numeric surprises, not market direction. Never compare mismatched units.
function surprise(actual, forecast) {
  const parse = value => {
    const m = String(value ?? '').trim().match(/^([+-]?\d+(?:[.,]\d+)?)([KMBT]?)(%?)$/i);
    if (!m) return null;
    return {value:Number(m[1].replace(',','.')) * ({K:1e3,M:1e6,B:1e9,T:1e12}[m[2].toUpperCase()] || 1),unit:m[3]};
  };
  const a = parse(actual), b = parse(forecast);
  if (!a || !b || a.unit !== b.unit) return null;
  return Math.abs(a.value-b.value) <= 1e-10 * Math.max(1,Math.abs(a.value),Math.abs(b.value)) ? 0 : a.value>b.value ? 1 : -1;
}
module.exports = { identify, mergeEvents, surprise, clean };
