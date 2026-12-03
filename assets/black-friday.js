(() => {
  'use strict';
  const host = document.getElementById('bf-storefront');
  if (!host) return;
  let root = host.shadowRoot;
  if (!root) {
    const template = host.querySelector('template[shadowrootmode]');
    root = host.attachShadow({mode:'open'});
    root.append(template.content);
    template.remove();
  }
  const byId = id => root.getElementById(id);
  const grid = byId('products');
  const newGrid = byId('new-products');
  const newSizeSelect = byId('new-photo-size');
  const sizes = byId('sizes');
  const collections = window.BFClearanceCollections;
  const fulfillment = window.ULTERA_BF_FULFILLMENT;
  const groupLinks = byId('stock-size-groups');
  const detail = byId('detail');
  const guide = byId('guide');
  const zoom = byId('zoom');
  const formatter = new Intl.NumberFormat('uk-UA');
  const money = value => formatter.format(value) + ' ₴';
  const articleLabel = item => item.article ? 'Арт. ' + item.article : 'Артикул уточнюється';
  const centimeters = cm => cm > 0 ? formatter.format(cm) + ' см' : '';
  const sizeLabel = item => ['EU ' + item.size, centimeters(item.cm)].filter(Boolean).join(' · ');
  const variants = item => item.variants || [item];
  const multiple = item => item.unlimited || variants(item).length > 1;
  const newArrival = item => Boolean(item.pairPhoto);
  const displayName = item => item.unlimited || newArrival(item) ? item.title : articleLabel(item);
  const prices = item => (item.oldPrice ? '<s>'+money(item.oldPrice)+'</s> ' : '') + money(item.price);
  function sizesLabel(item) {
    if (!multiple(item)) return sizeLabel(item);
    const offered = collections.visibleVariants(item, activeGroup, activeSize);
    return 'EU ' + offered.map(v => v.size).join(', ');
  }
  const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[ch]);

  // Coordinates locate real construction details in each warehouse photograph.
  // Catalogue prices, sizes and availability always come from the live endpoint.
  const notes = {
    'bf26-01-ua3-black-45': {
      kind:'Кросівки', tone:'#292b2b', studio:[61.6,2.30], detail:'Сітка й накладки', focus:[52,67,215], rank:9,
      description:'Чорна сітка проглядає між накладками. Уздовж підошви йде тонка ребриста смуга.'
    },
    'bf26-02-ua11-blue-mesh-42': {
      kind:'Кросівки', tone:'#6aaed8', studio:[61.2,2.30], detail:'Блакитна сітка', focus:[51,65,230], rank:4,
      description:'Світлі хвилясті накладки обрамляють блакитну сітку. У білій підошві видно ряд овальних прорізів.'
    },
    'bf26-03-cros31-cordura-40': {
      kind:'Кросівки', tone:'#282c2d', studio:[59.2,2.15], detail:'Фактура Cordura', focus:[29,65,220], rank:11,
      description:'Чорний верх із петлею на п’яті. На білій підошві чергуються гладкі та рифлені ділянки.'
    },
    'bf26-05-sp10-grey-suede-42': {
      kind:'Кеди', tone:'#878781', studio:[64.2,2.44], detail:'Перфорація замші', focus:[50,66,235], rank:5,
      description:'Сіра замша з дрібною перфорацією збоку. Хвиляста строчка повторює контур носка.'
    },
    'bf26-06-spider-mesh-41': {
      kind:'Кросівки', tone:'#323637', studio:[60,2.2], detail:'Сітчаста вставка', focus:[52,64,222], rank:12,
      description:'Чорна сітка утворює великі бічні вставки. На білій підошві видно діагональні ребра.'
    },
    'bf26-07-slip-on-black-suede-42': {
      kind:'Сліпони', tone:'#252526', studio:[64.2,2.70], detail:'Чорна замша', focus:[53,68,225], rank:6,
      description:'Низький задник і суцільний верх без шнурівки. На білій підошві помітні тонкі горизонтальні лінії.'
    },
    'bf26-08-ua1-olive-mesh-44': {
      kind:'Кросівки', tone:'#757553', studio:[66.4,2.20], detail:'Сітка й накладки', focus:[54,67,225], rank:10,
      description:'Оливкові накладки перетинають сіру сітку. На білій підошві — геометричний рельєф.'
    },
    'bf26-09-ua1-leo-cordura-40': {
      kind:'Кросівки', tone:'linear-gradient(135deg,#a27c4b 50%,#382e25 50%)', studio:[59.4,2.04], detail:'Леопардовий візерунок', focus:[28,62,220], rank:1,
      description:'Леопардовий малюнок переходить із п’яти на носок. Уздовж коміра видно яскраво-рожеву підкладку.'
    },
    'bf26-10-ua10-oreo-black-sole-42': {
      kind:'Кросівки', tone:'linear-gradient(135deg,#f3f3ef 47%,#28292a 47%)', studio:[64,2.15], detail:'Бічна смуга ULTERA', focus:[48,65,210], rank:2,
      description:'Біла бічна смуга з написом ULTERA огинає чорний верх. Довгі петлі формують шнурівку.'
    },
    'bf26-11-ua11-wine-cordura-42': {
      kind:'Кросівки', tone:'#713442', studio:[61.4,1.96], detail:'Бордова Cordura', focus:[50,63,220], rank:7,
      description:'Бордові вставки окреслені чорними хвилястими накладками. Уздовж чорної підошви — ряд овальних прорізів.'
    },
    'bf26-12-ua1-pistachio-boot-42': {
      kind:'Черевики', tone:'#c8d4aa', studio:[57.2,1.63], detail:'Високий комір', focus:[35,52,215], rank:3,
      description:'Фісташкові та чорні панелі сходяться біля високого коміра з тонким рожевим кантом.'
    },
    'bf26-13-ua10-black-boot-42': {
      kind:'Черевики', tone:'#242727', studio:[64.8,1.80], detail:'Петельна шнурівка', focus:[48,62,218], rank:13, original:'/photos/black-friday/aganta-condition.jpg',
      description:'Чорний верх із петельною шнурівкою. На підошві видно хвилясту лінію від п’яти до носка.'
    },
    'bf26-14-ua1-mint-40': {
      kind:'Кросівки', tone:'linear-gradient(135deg,#b2e7d9 50%,#35afba 50%)', studio:[60.2,2.08], detail:'Бічні панелі', focus:[50,65,220], rank:8,
      description:'М’ятні й бірюзові панелі обрамляють чорну трикутну вставку. На білій підошві — рельєфні смуги.'
    },
    'bf26-15-ua1-black-high-top-40': {
      kind:'Високі кеди', tone:'#22252a', studio:[60.2,1.72], detail:'Високий комір', focus:[37,60,210], rank:14,
      description:'Чорний високий верх із широким коміром. Під темною підошвою видно коричневий зубчастий протектор.'
    },
    'bfoffer-aganta-thermo-oreo': {
      kind:'Зимові кросівки', tone:'linear-gradient(135deg,#252525 50%,#f6f6f1 50%)', rank:-4,
      gallery:{side:'/assets/catalog360/aganta-thermo-oreo/090.webp', worn:'/assets/catalog360/aganta-thermo-oreo/on-foot-front-3q.webp'},
      description:'Чорний верх із Cordura®, біла шкіряна обводка та біла підошва з чорним протектором.'
    },
    'bfoffer-hunk-thermo-black': {
      kind:'Зимові кросівки', tone:'#212322', rank:-3,
      gallery:{side:'/photos/hunk-thermo-black-02.webp', rear:'/photos/hunk-thermo-black-03.webp'},
      description:'Чорні зимові кросівки з Cordura® та шкіри, з підошвою EVA Bounce й зимовим протектором.'
    },
    'bfoffer-aganta-aqva': {
      kind:'Кросівки', tone:'#9ec9d6', rank:-2,
      gallery:{side:'/photos/91772469.webp', worn:'/photos/53834366.webp'},
      description:'Блакитна обводка проходить від п’яти до носка. Верх і рельєфна підошва чорні.'
    },
    'bfoffer-aganta-salvia': {
      kind:'Кросівки', tone:'#c5c4a5', rank:-1,
      gallery:{side:'/assets/catalog360/hq-20261021-salvia/977627506822/045.webp', actual:'/photos/65535140.webp'},
      description:'Світло-шавлієві накладки поєднані з чорним верхом. Підошва кремова з темним протектором.'
    }
  };
  const heroUid = 'bf26-02-ua11-blue-mesh-42';
  const viewNames = {studio:'На білому', macro:'Деталь', actual:'Фото пари', side:'Інший ракурс', worn:'На нозі', rear:'Ракурс збоку'};
  const viewName = (item, view) => view === 'studio' && item.batch === 'nov26' ? 'Крупний план' : viewNames[view];
  const basketKey = 'ultera_cart';
  let items = [], activeSize = '', activeGroup = '', sort = 'edit', activeUid = null, activeView = 'studio';
  let pendingRefresh, hasLoaded = false, noticeTimer, gesture, activeVariant = '';

  function basket() {
    const contents = JSON.parse(localStorage.getItem(basketKey) || '[]');
    if (!Array.isArray(contents)) throw new Error('Неможливо прочитати кошик');
    return contents;
  }
  const checkout = new URL('/', location.origin);
  for (const [key,value] of new URLSearchParams(location.search)) {
    if (/^utm_|^(fbclid|gclid|ttclid|campaign_id|adset_id|ad_id)$/.test(key)) checkout.searchParams.set(key,value);
  }
  checkout.hash = 'cart';
  root.querySelectorAll('[data-basket]').forEach(link => { link.href = checkout.href; });
  function showBasket() {
    if (typeof openCart !== 'function') { location.assign(checkout.href); return; }
    if (detail.open) closeProduct();
    byId('notice').hidden = true;
    CART.items = basket();
    updateCartBadge();
    openCart();
  }

  function original(item) {
    if (item.pairPhoto) return item.pairPhoto;
    const note = notes[item.uid];
    if (!note) return null;
    return note.original || item.photo.replace('/black-friday/', '/black-friday/pairs/').replace(/\.webp$/, '.jpg');
  }
  const viewsFor = item => item.pairPhoto ? ['studio','actual'] : notes[item.uid]?.gallery ? ['studio', ...Object.keys(notes[item.uid].gallery)] : original(item) ? ['studio','macro','actual'] : ['studio'];
  const photoFor = (item, view) => view === 'studio' ? item.photo : notes[item.uid]?.gallery?.[view] || original(item);
  const itemFor = uid => items.find(item => item.uid === uid);
  function visual(item, view, lazy = true, decorate = false, withCaption = false) {
    const source = photoFor(item,view);
    const [x,y,scale] = notes[item.uid]?.focus || [50,65,210];
    const [center,aspect] = notes[item.uid]?.studio || [61,2];
    const style = view === 'macro' ? ' style="--fx:-'+x+'%;--fy:-'+y+'%;--zoom:'+scale+'%"'
      : view === 'studio' ? ' style="--center:-'+center+'%;--aspect:'+aspect+'"' : '';
    const description = decorate ? '' : [viewName(item,view), notes[item.uid]?.kind, displayName(item), item.color].filter(Boolean).join(' · ');
    const caption = withCaption && view === 'macro' && notes[item.uid] ? '<span class="macro-caption">'+escape(notes[item.uid].detail)+'</span>' : '';
    const layout = notes[item.uid]?.gallery || (newArrival(item) && view==='studio') ? 'catalog-photo' : view;
    return '<span class="visual '+layout+'"'+style+'><img loading="'+(lazy?'lazy':'eager')+'" decoding="async" width="'+(view==='studio'?1000:960)+'" height="'+(view==='studio'?1250:1280)+'" src="'+escape(source)+'" alt="'+escape(description)+'">'+caption+'</span>';
  }
  function buyButton(item, variant) {
    const unavailable=item.unlimited?'Немає в наявності':'Продано';
    if (!item.available) return '<button class="buy" type="button" disabled>'+unavailable+'</button>';
    if (!variant) return '<button class="buy" type="button" disabled>Оберіть розмір</button>';
    return '<button class="buy" type="button" data-buy="'+escape(item.uid)+'" data-eu="'+escape(variant.size)+'"'+(variant.available?'':' disabled')+'>'+(variant.available?'У кошик':unavailable)+'</button>';
  }
  function syncBasket() {
    let cart;
    try { cart=basket(); } catch { cart=[]; }
    byId('cart-count').textContent = String(cart.reduce((sum,x)=>sum+(Number(x?.qty)||1),0));
    root.querySelectorAll('[data-buy]').forEach(button => {
      const item=itemFor(button.dataset.buy);
      if(!item) return;
      const variant=variants(item).find(v=>v.size===button.dataset.eu);
      const selected=cart.some(line=>line.uid===item.uid && String(line.size)===button.dataset.eu);
      button.disabled=!variant?.available;
      button.classList.toggle('in-cart', selected && !button.disabled);
      button.textContent = button.disabled?(item.unlimited?'Немає в наявності':'Продано'):selected?'До кошика':'У кошик';
      button.setAttribute('aria-label',[button.textContent, displayName(item), item.color, variant && sizeLabel(variant)].filter(Boolean).join(' · '));
    });
  }
  function notice(message, withLink) {
    byId('notice-text').textContent=message;
    byId('notice').querySelector('a').hidden=!withLink;
    byId('notice').hidden=false;
    clearTimeout(noticeTimer);
    noticeTimer=setTimeout(()=>{byId('notice').hidden=true;},6500);
  }
  function add(item,variant) {
    if(!item?.available || !variant?.available) return;
    try {
      const cart=basket();
      if(cart.some(line=>line.uid===item.uid && String(line.size)===variant.size)) {
        showBasket();
        return;
      }
      const line={uid:item.uid,title:[displayName(item),item.condition].filter(Boolean).join(' · '),
        photo:new URL(item.photo,location.origin).href,color_name:item.color,
        size:variant.size,price:item.price,qty:1,family:'SaleOstatki',saleItem:true,
        ...(variant.quantity ? {saleMaxQty:variant.quantity} : {})};
      if (typeof CART !== 'undefined') {
        CART.items = cart;
        CART.add(line);
        updateCartBadge();
      } else {
        cart.push(line);
        localStorage.setItem(basketKey,JSON.stringify(cart));
        window.trackJourney?.('add_to_cart',line);
      }
      syncBasket();
      if(detail.open) closeProduct();
      notice(displayName(item)+' · '+sizeLabel(variant)+' у кошику',true);
    } catch {
      if(detail.open) closeProduct();
      notice('Не вдалося зберегти кошик у браузері.',false);
    }
  }
  function colour(item) {
    const tone=notes[item.uid]?.tone || '#51595c';
    return '<p class="colour"><i class="swatch" aria-hidden="true" style="--tone:'+tone+'"></i><span>'+escape(item.color)+'</span></p>';
  }
  function seasonLine(item) {
    if(newArrival(item) && !item.season) return '';
    return '<p class="pair-season"><span>Сезон</span> <strong>'+escape(item.season || 'Уточнюється')+'</strong></p>';
  }
  function conditionBadge(item) {
    if (!item.available) return '<span class="condition sold">Продано</span>';
    if (!item.condition) return '';
    const [label, ...details] = item.condition.split(' · ');
    const explanation = details.length ? ' <small>' + escape(details.join(' · ')) + '</small>' : '';
    return '<span class="condition grade">' + escape(label) + explanation + '</span>';
  }
  function purchaseAction(item) {
    return multiple(item) && item.available
      ? '<button class="buy" type="button" data-open="'+escape(item.uid)+'">Обрати розмір</button>'
      : buyButton(item,variants(item)[0]);
  }
  function tile(item,index) {
    const id=escape(item.uid), article=escape(displayName(item)), size=escape(sizesLabel(item));
    return '<article class="card" id="pair-'+id+'"><div class="card-media">'+
      '<button class="product-photo" type="button" data-open="'+id+'" aria-label="Розглянути '+article+', '+escape(item.color)+', '+size+'">'+visual(item,'studio',index>=6)+'</button>'+
      '<div class="media-badges"><span class="size-tag">'+size+'</span>'+conditionBadge(item)+'</div><span class="photo-price">'+money(item.price)+'</span>'+
      '</div><div class="card-info"><h3><button type="button" class="article-link" data-open="'+id+'">'+article+'</button></h3>'+(fulfillment?.cardHtml(item.uid)||'')+seasonLine(item)+colour(item)+
      '<div class="card-action"><span class="price">'+prices(item)+'</span>'+purchaseAction(item)+'</div></div></article>';
  }
  function arrivalCard(item) {
    const name=escape(displayName(item)), color=escape(item.color);
    const offered=collections.visibleVariants(item,activeGroup,activeSize);
    const labels=offered.map(v=>'<li>'+escape(sizeLabel(v))+'</li>').join('');
    const alt=name+' · '+color;
    const url=new URL(location.href);
    url.searchParams.set('pair',item.uid);
    url.hash=activeGroup?'pairs':'new-pairs';
    return '<article class="new-photo-card" id="pair-'+escape(item.uid)+'"><a class="new-photo-link" data-open="'+escape(item.uid)+'" href="'+escape(url.href)+'" aria-haspopup="dialog" aria-label="Відкрити картку · '+alt+'">'+
      '<img loading="lazy" decoding="async" width="640" height="480" src="'+escape(item.photo)+'" alt="'+alt+'"><span class="photo-size">EU '+escape(offered.map(v=>v.size).join(', '))+'</span><span class="photo-price">'+money(item.price)+'</span></a><div class="new-photo-info">'+
      '<h3><button type="button" class="article-link" data-open="'+escape(item.uid)+'">'+name+'</button></h3><p>'+color+'</p>'+seasonLine(item)+
      '<ul aria-label="Розміри та довжина устілки">'+labels+'</ul><div class="card-action"><span class="price">'+prices(item)+'</span>'+purchaseAction(item)+'</div></div></article>';
  }
  function render() {
    const selection=collections.selection(items,activeGroup,activeSize);
    selection.sort((a,b)=>{
      const byPrice=sort==='low'?a.price-b.price:sort==='high'?b.price-a.price:0;
      return byPrice || (notes[a.uid]?.rank??999)-(notes[b.uid]?.rank??999);
    });
    const previous=activeGroup?selection:selection.filter(item=>!newArrival(item));
    const arrivals=activeGroup?[]:selection.filter(newArrival);
    byId('collection-title').textContent=previous.some(item=>fulfillment?.get(item.uid))?'Акційні пропозиції':'У наявності';
    byId('result-count').textContent=activeGroup?collections.pairLabel(collections.pairCount(selection,activeGroup,activeSize)):String(previous.length);
    byId('new-result-count').textContent='Знайдено '+arrivals.length;
    sizes.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.size===activeSize)));
    byId('sort').value=sort;
    newSizeSelect.value=activeSize;
    grid.innerHTML=previous.length?previous.map((item,index)=>activeGroup && newArrival(item)?arrivalCard(item):tile(item,index)).join(''):'<p class="empty">Наразі пар немає.</p>';
    newGrid.innerHTML=arrivals.length?arrivals.map(arrivalCard).join(''):'<p class="empty">Пар цього розміру зараз немає.</p>';
    byId('new-sale-section').hidden=Boolean(activeGroup)||!items.some(newArrival);
    byId('new-pairs-link').href=activeGroup?'#pairs':'#new-pairs';
    byId('stock-selection-count').textContent=activeGroup?'У добірці: '+collections.pairLabel(collections.pairCount(items,activeGroup,activeSize))+'. Лише складські залишки.':'';
    groupLinks.querySelectorAll('a').forEach(link=>{
      if(link.dataset.stockGroup===activeGroup) link.setAttribute('aria-current','true');
      else link.removeAttribute('aria-current');
    });
    syncBasket();
  }
  function syncHero() {
    const hero=itemFor(heroUid);
    byId('new-pairs-link').hidden=!items.some(newArrival);
    byId('hero-product').hidden=!hero;
    if(hero) {
      byId('hero-name').textContent=articleLabel(hero);
      byId('hero-spec').textContent=sizeLabel(hero)+' · '+(hero.available?money(hero.price):'Продано');
      byId('hero-product').setAttribute('aria-label','Розглянути '+articleLabel(hero)+', '+hero.color+', '+sizeLabel(hero));
    }
    const prices=items.filter(i=>i.available && i.price>0).map(i=>i.price);
    byId('starting-price').hidden=!prices.length;
    if(prices.length) byId('starting-price').textContent='від '+money(Math.min(...prices));
  }
  function fillSizes() {
    const free=items.flatMap(item=>collections.visibleVariants(item,activeGroup));
    const all=[...new Set(free.map(v=>v.size))].sort((a,b)=>Number(a)-Number(b));
    sizes.innerHTML='<button type="button" data-size="" aria-label="Усі розміри">Усі</button>'+all.map(size=>{
      const lengths=new Set(free.filter(v=>v.size===size).map(v=>centimeters(v.cm)));
      const cm=lengths.size===1 ? [...lengths][0] : '';
      const label=escape('Розмір EU '+size+(cm?' · '+cm:''));
      return '<button type="button" data-size="'+escape(size)+'" aria-label="'+label+'">'+escape(size)+(cm?'<small>'+escape(cm)+'</small>':'')+'</button>';
    }).join('');
    newSizeSelect.replaceChildren(new Option('Усі розміри',''), ...all.map(size=>new Option(sizeLabel(free.find(v=>v.size===size)),size)));
  }
  function collectionUrl(key) {
    const url=new URL(location.href);
    for(const param of ['pair','size','stock_size']) url.searchParams.delete(param);
    if(key) url.searchParams.set('stock_size',key);
    url.hash='pairs';
    return url;
  }
  function fillGroups() {
    byId('stock-collections').hidden=!items.some(collections.stock);
    groupLinks.innerHTML=collections.groups.map(group=>{
      const count=collections.pairCount(items,group.key);
      return '<a data-stock-group="'+group.key+'" href="'+escape(collectionUrl(group.key).href)+'"><strong>'+group.label+'</strong><span>'+collections.pairLabel(count)+' у наявності</span></a>';
    }).join('');
    byId('all-offers').href=collectionUrl('').href;
  }
  function changeFilter(key,value) {
    const url=new URL(location.href);
    if(value && value!=='edit') url.searchParams.set(key,value); else url.searchParams.delete(key);
    history.replaceState(history.state,'',url);
    syncRoute(true);
  }
  function syncRoute(force=false) {
    const query=new URLSearchParams(location.search);
    const size=query.get('size')||'';
    const newGroup=collections.normalize(query.get('stock_size'));
    const newSize=items.some(item=>collections.visibleVariants(item,newGroup,size).length)?size:'';
    const newSort=['low','high'].includes(query.get('sort'))?query.get('sort'):'edit';
    const changed=newSize!==activeSize || newSort!==sort || newGroup!==activeGroup;
    activeSize=newSize; activeGroup=newGroup; sort=newSort;
    if(force || changed) {fillSizes(); fillGroups(); render();}
    const item=itemFor(query.get('pair'));
    if(item) {
      if(activeUid!==item.uid || !detail.open || force) showProduct(item,activeUid===item.uid?activeView:'studio',false);
    } else {
      if(detail.open) dismiss();
      if(hasLoaded && query.has('pair')) {
        const url=new URL(location.href);
        url.searchParams.delete('pair');
        history.replaceState(null,'',url);
        notice('Цієї пари вже немає в розпродажі.',false);
      }
    }
  }
  function facts(item) {
    const pairs=multiple(item) ? [] : [[item.cm ? 'Розмір / устілка' : 'Розмір',sizeLabel(item)],['Кількість у наявності',item.quantity ?? Number(item.available)]];
    if (!pairs.length) return '';
    return '<dl class="facts">'+pairs.map(([label,value])=>'<div><dt>'+escape(label)+'</dt><dd>'+escape(value)+'</dd></div>').join('')+'</dl>';
  }
  function variantControls(item) {
    if (!multiple(item)) return '';
    return '<fieldset class="offer-sizes"><legend>Розмір / устілка</legend>'+variants(item).map(v=>
      '<button type="button" data-variant="'+escape(v.size)+'" aria-pressed="'+(activeVariant===v.size)+'"'+(v.available?'':' disabled')+'><strong>EU '+escape(v.size)+'</strong><small>'+escape(centimeters(v.cm))+'</small>'+(v.available?'':'<small>'+(item.unlimited?'Немає':'Продано')+'</small>')+'</button>'
    ).join('')+'</fieldset>';
  }
  function showProduct(item,view='studio',navigate=true) {
    if(!item) return;
    if(navigate) {
      const url=new URL(location.href);
      if(url.searchParams.get('pair')!==item.uid) {
        url.searchParams.set('pair',item.uid);
        history.pushState({...history.state,bfDetail:true},'',url);
      }
    }
    const wasOpen=detail.open;
    if (activeUid!==item.uid || !variants(item).some(v=>v.available && v.size===activeVariant)) {
      const offered=collections.visibleVariants(item,activeGroup,activeSize);
      activeVariant=multiple(item) ? (activeSize || (activeGroup && offered.length===1 ? offered[0].size : '')) : item.size;
    }
    activeUid=item.uid;
    activeView=viewsFor(item).includes(view)?view:'studio';
    const meta=notes[item.uid];
    const desc=meta?.description?'<p class="detail-desc">'+escape(meta.description)+'</p>':'';
    byId('detail-body').innerHTML='<div class="detail-layout"><div class="detail-gallery"><div class="detail-stage" id="stage">'+
      '<div id="stage-picture"></div><button type="button" class="expand" data-zoom>Збільшити фото</button></div>'+
      '<div class="thumb-list" role="group" aria-label="Фотографії пари">'+viewsFor(item).map(v=>'<button type="button" class="thumb" data-select-view="'+v+'">'+
        visual(item,v,false,true)+'<span>'+viewName(item,v)+'</span></button>').join('')+'</div></div>'+
      '<div class="detail-copy"><h2 class="details-name" id="detail-title">'+escape(displayName(item))+'</h2>'+
      (fulfillment?.cardHtml(item.uid)||'')+seasonLine(item)+colour(item)+(item.condition?'<p class="detail-flag">'+escape(item.condition)+'</p>':'')+desc+facts(item)+variantControls(item)+
      '<div class="detail-links"><button class="guide-link" data-guide type="button"><span class="ruler" aria-hidden="true"></span>Уточнити розмір</button>'+
      '<button class="share" type="button" data-share>Посилання на пару</button></div><p id="share-result" role="status" hidden></p>'+
      '<div class="detail-buy"><strong class="price">'+prices(item)+'</strong>'+buyButton(item,variants(item).find(v=>v.size===activeVariant))+'</div></div></div>';
    setView(activeView);
    if(!wasOpen) {
      detail.showModal();
      detail.scrollTop=0;
      window.trackJourney?.('product_open',{uid:item.uid,title:item.title,price:item.price});
    }
    syncBasket();
  }
  function setView(view) {
    const item=itemFor(activeUid);
    if(!item || !viewsFor(item).includes(view)) return;
    activeView=view;
    byId('stage-picture').innerHTML=visual(item,view,false,false,true);
    detail.querySelectorAll('[data-select-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.selectView===view)));
  }
  function stepView(direction) {
    const item=itemFor(activeUid);
    if(!item) return;
    const views=viewsFor(item), idx=views.indexOf(activeView);
    setView(views[(idx+direction+views.length)%views.length]);
  }
  function dismiss() {
    if(zoom.open) zoom.close();
    if(guide.open) guide.close();
    detail.close(); activeUid=null; activeView='studio';
  }
  function closeProduct() {
    if(!detail.open) return;
    dismiss();
    if(history.state?.bfDetail) { history.back(); return; }
    const url=new URL(location.href);
    url.searchParams.delete('pair');
    history.replaceState(history.state,'',url);
  }
  function showZoom() {
    const item=itemFor(activeUid);
    if(!item) return;
    const pic=byId('zoom-image'), area=byId('zoom-scroll');
    byId('zoom-title').textContent=displayName(item)+' · '+viewName(item,activeView);
    pic.alt=displayName(item)+' · '+item.color;
    const pos=activeView==='macro'?notes[item.uid].focus:[50,65];
    const position=()=>requestAnimationFrame(()=>{
      area.scrollLeft=pic.clientWidth*pos[0]/100-area.clientWidth/2;
      area.scrollTop=pic.clientHeight*pos[1]/100-area.clientHeight/2;
    });
    pic.onload=position;
    pic.src=photoFor(item,activeView);
    zoom.showModal();
    if(pic.complete) position();
  }
  async function share() {
    const item=itemFor(activeUid);
    if(!item) return;
    const url=new URL('/black-friday',location.origin);
    url.searchParams.set('pair',item.uid);
    const feedback=byId('share-result');
    feedback.hidden=false;
    try {
      await navigator.clipboard.writeText(url.href);
      feedback.textContent='Посилання скопійовано.';
    } catch {
      const input=document.createElement('input');
      input.readOnly=true; input.value=url.href; input.setAttribute('aria-label','Посилання на цю пару');
      feedback.replaceChildren(input); input.select();
    }
  }
  function refresh() {
    if (!pendingRefresh) pendingRefresh=loadStock().finally(()=>{pendingRefresh=null;});
    return pendingRefresh;
  }
  async function loadStock() {
    try {
      const response=await fetch('/api/black-friday',{cache:'no-store'});
      if(!response.ok) throw new Error('Catalogue unavailable');
      const data=await response.json();
      if(!Array.isArray(data.items)) throw new Error('Catalogue unavailable');
      if(!hasLoaded || JSON.stringify(data.items)!==JSON.stringify(items)) {
        items=data.items; hasLoaded=true;
        syncHero(); syncRoute(true);
      }
      byId('error').hidden=true;
    } catch {
      items=[]; hasLoaded=false;
      grid.replaceChildren(); newGrid.replaceChildren(); byId('new-sale-section').hidden=true;
      sizes.replaceChildren(); byId('stock-collections').hidden=true; syncHero();
      byId('result-count').textContent=''; byId('error').hidden=false;
      if(detail.open) dismiss();
    } finally { byId('loading').hidden=true; }
  }
  sizes.addEventListener('click',e=>{const b=e.target.closest('[data-size]');if(b) changeFilter('size',b.dataset.size);});
  byId('sort').addEventListener('change',e=>changeFilter('sort',e.target.value));
  newSizeSelect.addEventListener('change',()=>changeFilter('size',newSizeSelect.value));
  function chooseCollection(e) {
    const link=e.target.closest('a');
    if(!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button!==0) return;
    e.preventDefault();
    history.pushState(history.state,'',link.href);
    syncRoute(true);
    document.getElementById('pairs')?.scrollIntoView({behavior:'smooth'});
  }
  groupLinks.addEventListener('click',chooseCollection);
  byId('all-offers').addEventListener('click',chooseCollection);
  root.addEventListener('click',async e=>{
    const b=e.target.closest('button, a[data-open], a[data-basket]');
    if(!b) return;
    if(b.matches('a')) {
      if(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button!==0) return;
      e.preventDefault();
    }
    if(b.hasAttribute('data-basket')) showBasket();
    else if(b.hasAttribute('data-open')) showProduct(itemFor(b.dataset.open));
    else if(b.hasAttribute('data-buy')) {
      const {buy,eu}=b.dataset;
      b.disabled=true;
      await refresh();
      const item=itemFor(buy),variant=item && variants(item).find(v=>v.size===eu);
      if(variant?.available) add(item,variant);
      else if(hasLoaded) notice('Цю пару вже замовили.',false);
      syncBasket();
    }
    else if(b.hasAttribute('data-variant')) {
      activeVariant=b.dataset.variant;
      showProduct(itemFor(activeUid),activeView,false);
      detail.querySelector('[data-variant][aria-pressed="true"]')?.focus();
    }
    else if(b.hasAttribute('data-select-view')) setView(b.dataset.selectView);
    else if(b.hasAttribute('data-guide')) guide.showModal();
    else if(b.hasAttribute('data-zoom')) showZoom();
    else if(b.hasAttribute('data-share')) share();
  });
  byId('hero-product').addEventListener('click',()=>showProduct(itemFor(heroUid)));
  detail.addEventListener('cancel',e=>{e.preventDefault();closeProduct();});
  detail.querySelector('.close').addEventListener('click',closeProduct);
  detail.addEventListener('click',e=>{if(e.target===detail) closeProduct();});
  detail.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault(); stepView(e.key==='ArrowLeft'?-1:1);
  });
  detail.addEventListener('pointerdown',e=>{
    gesture=e.pointerType==='touch' && e.target.closest('#stage-picture')?[e.clientX,e.clientY]:null;
  });
  detail.addEventListener('pointerup',e=>{
    if(!gesture) return;
    const dx=e.clientX-gesture[0],dy=e.clientY-gesture[1]; gesture=null;
    if(Math.abs(dx)>45 && Math.abs(dx)>1.5*Math.abs(dy)) stepView(dx<0?1:-1);
  });
  detail.addEventListener('pointercancel',()=>{gesture=null;});
  for(const dialog of [guide,zoom]) {
    dialog.querySelector('.close').addEventListener('click',()=>dialog.close());
    dialog.addEventListener('click',e=>{if(e.target===dialog) dialog.close();});
  }
  byId('notice').querySelector('button').addEventListener('click',()=>{byId('notice').hidden=true;});
  byId('retry').addEventListener('click',refresh);
  window.addEventListener('popstate',()=>{if(hasLoaded) syncRoute();});
  function reloadBasket() {
    if (typeof CART !== 'undefined') { CART.items = basket(); updateCartBadge(); }
    syncBasket();
  }
  window.addEventListener('ultera:cart-change',syncBasket);
  const stockChanged=()=>Promise.resolve(pendingRefresh).then(refresh);
  window.addEventListener('ultera:campaign-stock',stockChanged);
  window.addEventListener('pageshow',()=>{reloadBasket();refresh();});
  window.addEventListener('storage',e=>{
    if(e.key===basketKey || e.key===null) reloadBasket();
    if(e.key==='ultera_bf_stock') stockChanged();
  });
  window.setInterval(()=>{if(!document.hidden) refresh();},10000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){syncBasket();refresh();}});
  const dialogObserver = new MutationObserver(() => {
    document.body.classList.toggle('bf-dialog-open', [detail, guide, zoom].some(dialog => dialog.open));
  });
  for (const dialog of [detail, guide, zoom]) dialogObserver.observe(dialog, {attributes:true, attributeFilter:['open']});

  // Rendering the sale inserts rows above a linked collection. Restore the
  // customer's landing position once, unless they have already started browsing.
  const initialAnchor = ['#pairs','#last-pairs','#new-pairs','#catalog','#collection'].includes(location.hash) && document.querySelector(location.hash);
  const input = new AbortController();
  if (initialAnchor) {
    for (const type of ['pointerdown','wheel','keydown']) {
      window.addEventListener(type, () => input.abort(), {once:true, passive:true, signal:input.signal});
    }
  }
  syncBasket();
  refresh().then(() => {
    if (initialAnchor) requestAnimationFrame(() => {
      if (!input.signal.aborted && location.hash === '#' + initialAnchor.id) initialAnchor.scrollIntoView({behavior:'instant'});
      input.abort();
    });
  });
})();
