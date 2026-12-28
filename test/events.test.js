const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCalendarService, normalizeEvents } = require('../src/services/market/events');
const now = new Date('2026-12-28T15:00:00Z');
const fixture = [
  { id:'1', name:'CPI', countryCode:'US', importance:'high', type:'indicator', timeMode:'exact', time:'2026-12-28T14:30:00Z', actual:0, forecast:1, previous:2, unit:'percent' },
  { id:'2', name:'GDP', countryCode:'BR', importance:'medium', type:'indicator', timeMode:'exact', time:'2026-12-28T16:00:00Z', actual:null, forecast:2 },
  { id:'3', name:'Low', countryCode:'US', importance:'low', timeMode:'exact', time:'2026-12-28T16:00:00Z' },
  { id:'4', name:'Yesterday local', countryCode:'BR', importance:'high', timeMode:'exact', time:'2026-12-28T02:00:00Z' },
  { id:'5', name:'Speech', countryCode:'US', importance:'medium', timeMode:'exact', time:'2026-12-28T14:00:00Z', actual:null },
  { id:'6', name:'Tentative', countryCode:'BR', importance:'medium', timeMode:'tentative', time:'2026-12-28T00:00:00Z', actual:null },
  { id:'7', name:'Holiday', countryCode:'BR', importance:'medium', type:'holiday', timeMode:'date', time:'2026-12-28T00:00:00Z' }
];

test('normalizes medium and high events, local date, exact time and zero actual', () => {
  const events = normalizeEvents([...fixture, fixture[0]], now);
  assert.deepEqual(events.map(e => e.id), ['1','2','5','6']);
  assert.equal(events[0].actual, '0%');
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
      assert.equal(url.searchParams.get('importance'), 'medium');
      if (fail) throw new Error('network');
      return { ok:true, json:async () => fixture };
    }
  });
  const [a,b] = await Promise.all([service.getEventsSnapshot(), service.getEventsSnapshot()]);
  assert.equal(calls,1);
  assert.deepEqual(a,b);
  assert.equal(a.mode,'live');
  assert.deepEqual(a.upcoming.map(e=>e.id),['2','6']);
  assert.deepEqual(a.released.map(e=>e.id),['1','5']);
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
