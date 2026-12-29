const {test}=require('node:test');
const assert=require('node:assert/strict');
const {normalizeEvents,createCalendarService}=require('../src/services/market/events');
const {mergeEvents,surprise}=require('../src/services/market/event-identity');
const {parseFgvCalendar,parseIbgeReleases}=require('../src/services/market/official-events');
const {apiOilProvider}=require('../src/services/market/api-oil-schedule');
const now=new Date('2026-12-29T16:00:00Z');
const base={countryCode:'BR',timeMode:'exact',time:'2026-12-29T11:00:00Z',importance:'low',unit:'percent',period:'2026-12-01T00:00:00Z'};
test('same indicator across providers merges despite different names/id; official value and provider forecast survive',()=>{
  const result=mergeEvents(normalizeEvents([
    {...base,id:'b',name:'FGV IGP-M Inflation Index m/m',actual:0.4,forecast:0.12},
    {...base,id:'f',name:'Inflação IGP-M (mensal)',source:'FGV/SGS',actual:0.43,previous:1.24}
  ],now));
  assert.equal(result.length,1);assert.equal(result[0].actual,'0.43%');assert.equal(result[0].forecast,'0.12%');
  assert.deepEqual(result[0].sources,['biquote','FGV/SGS']);assert.equal(result[0].actualSource,'FGV/SGS');assert.equal(result[0].forecastSource,'biquote');
});
test('does not combine different reference periods or seasonally adjusted series',()=>{
  const rows=[
    {...base,id:'a',name:'IGP-M m/m',period:'2026-11'},
    {...base,id:'b',name:'IGP-M m/m',period:'2026-12'},
    ...['y/y','n.s.a. m/m','s.a. m/m'].map((s,i)=>({...base,id:'us'+i,countryCode:'US',importance:'medium',name:'S&P/CS HPI Composite-20 '+s}))
  ];
  assert.equal(mergeEvents(normalizeEvents(rows,now)).length,5);
});
test('surprise is numerical and accounts for units; missing forecast stays neutral',()=>{
  assert.equal(surprise('0,43%','1%'),-1);assert.equal(surprise('0%','-1%'),1);
  assert.equal(surprise('1M','1000K'),0);assert.equal(surprise('1%',null),null);
  assert.equal(surprise('1%','1'),null);
});
test('official FGV calendar requires exact dated release and reference month',()=>{
  const html='<li><div class="views-field-field-divulgacao-data">29/12/2026</div><div>08h</div><span>IGP-M e os componentes: IPA-M e IPC-M - Dez/2026</span></li>';
  assert.deepEqual(parseFgvCalendar(html,'2026-12-29'),{time:'2026-12-29T08:00:00-03:00',period:'2026-12'});
  assert.equal(parseFgvCalendar(html,'2026-12-28'),null);
});
test('IBGE dated press release extracts actual and reference period but no invented forecast',()=>{
  const items=[{id:1,tipo:'Release',titulo:'Taxa de desocupação é de 5,0% e taxa de subutilização é de 12,7% no trimestre encerrado em novembro',data_publicacao:'29/12/2026 09:00:00'}];
  const [row]=parseIbgeReleases({items},'2026-12-29');
  assert.equal(row.actual,5);assert.equal(row.period,'2026-11');assert.equal(row.time,'2026-12-29T09:00:00-03:00');
  assert.equal(row.forecast,undefined);
});
test('independent source failure does not erase official releases',async()=>{
  const service=createCalendarService({clock:()=>now,fetchImpl:async()=>{throw Error('offline')},
    supplementalProviders:{FGV:async()=>[{...base,id:'f',name:'IGP-M m/m',source:'FGV/SGS',actual:0.43}]}});
  const s=await service.getEventsSnapshot();assert.equal(s.released.length,1);
  assert.equal(s.sourceStatus.biquote,'unavailable');assert.equal(s.sourceStatus.FGV,'live');
});
test('official US oil agenda converts New York summer/winter hours and never invents results',async()=>{
  const [winter]=await apiOilProvider(null,now);assert.equal(winter.time,'2026-12-29T21:30:00Z');assert.equal(winter.actual,null);
  const [summer]=await apiOilProvider(null,new Date('2027-07-07T16:00:00Z'));assert.equal(summer.time,'2027-07-07T20:30:00Z');
  assert.deepEqual(await apiOilProvider(null,new Date('2026-12-30T16:00:00Z')),[]);
});
