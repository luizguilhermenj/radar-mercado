const { translateEventName } = require('./event-names');
const COUNTRIES = new Set(['BR', 'US']);
// Minimum Radar classifications for releases explicitly identified as relevant
// in the user's reference calendar. Never invent a release or its values.
const relevance = [
  { country: 'BR', key: 'bank-lending', minimum: 2, matches: /\b(?:bank\s+(?:lending|loans|credit)|loans\s+outstanding|empr[eé]stimos\s+banc[aá]rios)\b/i },
  { country: 'BR', key: 'focus', minimum: 3, matches: /\bfocus\b/i },
  { country: 'US', key: 'dallas-fed-manufacturing', minimum: 2, matches: /\bdallas\s+fed\s+(?:manufacturing|business\s+activity)\b/i }
];

function relevanceRule(country, name) {
  return relevance.find(rule => rule.country === country && rule.matches.test(name));
}

function impactFor(row, country) {
  const providerImpact = { low: 1, medium: 2, high: 3 }[row.importance] || 0;
  const rule = relevanceRule(country, row.name);
  const impact = Math.max(providerImpact, rule?.minimum || 0);
  return { impact, providerImpact, impactBasis: impact > providerImpact ? 'radar' : 'biquote' };
}
const TIME_ZONE = 'America/Sao_Paulo';
const SOURCE = 'biquote';
const CACHE_MS = 30_000;
const RETRY_MS = 30_000;
const MAX_STALE_MS = 10 * 60_000;
const DAY_MS = 86_400_000;

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
});
const timeFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const countryNames = new Intl.DisplayNames(['pt-BR'], { type: 'region' });

function dayKey(date) {
  return dayFormat.format(date);
}

function flag(code) {
  return /^[A-Z]{2}$/.test(code)
    ? String.fromCodePoint(...[...code].map(letter => 127397 + letter.charCodeAt(0)))
    : '🌐';
}

function displayValue(value, unit, multiplier) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const suffix = { thousands: 'K', millions: 'M', billions: 'B', trillions: 'T' }[multiplier] || '';
  return String(value) + suffix + (unit === 'percent' ? '%' : '');
}

function normalizeEvents(rows, now) {
  if (!Array.isArray(rows)) throw new Error('Resposta inválida do calendário.');
  const today = dayKey(now);
  const seen = new Set();
  const events = [];
  for (const row of rows) {
    if (!row || row.type === 'holiday') continue;
    const country = String(row.countryCode || '').trim().toUpperCase();
    if (!COUNTRIES.has(country)) continue;
    if (typeof row.name !== 'string' || !row.name.trim() || typeof row.time !== 'string') continue;
    const relevance = impactFor(row, country);
    if (relevance.impact < 2) continue;
    const date = new Date(row.time);
    if (!Number.isFinite(date.getTime())) continue;
    const exact = row.timeMode === 'exact';
    if ((exact ? dayKey(date) : row.time.slice(0, 10)) !== today) continue;
    const id = String(row.id || [row.eventId, row.time, row.name].join(':'));
    if (seen.has(id)) continue;
    seen.add(id);
    const actual = displayValue(row.actual, row.unit, row.multiplier);
    events.push({
      id, event: translateEventName(row.name), eventOriginal: row.name.trim(), country, date: today,
      countryName: /^[A-Z]{2}$/.test(country) ? countryNames.of(country) : country,
      countryFlag: flag(country), ...relevance,
      time: exact ? timeFormat.format(date) : null,
      timestamp: exact ? date.toISOString() : null,
      actual, forecast: displayValue(row.forecast, row.unit, row.multiplier),
      previous: displayValue(row.previous, row.unit, row.multiplier),
      status: actual !== null ? 'released' : exact && date <= now ? 'pending' : 'scheduled'
    });
  }
  return events;
}

function snapshot(events, now, fetchedAt, stale = false) {
  const updated = events.filter(event => event.date === dayKey(now)).map(event => ({
    ...event,
    status: event.actual !== null ? 'released'
      : event.timestamp && Date.parse(event.timestamp) <= now.getTime() ? 'pending' : 'scheduled'
  }));
  const sortTime = event => event.timestamp ? Date.parse(event.timestamp) : Infinity;
  return {
    upcoming: updated.filter(event => event.status === 'scheduled').sort((a, b) => sortTime(a) - sortTime(b)),
    pending: updated.filter(event => event.status === 'pending').sort((a, b) =>
      Date.parse(b.timestamp) - Date.parse(a.timestamp)),
    released: updated.filter(event => event.status === 'released').sort((a, b) =>
      (b.timestamp ? Date.parse(b.timestamp) : 0) - (a.timestamp ? Date.parse(a.timestamp) : 0)),
    mode: stale ? 'cached-fallback' : 'live',
    source: SOURCE, timezone: TIME_ZONE, date: dayKey(now),
    updatedAt: new Date(fetchedAt).toISOString(), stale
  };
}

function createCalendarService({ fetchImpl = globalThis.fetch, clock = () => new Date() } = {}) {
  let cached = null;
  let inflight = null;
  let retryAfter = 0;
  let coverageSignature = null;
  async function refresh(now) {
    const day = dayKey(now);
    // Request a padded UTC window and filter by the actual local calendar day.
    // This also preserves date-only events without implying a release time.
    const midnightUtc = Date.parse(day + 'T00:00:00Z');
    const url = new URL('https://biquote.io/api/calendar');
    url.searchParams.set('from', new Date(midnightUtc - 4 * 3_600_000).toISOString());
    url.searchParams.set('to', new Date(midnightUtc + DAY_MS + 4 * 3_600_000).toISOString());
    // Fetch all provider impact levels for BR/US; apply our own medium/high rule locally.
    url.searchParams.set('countries', [...COUNTRIES].join(','));
    url.searchParams.set('limit', '500');
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error('Calendário indisponível (HTTP ' + response.status + ').');
    const rows = await response.json();
    // A full page could be truncated by the upstream; never claim completeness.
    if (Array.isArray(rows) && rows.length >= 500) throw new Error('Limite de eventos atingido.');
    const events = normalizeEvents(rows, now);
    // Only log changes in coverage for the three reference indicators so
    // holiday schedules, missing data and provider classifications are distinguishable.
    const coverage = relevance.map(rule => ({
      key: rule.key,
      rows: rows.filter(row => row && String(row.countryCode || '').trim().toUpperCase() === rule.country &&
        typeof row.name === 'string' && rule.matches.test(row.name)).map(row => ({
          name: row.name, time: row.time, impact: row.importance,
          hasActual: row.actual != null
        }))
    }));
    const signature = JSON.stringify([day, coverage]);
    if (signature !== coverageSignature) {
      console.info('[calendar] reference event coverage', JSON.stringify({ day, coverage }));
      coverageSignature = signature;
    }
    cached = { day, events, fetchedAt: clock().getTime() };
    retryAfter = 0;
    return snapshot(events, clock(), cached.fetchedAt);
  }
  function staleOrError(now) {
    if (cached && cached.day === dayKey(now) && now.getTime() - cached.fetchedAt <= MAX_STALE_MS) {
      return snapshot(cached.events, now, cached.fetchedAt, true);
    }
    throw new Error('Calendário econômico indisponível no momento.');
  }
  async function getEventsSnapshot() {
    const now = clock();
    if (cached && cached.day === dayKey(now) && now.getTime() - cached.fetchedAt < CACHE_MS) {
      return snapshot(cached.events, now, cached.fetchedAt);
    }
    if (inflight) return inflight;
    if (now.getTime() < retryAfter) return staleOrError(now);
    inflight = refresh(now)
      .catch((error) => {
        // Keep the actual provider/network failure in server logs; clients get a generic message.
        console.warn('[calendar] biquote refresh failed', {
          name: error?.name,
          message: error?.message,
          cause: error?.cause?.code || error?.code || null
        });
        retryAfter = clock().getTime() + RETRY_MS;
        return staleOrError(clock());
      })
      .finally(() => { inflight = null; });
    return inflight;
  }
  return { getEventsSnapshot };
}
const { getEventsSnapshot } = createCalendarService();
module.exports = { getEventsSnapshot, createCalendarService, normalizeEvents };
