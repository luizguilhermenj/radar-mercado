// Official WSB schedule published 2026-11-10; dates can change. Refresh annually.
const schedule = new Set(['2026-12-29', '2027-01-05', '2027-01-12', '2027-01-20', '2027-01-26', '2027-02-02', '2027-02-09', '2027-02-17', '2027-02-23', '2027-03-02', '2027-03-09', '2027-03-16', '2027-03-23', '2027-03-30', '2027-04-06', '2027-04-13', '2027-04-20', '2027-04-27', '2027-05-04', '2027-05-11', '2027-05-18', '2027-05-25', '2027-06-02', '2027-06-08', '2027-06-15', '2027-06-22', '2027-06-29', '2027-07-07', '2027-07-13', '2027-07-20', '2027-07-27', '2027-08-03', '2027-08-10', '2027-08-17', '2027-08-24', '2027-08-31', '2027-09-08', '2027-09-14', '2027-09-21', '2027-09-28', '2027-10-05', '2027-10-13', '2027-10-19', '2027-10-26', '2027-11-02', '2027-11-09', '2027-11-16', '2027-11-23', '2027-11-30', '2027-12-07', '2027-12-14', '2027-12-21', '2027-12-28', '2028-01-04']);
const {dayKey}=require('./official-events');
const sourceUrl='https://www.api.org/-/media/Files/Publications/wsb_2027_schedule.pdf';
async function apiOilProvider(_fetch,now) {
  const day=dayKey(now);
  if(!schedule.has(day))return [];
  // New York observes daylight saving. Published time is approximate (16:30 ET).
  const offset=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',timeZoneName:'shortOffset'})
    .formatToParts(new Date(day+'T18:00:00Z')).find(p=>p.type==='timeZoneName').value;
  const hour=16-Number(offset.replace('GMT',''));
  return [{id:'api:wsb:'+day,name:'Estoques de Petróleo Bruto (API)',countryCode:'US',importance:'medium',
    type:'indicator',timeMode:'exact',time:day+'T'+String(hour).padStart(2,'0')+':30:00Z',source:'API (agenda)',
    sourceUrl,actual:null,forecast:null,previous:null,timeApproximate:true}];
}
module.exports={apiOilProvider};
