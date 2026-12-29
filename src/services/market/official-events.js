// Free sources, no Investing scraping. Each provider can fail independently.
// Only a dated official calendar or dated release creates an event.
const { clean } = require('./event-identity');
const dayFormat = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
const months = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const shortMonths = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const dayKey = date => dayFormat.format(date);
const brDate = day => day.split('-').reverse().join('/');
const value = text => { const n = Number(String(text ?? '').trim().replace(',','.')); return String(text ?? '').trim() && Number.isFinite(n) ? n : null; };
function textOf(html) {
  return String(html).replace(/<[^>]*>/g,' ').replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n)))
    .replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\u200b/g,'').replace(/\s+/g,' ').trim();
}
async function request(fetchImpl,url,as='json') {
  const res = await fetchImpl(new URL(url),{headers:{Accept:as==='json'?'application/json':'text/html'},signal:AbortSignal.timeout(7000)});
  if (!res.ok) throw new Error('HTTP '+res.status);
  return as==='json'?res.json():res.text();
}
function row({id,name,source,time,period,actual=null,previous=null,impact=2,published=false,sourceUrl}) {
  return {id,name,countryCode:'BR',importance:impact===3?'high':'medium',type:'indicator',timeMode:'exact',time,
    period,actual,previous,unit:'percent',source,published,sourceUrl};
}
function parseFgvCalendar(html, day) {
  if (!html.includes('views-field-field-divulgacao-data')) throw new Error('Estrutura do calendário FGV não reconhecida');
  for (const item of html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const raw=item[1];
    if (!raw.includes('views-field-field-divulgacao-data')) continue;
    const t=textOf(raw);
    const m=t.match(/(\d{2}\/\d{2}\/\d{4})\s+(\d{1,2})h(\d{2})?\s+IGP-M e os componentes[^]*?\b([a-z]{3})\/(\d{4})/i);
    if (!m || m[1]!==brDate(day)) continue;
    const month=shortMonths.indexOf(m[4].toLowerCase())+1;
    if (!month || Number(m[2])>23 || Number(m[3]||0)>59) continue;
    return {time:day+'T'+m[2].padStart(2,'0')+':'+(m[3]||'00')+':00-03:00',period:m[5]+'-'+String(month).padStart(2,'0')};
  }
  return null;
}
function sgsPoint(data, period) {
  return value(data.find(p => typeof p.data==='string' && p.data.slice(6)+'-'+p.data.slice(3,5)===period)?.valor);
}
function previousMonth(period) {
  const d=new Date(period+'-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth()-1); return d.toISOString().slice(0,7);
}
async function fgvProvider(fetchImpl, now) {
  const url='https://portalibre.fgv.br/calendario-de-divulgacao?field_indice_target_id=128';
  const day=dayKey(now);
  const html=await request(fetchImpl,url,'text');
  const event=parseFgvCalendar(html,day);
  if (!event) return [];
  let actual=null,previous=null;
  try {
    const data=await request(fetchImpl,'https://api.bcb.gov.br/dados/serie/bcdata.sgs.189/dados/ultimos/4?formato=json');
    if (!Array.isArray(data)) throw new Error('SGS inválido');
    if (now>=new Date(event.time)) actual=sgsPoint(data,event.period);
    previous=sgsPoint(data,previousMonth(event.period));
  } catch (err) { console.warn('[calendar] SGS IGP-M:',err.message); }
  // SGS may lag. The official FGV calendar also exposes dated releases.
  if (actual===null && now>=new Date(event.time)) {
    for (const item of html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
      if (!item[1].includes('datetime="'+day+'T')) continue;
      const m=textOf(item[1]).match(/\bIGP-M\s+(sobe|cai|recua|avança|varia|registra alta de|registra queda de)\s+(-?\d+(?:[,.]\d+)?)%\s+em\s+([a-zç]+)/i);
      if (!m || clean(m[3])!==clean(months[Number(event.period.slice(5))-1])) continue;
      const n=value(m[2]); if(n!==null) actual=/cai|recua|queda/i.test(m[1])?-Math.abs(n):n;
      if (actual!==null) break;
    }
  }
  return [row({id:'fgv:igpm:'+event.period,name:'Inflação IGP-M (mensal)',source:'FGV/SGS',sourceUrl:url,...event,actual,previous,impact:3})];
}
function parseIbgeReleases(payload,day) {
  if (!Array.isArray(payload?.items)) throw new Error('Resposta IBGE inválida');
  const result=[];
  for(const item of payload.items) {
    if (item.tipo!=='Release') continue;
    const stamp=String(item.data_publicacao||'').match(/^(\d{2}\/\d{2}\/\d{4}) (\d{2}:\d{2}:\d{2})$/);
    if (!stamp || stamp[1]!==brDate(day)) continue;
    const title=textOf(item.titulo||'');
    const m=title.match(/^Taxa de desocupação (?:é de|fica em|atinge|cai para|sobe para)\s+(\d+(?:[,.]\d+)?)%.*\btrimestre encerrado em\s+([a-zç]+)/i);
    if(!m) continue;
    const month=months.findIndex(x=>clean(x)===clean(m[2]))+1;
    if(!month) continue;
    const year=Number(day.slice(0,4))-(month>Number(day.slice(5,7))?1:0);
    const actual=value(m[1]); if(actual===null)continue;
    result.push(row({id:'ibge:unemployment:'+item.id,name:'Taxa de Desemprego',source:'IBGE',
      sourceUrl:item.link,time:day+'T'+stamp[2]+'-03:00',period:year+'-'+String(month).padStart(2,'0'),actual,impact:3}));
  }
  return result;
}
async function ibgeProvider(fetchImpl,now){
  const data=await request(fetchImpl,'https://servicodados.ibge.gov.br/api/v3/noticias/?qtd=20&tipo=release');
  return parseIbgeReleases(data,dayKey(now)).filter(r=>new Date(r.time)<=now);
}
module.exports={fgvProvider,ibgeProvider,parseFgvCalendar,parseIbgeReleases,sgsPoint,previousMonth,request,row,dayKey,textOf,value};

async function bcbCalendar(fetchImpl,now,list) {
  const day=dayKey(now);
  const end=new Date(day.slice(0,7)+'-01T00:00:00Z'); end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);
  const url=new URL('https://www.bcb.gov.br/api/servico/sitebcb/calendario/anual');
  url.searchParams.set('inicioAgenda',"'"+day.slice(0,7)+"-01'");
  url.searchParams.set('fimAgenda',"'"+end.toISOString().slice(0,10)+"'");
  url.searchParams.set('lista',list);
  const data=await request(fetchImpl,url);
  if (!Array.isArray(data?.conteudo)) throw new Error('Agenda BCB inválida');
  return data.conteudo.filter(e=>e.dataEvento && Number.isFinite(Date.parse(e.dataEvento)) && dayKey(new Date(e.dataEvento))===day && e.diaInteiro==='Não');
}
async function bcbCreditProvider(fetchImpl,now) {
  const list=await bcbCalendar(fetchImpl,now,'Estatísticas monetárias e de crédito');
  const events=[];
  for(const event of list) {
    if(!/estatisticas monetarias e de credito/.test(clean(event.evento)))continue;
    const ref=clean(textOf(event.descricao)).match(/referencia\s+([a-z]+)\s+de\s+(\d{4})/);
    if(!ref)continue;
    const month=months.findIndex(x=>clean(x)===ref[1])+1;
    if (!month)continue;
    const period=ref[2]+'-'+String(month).padStart(2,'0');
    let actual=null,previous=null;
    try{
      const data=await request(fetchImpl,'https://api.bcb.gov.br/dados/serie/bcdata.sgs.20539/dados/ultimos/5?formato=json');
      if(!Array.isArray(data))throw new Error('SGS inválido');
      const prior=previousMonth(period);
      const growth=(a,b)=>a!==null && b>0?Math.round((a/b-1)*1000)/10:null;
      if(now>=new Date(event.dataEvento))actual=growth(sgsPoint(data,period),sgsPoint(data,prior));
      previous=growth(sgsPoint(data,prior),sgsPoint(data,previousMonth(prior)));
    }catch(err){console.warn('[calendar] SGS crédito:',err.message);}
    events.push(row({id:'bcb:credit:'+period,name:'Empréstimos Bancários (mensal)',source:'BCB',sourceUrl:'https://www.bcb.gov.br/estatisticas/estatisticasmonetariascredito',time:event.dataEvento,period,actual,previous}));
  }
  return events;
}
async function bcbFocusProvider(fetchImpl,now) {
  const list=await bcbCalendar(fetchImpl,now,'Focus');
  const events=[];
  for(const event of list) {
    if(!/relatorio focus/.test(clean(event.evento)))continue;
    let published=false;
    let sourceUrl='https://www.bcb.gov.br/publicacoes/focus';
    if(now>=new Date(event.dataEvento)){
      // The Focus reference date is the previous Friday, or earlier on holidays.
      const friday=new Date(dayKey(now)+'T00:00:00Z');
      friday.setUTCDate(friday.getUTCDate()-1);
      while(friday.getUTCDay()!==5)friday.setUTCDate(friday.getUTCDate()-1);
      for(let offset=0;offset<3;offset++){
        const d=new Date(friday);d.setUTCDate(d.getUTCDate()-offset);
        const url='https://www.bcb.gov.br/content/focus/focus/R'+d.toISOString().slice(0,10).replace(/-/g,'')+'.pdf';
        try {
          const res=await fetchImpl(new URL(url),{method:'HEAD',signal:AbortSignal.timeout(3000)});
          if(res.ok && /application\/pdf/i.test(res.headers.get('content-type')||'')){published=true;sourceUrl=url;break;}
        }catch{}
      }
    }
    events.push(row({id:'bcb:focus:'+dayKey(now),name:'Relatório Focus do BCB',source:'BCB',sourceUrl,time:event.dataEvento,published,impact:3}));
  }
  return events;
}
Object.assign(module.exports,{bcbCreditProvider,bcbFocusProvider,bcbCalendar});
