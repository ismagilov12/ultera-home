(() => {
  'use strict';
  const root=document.getElementById('ultera-finance');
  const nav=document.querySelector('#nav a[data-page="finance"]');
  if(!root||!nav)return;
  const statuses={requested:'Заявка',paid:'Підтверджено',partial:'Частково',unverified:'До звірки'};
  const limits={DATE_RANGE:'Оберіть коректний період до 366 днів.',NARROW_RANGE:'Забагато записів. Звузьте період.',
    LEDGER_NOT_CONFIGURED:'Сховище реєстру ще не підключено.',FINANCE_LOCKED:'Фінансовий розділ ще не активовано.',
    AUTH:'Сесію завершено. Увійдіть в адмінку ще раз.',OWNER_REQUIRED:'Цей реєстр доступний лише власнику ULTERA.',
    LEDGER_UNAVAILABLE:'Не вдалося завантажити реєстр. Суми не підставлено.'};
  const kyiv=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit',day:'2-digit'});
  const uk=new Intl.DateTimeFormat('uk-UA',{timeZone:'UTC',day:'2-digit',month:'2-digit',year:'numeric'});
  const cmp=new Intl.Collator('uk-UA',{numeric:true,sensitivity:'base'});
  const dateToday=()=>kyiv.format(new Date());
  const offset=(date,days)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
  const asDate=d=>d?uk.format(new Date(d+'T12:00:00Z')):'—';
  const n=x=>x==null||x===''?null:Number(x);
  const nf=new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2,minimumFractionDigits:2});
  const money=(x,c='UAH')=>x==null?'—':nf.format(x/100)+(c==='UAH'?' ₴':' '+c);
  const add=(a,b)=>a+b;
  const fold=s=>String(s??'').trim().replace(/\s+/g,' ').toLocaleLowerCase('uk-UA');
  const partyLabel=row=>row.party?.trim().replace(/\s+/g,' ')||(row.kind==='procurement'?'Постачальник не визначений':'Не зазначено');
  const available=()=>typeof SESSION!=='undefined'&&!!SESSION?.access_token;
  let rows=null,currentRange=null,part='',selectedCurrency='UAH',status='',search='';
  let request=0,busy=false,controller=null;
  root.innerHTML='<header class="uf-head"><div><div class="uf-eyebrow"><span></span> ULTERA / ОБЛІК</div><h1>Фінанси</h1><p>Закупівлі за постачальниками. Рахунки та підтверджені оплати окремо.</p></div><span class="uf-owner">Доступ власника <b>·</b> Лише перегляд</span></header>'+
    '<form class="uf-toolbar" id="uf-dates"><div class="uf-presets"><button type="button" data-uf-preset="30" aria-pressed="true">Останні 30 днів</button><button type="button" data-uf-preset="month" aria-pressed="false">Цей місяць</button></div>'+
    '<label>Від <input id="uf-from" type="date" required></label><label>До <input id="uf-to" type="date" required></label><button class="uf-primary" type="submit" id="uf-apply">Показати</button><button type="button" class="uf-refresh" id="uf-refresh" aria-label="Оновити фінанси">Оновити ↻</button></form>'+
    '<p id="uf-message" class="uf-message" role="status" hidden></p><div id="uf-data" hidden>'+
    '<div class="uf-period"><span id="uf-range"></span><label id="uf-currency-wrap">Валюта <select id="uf-currency" aria-label="Валюта реєстру"></select></label></div>'+
    '<div class="uf-metrics" id="uf-metrics"></div>'+
    '<section id="uf-suppliers" class="uf-panel" aria-labelledby="uf-supplier-head"><div class="uf-section-head"><div><p class="uf-eyebrow">ЗАКУПІВЛІ</p><h2 id="uf-supplier-head">За постачальниками</h2></div><span>Оберіть постачальника, щоб відфільтрувати записи</span></div><div id="uf-groups" class="uf-groups"></div></section>'+
    '<section class="uf-panel" aria-labelledby="uf-ledger-head"><div class="uf-section-head"><div><p class="uf-eyebrow">ДЖЕРЕЛА ТА СТАТУСИ</p><h2 id="uf-ledger-head">Реєстр закупівель</h2></div><span id="uf-count" aria-live="polite"></span></div>'+
    '<div class="uf-filters"><label>Пошук <input id="uf-search" type="search" placeholder="Постачальник або опис"></label><label>Статус <select id="uf-status"><option value="">Усі статуси</option><option value="paid">Підтверджено</option><option value="partial">Частково</option><option value="requested">Заявка</option><option value="unverified">До звірки</option></select></label><button id="uf-part" type="button" hidden></button></div>'+
    '<div class="uf-table-wrap"><table aria-describedby="uf-basis"><thead><tr><th scope="col">Дата запису</th><th scope="col" id="uf-party-head">Постачальник / опис</th><th scope="col">Статус</th><th scope="col" class="uf-num">Сума запису</th><th scope="col" class="uf-num">Підтверджено</th></tr></thead><tbody id="uf-rows"></tbody></table></div><p id="uf-empty" class="uf-empty" hidden></p>'+
    '<p id="uf-basis" class="uf-footnote">До підсумку входять лише внесені платежі з підтвердженням і датою оплати у вибраному періоді. Заявки, невідомі суми й неперевірені записи не зараховуються як оплата. Це не банківська виписка.</p></section></div>';
  const el=id=>root.querySelector('#'+id);
  const element=(tag,value,cls)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(value!=null)node.textContent=String(value);return node;};
  const between=(d,range)=>d&&d>=range.from&&d<=range.to;
  const paidIn=(row,range)=>between(row.paid_on,range)?n(row.paid_minor):null;
  const invoicedIn=(row,range)=>between(row.occurred_on,range)?n(row.amount_minor):null;
  const pending=(row,range)=>between(row.occurred_on,range)&&(
    row.status==='requested'||row.status==='unverified'||row.status==='partial'
  );
  const sourcesLink=(u)=>{
    try{
      const v=new URL(u);
      if(v.protocol!=='https:'||v.username||v.password||v.port)return null;
      const tg=v.hostname==='t.me'&&/^\/(?:c\/\d+(?:\/\d+){1,2}|[A-Za-z0-9_]+\/\d+)\/?$/.test(v.pathname)&&!v.search&&!v.hash;
      const web=v.hostname==='web.telegram.org'&&/^\/[ak]\/$/.test(v.pathname)&&/^#-?\d+(?:[/?][a-zA-Z0-9_\/=&-]+)?$/.test(v.hash)&&!v.search;
      return tg||web?v.href:null;
    }catch{return null;}
  };
  function datePreset(type){
    const today=dateToday();
    el('uf-from').value=type==='month'?today.slice(0,7)+'-01':offset(today,-29);
    el('uf-to').value=today;
    root.querySelectorAll('[data-uf-preset]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.ufPreset===type)));
  }
  datePreset('30');
  function notice(message,bad=false){const e=el('uf-message');e.textContent=message;e.hidden=!message;e.dataset.kind=bad?'error':'info';}
  function metric(title,val,hint,tone=''){
    const article=element('article',null,'uf-card'+(tone?' '+tone:''));
    article.append(element('h2',title),element('strong',val),element('p',hint));return article;
  }
  function render(){
    if(rows===null||!currentRange){el('uf-data').hidden=true;return;}
    const currency=selectedCurrency,range=currentRange;
    const set=rows.filter(r=>r.currency===currency);
    const receipts=set.map(r=>paidIn(r,range)).filter(x=>x!=null);
    const invoices=set.map(r=>invoicedIn(r,range)).filter(x=>x!=null);
    const open=set.filter(r=>pending(r,range));
    const unknown=set.filter(r=>between(r.occurred_on,range)&&r.amount_minor==null&&r.paid_minor==null);
    el('uf-range').textContent=asDate(range.from)+' — '+asDate(range.to)+' · '+rows.length+' записів у реєстрі';
    el('uf-metrics').replaceChildren(
      metric('Підтверджені оплати',receipts.length?money(receipts.reduce(add,0),currency):'—',receipts.length+' оплат за датою підтвердження','uf-green'),
      metric('Рахунки та заявки',invoices.length?money(invoices.reduce(add,0),currency):'—',invoices.length+' відомих сум за датою запису'),
      metric('До звірки',set.length?String(open.length):'—','Заявки, неперевірені та часткові'),
      metric('Сума не визначена',set.length?String(unknown.length):'—','Не зараховано як оплату')
    );
    el('uf-suppliers').hidden=!set.length;
    const groups=new Map();
    for(const r of set){
      const label=partyLabel(r),key=fold(label),g=groups.get(key)||{label,key,paid:0,claimed:0,hasPaid:false,hasClaimed:false,count:0,open:0};
      const p=paidIn(r,range),q=invoicedIn(r,range);
      if(p!==null){g.paid+=p;g.hasPaid=true;}if(q!==null){g.claimed+=q;g.hasClaimed=true;}
      g.count++;g.open+=pending(r,range)?1:0;groups.set(key,g);
    }
    const cards=[...groups.values()].sort((a,b)=>b.paid-a.paid||cmp.compare(a.label,b.label)).map(g=>{
      const card=element('button',null,'uf-group');card.type='button';card.dataset.ufParty=g.key;card.setAttribute('aria-pressed',String(part===g.key));
      card.append(element('b',g.label),element('span','Підтверджено'),element('strong',g.hasPaid?money(g.paid,currency):'—'),
        element('span','Рахунки та заявки: '+(g.hasClaimed?money(g.claimed,currency):'—')),element('span',g.count+' записів'+(g.open?' · '+g.open+' до звірки':'')));
      return card;
    });
    el('uf-groups').replaceChildren(...cards);
    const partBtn=el('uf-part');
    partBtn.hidden=!part;partBtn.textContent=part?(groups.get(part)?.label||part)+' ×':'';
    const filtered=set.filter(r=>(!part||part===fold(partyLabel(r)))&&(!status||status===r.status)&&(!search||fold([partyLabel(r),r.memo,r.evidence_note].join(' ')).includes(search)));
    el('uf-count').textContent=filtered.length+' записів';
    el('uf-empty').hidden=!!filtered.length;
    el('uf-empty').textContent=set.length?'Немає записів, що відповідають фільтрам.':
      'За цей період ще немає внесених закупівель. Це не означає, що операцій не було.';
    const trs=filtered.map(r=>{
      const tr=element('tr');
      const date=element('td',asDate(r.occurred_on));
      const desc=element('td');desc.append(element('b',partyLabel(r)));
      if(r.memo)desc.append(element('span',r.memo,'uf-detail'));
      if(r.evidence_note)desc.append(element('span',r.evidence_note,'uf-detail uf-evidence'));
      const safe=sourcesLink(r.source_url);
      if(safe){const link=element('a','Джерело ↗','uf-link');link.href=safe;link.target='_blank';link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';desc.append(link);}
      const cell=element('td');cell.append(element('span',statuses[r.status]||'До звірки','uf-status '+r.status));
      const paidCell=element('td',money(paidIn(r,range),currency),'uf-num');
      if(r.paid_on)paidCell.append(element('small',(paidIn(r,range)==null?'Поза періодом: ':'')+asDate(r.paid_on),'uf-detail'));
      tr.append(date,desc,cell,element('td',money(n(r.amount_minor),currency),'uf-num'),paidCell);return tr;
    });
    el('uf-rows').replaceChildren(...trs);el('uf-data').hidden=false;
  }
  function load(){
    if(!available())return;
    if(controller)controller.abort();controller=new AbortController();
    const local=++request, signal=controller.signal, range={from:el('uf-from').value,to:el('uf-to').value};
    rows=null;currentRange=null;render();busy=true;root.setAttribute('aria-busy','true');
    const go=el('uf-apply'),sync=el('uf-refresh');go.disabled=true;sync.disabled=true;
    notice('Завантажую фінансовий реєстр…');
    if(!range.from||!range.to||range.from>range.to||(Date.parse(range.to)-Date.parse(range.from))/86400000>365){
      busy=false;root.setAttribute('aria-busy','false');go.disabled=false;sync.disabled=false;notice(limits.DATE_RANGE,true);return;
    }
    const target='/api/finance-ledger?'+new URLSearchParams(range);
    const ask=()=>fetch(target,{headers:authHeaders(),cache:'no-store',signal});
    (async()=>{
      try{
        await ensureFreshSession();
        if(local!==request||signal.aborted||!available())return;
        let res=await ask();
        if(res.status===401&&!signal.aborted&&local===request&&typeof tryRefreshOn401==='function'&&await tryRefreshOn401()&&!signal.aborted&&local===request)res=await ask();
        const body=await res.json();
        if(local!==request||signal.aborted||!available())return;
        if(!res.ok||!Array.isArray(body.rows)||range.from!==body.from||range.to!==body.to){notice(limits[body.code]||limits.LEDGER_UNAVAILABLE,true);return;}
        rows=body.rows;currentRange=range;part='';
        const found=[...new Set(['UAH',...rows.map(r=>r.currency)])].sort(cmp.compare);
        const pick=el('uf-currency');pick.replaceChildren(...found.map(c=>{const o=element('option',c);o.value=c;return o;}));
        if(!found.includes(selectedCurrency))selectedCurrency='UAH';pick.value=selectedCurrency;
        el('uf-currency-wrap').hidden=found.length<=1;notice('');render();
      }catch{if(local===request&&!signal.aborted)notice(limits.LEDGER_UNAVAILABLE,true);}
      finally{if(local===request){busy=false;root.setAttribute('aria-busy','false');go.disabled=false;sync.disabled=false;}}
    })();
  }
  const goFinance=()=>{if(location.hash!=='#finance')history.replaceState(history.state,'','#finance');if(!busy)load();};
  nav.addEventListener('click',goFinance);
  document.getElementById('nav')?.addEventListener('click',e=>{
    const link=e.target.closest('a[data-page]');
    if(link&&link.dataset.page!=='finance'&&location.hash==='#finance')history.replaceState(history.state,'',location.pathname+location.search+(link.dataset.page==='summary'?'#summary':''));
  });
  el('uf-dates').addEventListener('submit',e=>{e.preventDefault();load();});
  el('uf-refresh').addEventListener('click',()=>load());
  el('uf-from').addEventListener('change',()=>root.querySelectorAll('[data-uf-preset]').forEach(x=>x.setAttribute('aria-pressed','false')));
  el('uf-to').addEventListener('change',()=>root.querySelectorAll('[data-uf-preset]').forEach(x=>x.setAttribute('aria-pressed','false')));
  el('uf-currency').addEventListener('change',e=>{selectedCurrency=e.target.value;part='';render();});
  el('uf-status').addEventListener('change',e=>{status=e.target.value;render();});
  el('uf-search').addEventListener('input',e=>{search=fold(e.target.value);render();});
  el('uf-part').addEventListener('click',()=>{part='';render();});
  root.addEventListener('click',e=>{
    const p=e.target.closest('[data-uf-preset]');if(p){datePreset(p.dataset.ufPreset);load();return;}
    const g=e.target.closest('[data-uf-party]');if(g){part=part===g.dataset.ufParty?'':g.dataset.ufParty;render();el('uf-ledger-head').scrollIntoView({block:'nearest'});}
  });
  document.getElementById('logout-btn')?.addEventListener('click',()=>{
    request++;controller?.abort();rows=null;currentRange=null;busy=false;search='';part='';status='';nav.classList.remove('active');
    el('uf-rows').replaceChildren();el('uf-groups').replaceChildren();el('uf-metrics').replaceChildren();
    el('uf-search').value='';el('uf-status').value='';notice('');render();
  });
  const restore=()=>{if(location.hash==='#finance'&&available()&&!nav.classList.contains('active'))nav.click();};
  window.addEventListener('ultera:admin-ready',restore);
  window.addEventListener('hashchange',restore);
  restore();
})();
