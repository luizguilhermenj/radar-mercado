const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCalendarService, normalizeEvents } = require('../src/services/market/events');
const { translateEventName } = require('../src/services/market/event-names');
const now = new Date('2026-12-28T15:00:00Z');
const fixture = [
  { id:'1', name:'CPI', countryCode:'US', importance:'high', type:'indicator', timeMode:'exact', time:'2026-12-28T14:30:00Z', actual:0, forecast:1, previous:2, unit:'percent' },
  { id:'2', name:'GDP', countryCode:'BR', importance:'medium', type:'indicator', timeMode:'exact', time:'2026-12-28T16:00:00Z', actual:null, forecast:2 },
  { id:'3', name:'Low', countryCode:'US', importance:'low', timeMode:'exact', time:'2026-12-28T16:00:00Z' },
  { id:'4', name:'Yesterday local', countryCode:'BR', importance:'high', timeMode:'exact', time:'2026-12-28T02:00:00Z' },
  { id:'5', name:'Speech', countryCode:'US', importance:'medium', timeMode:'exact', time:'2026-12-28T14:00:00Z', actual:null },
  { id:'6', name:'Tentative', countryCode:'BR', importance:'medium', timeMode:'tentative', time:'2026-12-28T00:00:00Z', actual:null },
  { id:'8', name:'GDP', countryCode:'CN', importance:'high', timeMode:'exact', time:'2026-12-28T16:00:00Z' },
  { id:'9', name:'GDP', countryCode:'US', importance:'high', timeMode:'exact', time:'2026-12-29T04:00:00Z' },
  { id:'7', name:'Holiday', countryCode:'BR', importance:'medium', type:'holiday', timeMode:'date', time:'2026-12-28T00:00:00Z' }
];

test('normalizes medium and high events, local date, exact time and zero actual', () => {
  const events = normalizeEvents([...fixture, fixture[0]], now);
  assert.deepEqual(events.map(e => e.id), ['1','2','5','6']);
  assert.equal(events[0].actual, '0%');
  assert.equal(events[0].event, 'Índice de Preços ao Consumidor (CPI)');
  assert.equal(events[0].eventOriginal, 'CPI');
  assert.equal(events[0].time, '11:30');
  assert.equal(events[0].impact, 3);
  assert.equal(events[1].impact, 2);
  assert.equal(events[2].status, 'pending');
  assert.equal(events[3].time, null);
});

test('shares cache, classifies releases and exposes stale fallback without mocks', async () => {
  let clock = now;
  let calls = 0;
  let fail = false;
  const service = createCalendarService({
    clock: () => clock,
    fetchImpl: async url => {
      calls++;
      assert.equal(url.searchParams.has('importance'), false);
      assert.equal(url.searchParams.get('countries'), 'BR,US');
      if (fail) throw new Error('network');
      return { ok:true, json:async () => fixture };
    }
  });
  const [a,b] = await Promise.all([service.getEventsSnapshot(), service.getEventsSnapshot()]);
  assert.equal(calls,1);
  assert.deepEqual(a,b);
  assert.equal(a.mode,'live');
  assert.deepEqual(a.upcoming.map(e=>e.id),['2','6']);
  assert.deepEqual(a.released.map(e=>e.id),['1']);
  assert.deepEqual(a.pending.map(e=>e.id),['5']);
  fail = true;
  clock = new Date(now.getTime()+31000);
  const stale = await service.getEventsSnapshot();
  assert.equal(stale.stale,true);
  clock = new Date(now.getTime()+11*60000);
  await assert.rejects(service.getEventsSnapshot(), /indisponível/);
});

test('empty real calendar is valid and invalid payload fails', async () => {
  const make = rows => createCalendarService({ clock:()=>now, fetchImpl:async()=>({ok:true,json:async()=>rows}) });
  const empty = await make([]).getEventsSnapshot();
  assert.deepEqual(empty.upcoming, []);
  assert.deepEqual(empty.released, []);
  await assert.rejects(make({error:'bad'}).getEventsSnapshot(), /indisponível/);
});

test('translates common Brazilian and US releases without fabricating unknown names', () => {
  assert.equal(translateEventName('Bank Lending MoM (Nov)'), 'Empréstimos Bancários (mensal) (NOV)');
  assert.equal(translateEventName('BCB Focus Market Readout'), 'Relatório Focus do BCB');
  assert.equal(translateEventName('Goods Trade Balance Prelim (Nov)'), 'Balança Comercial de Bens preliminar (NOV)');
  assert.equal(translateEventName('Retail Inventories Ex Autos MoM'), 'Estoques do Varejo sem Automóveis (mensal)');
  assert.equal(translateEventName('Dallas Fed Manufacturing Index (Dec)'), 'Índice de Manufatura do Fed de Dallas (DEZ)');
  assert.equal(translateEventName('Payrolls Special Report'), 'Payrolls Special Report');
});

test('moves past scheduled events out of upcoming without marking them as released', async () => {
  let clock = now;
  const events = [{ id:'moving', name:'Payroll', countryCode:'US', importance:'high',
    timeMode:'exact', time:'2026-12-28T15:00:10Z', actual:null }];
  const service = createCalendarService({ clock:()=>clock,
    fetchImpl:async()=>({ok:true,json:async()=>events}) });
  assert.equal((await service.getEventsSnapshot()).upcoming.length, 1);
  clock = new Date(now.getTime()+15000);
  const after = await service.getEventsSnapshot();
  assert.equal(after.upcoming.length, 0);
  assert.equal(after.released.length, 0);
  assert.equal(after.pending.length, 1);
  events[0].actual = 0;
  clock = new Date(now.getTime()+31000);
  const published = await service.getEventsSnapshot();
  assert.equal(published.released.length, 1);
  assert.equal(published.upcoming.length, 0);
  assert.equal(published.pending.length, 0);
});

test('Focus report with no numeric result stays visible after scheduled time', async () => {
  const service = createCalendarService({ clock:()=>now,
    fetchImpl:async()=>({ok:true,json:async()=>[
      {id:'focus', name:'BCB Focus Market Readout', countryCode:'BR', importance:'high',
       type:'event', timeMode:'exact', time:'2026-12-28T11:30:00Z', actual:null, forecast:null}
    ]}) });
  const result = await service.getEventsSnapshot();
  assert.equal(result.pending.length, 1);
  assert.equal(result.pending[0].event, 'Relatório Focus do BCB');
  assert.equal(result.pending[0].time, '08:30');
  assert.equal(result.released.length, 0);
  assert.equal(result.upcoming.length, 0);
});

test('keeps benchmark BR/US releases when provider impact is low without admitting unrelated low-impact indicators', () => {
  const data = [
    { id:'bank', name:'Bank Lending MoM (Nov)', countryCode:'BR', importance:'low', type:'indicator', timeMode:'exact', time:'2026-12-28T11:30:00Z', actual:0.8, forecast:0.6, previous:0.4, unit:'percent' },
    { id:'focus', name:'BCB Focus Market Readout', countryCode:'BR', importance:'low', type:'event', timeMode:'exact', time:'2026-12-28T11:30:00Z' },
    { id:'dallas', name:'Dallas Fed Manufacturing Index', countryCode:'US', importance:'low', type:'indicator', timeMode:'exact', time:'2026-12-28T15:30:00Z' },
    { id:'other-bank', name:'Bank Lending', countryCode:'US', importance:'low', type:'indicator', timeMode:'exact', time:'2026-12-28T11:30:00Z' },
    { id:'low', name:'Other indicator', countryCode:'BR', importance:'low', timeMode:'exact', time:'2026-12-28T11:30:00Z' }
  ];
  const events = normalizeEvents(data, now);
  assert.deepEqual(events.map(e=>e.id), ['bank','focus','dallas']);
  assert.equal(events[0].actual, '0.8%');
  assert.equal(events[0].impact, 2);
  assert.equal(events[0].providerImpact, 1);
  assert.equal(events[0].impactBasis, 'radar');
  assert.equal(events[0].status, 'released');
  assert.equal(events[1].impact, 3);
  assert.equal(events[1].status, 'pending');
  assert.equal(events[2].impact, 2);
  assert.equal(events[2].status, 'scheduled');
  assert.deepEqual(normalizeEvents([], now), []);
});
