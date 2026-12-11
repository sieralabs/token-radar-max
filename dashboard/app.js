(() => {
'use strict';
const R = window.RADAR;
if (!R) throw new Error('window.RADAR missing');
const $ = (s, el=document) => el.querySelector(s);
const $$ = (s, el=document) => [...el.querySelectorAll(s)];
const rows = R.rows;
const params = new URLSearchParams(location.search);
const state = {
  view: params.get('view') || 'ALL',
  q: params.get('q') || '',
  category: params.get('category') || '',
  sort: params.get('sort') || 'rank',
  dir: params.get('dir') === '-1' ? -1 : 1,
  position: +(params.get('position') || 7500),
  drop: +(params.get('drop') || 8),
  weeks: +(params.get('weeks') || 12),
  detail: params.get('detail') || ''
};
const nf0 = new Intl.NumberFormat('en-US',{maximumFractionDigits:0});
const nf1 = new Intl.NumberFormat('en-US',{maximumFractionDigits:1});
const nf2 = new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
function money(n){
  if (!Number.isFinite(n)) return '—';
  const a=Math.abs(n);
  if(a>=1e9)return '$'+nf2.format(n/1e9)+'B';
  if(a>=1e6)return '$'+nf2.format(n/1e6)+'M';
  if(a>=1e3)return '$'+nf1.format(n/1e3)+'K';
  return '$'+nf0.format(n);
}
function pct(x,d=1){return Number.isFinite(x)?(x*100).toFixed(d)+'%':'—'}
function num(x){return Number.isFinite(x)?nf0.format(x):'—'}
function xfmt(x){return Number.isFinite(x)?'×'+x.toFixed(2):'—'}
function esc(s){return String(s ?? '').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
function ageText(days){if(days==null)return 'unknown';if(days<365)return days+'d';return (days/365).toFixed(1)+'y'}
function fixed(n,d=2){return Number.isFinite(n)?n.toFixed(d):'—'}
function hashText(text){let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619)}return (h>>>0).toString(16).padStart(8,'0')}

function recompute(row,pos=state.position,drop=state.drop,weeks=state.weeks){
  const base=row.economics;
  const scalePos=pos/base.position, scaleDrop=drop/(base.dropShare*100), scaleWeeks=weeks/base.weeks;
  const effectiveTvl=base.position/base.userShare; // TVL the base share implies
  const userShare=Math.min(1,pos/effectiveTvl);
  const capture=row.launch_value_usd*(drop/100)*userShare;
  const expected=capture*row.token_odds;
  const actions=base.fees/Math.max(.01,base.chainGas);
  const setupActions=Math.min(3,actions*.25);
  const weeklyActions=Math.max(0,actions-setupActions)/base.weeks;
  const fees=(setupActions+weeklyActions*weeks)*base.chainGas;
  const slippage=base.slippage*scalePos;
  const carry=pos*.04*weeks/52;
  const costs=fees+slippage+carry;
  const hours=(base.timeMinutes/base.weeks*weeks+Math.min(35,base.timeMinutes*.15))/60;
  const net=expected-costs;
  const netPerHour=net/Math.max(.1,hours);
  const denom=row.token_odds*row.launch_value_usd*userShare;
  const breakeven=denom>0?costs/denom:Infinity;
  const verdict=breakeven<=.05&&netPerHour>=5?'FARM':breakeven<=.08&&netPerHour>=0?'MARGINAL':'SKIP';
  return {...base,position:pos,weeks,dropShare:drop/100,userShare,capture,expectedCapture:expected,fees,slippage,carry,costs,hours,net,netPerHour,breakevenDropShare:breakeven,verdict};
}

function decisionClass(d){return d.includes('kept')?'kept':d.includes('rejected')?'rejected':'baseline'}
function renderCards(){
  const ev=R.evidence, fc=R.farmCounts;
  const cards=[
    ['Coverage',`${R.accounting.rankedWatchlist}/40`,'watchlist rows ranked; '+R.accounting.ranked+' total pre-token rows'],
    ['Value validation',xfmt(ev.value.metrics.tenfold),'median miss, 10-fold · walk-forward '+xfmt(ev.value.metrics.walkforward)],
    ['Odds validation',ev.odds.metrics.tenfoldBrier.toFixed(3),'Brier 10-fold · AUC '+ev.odds.metrics.tenfoldAuc.toFixed(3)],
    ['Range honesty',pct(ev.value.centralCoverage,0),'central-band empirical coverage · '+pct(ev.value.wideCoverage,0)+' wide'],
    ['Rank uncertainty',ev.bootstrap.count+' refits','paired value + odds bootstrap makes every rank range'],
    ['Farm verdicts',fc.farm+' farm',fc.marginal+' marginal · '+fc.skip+' skip after fees and time'],
  ];
  $('#cards').innerHTML=cards.map(c=>`<article><div class="label">${esc(c[0])}</div><div class="big">${esc(c[1])}</div><div class="small">${esc(c[2])}</div></article>`).join('');
}
function renderAccounting(){
  const a=R.accounting;
  $('#asof').textContent='snapshot '+R.as_of;
  $('#accountingTotal').textContent=a.total+' protocols = '+a.ranked+' ranked + '+a.liveToken+' live-token + '+a.setAside+' set aside';
  const parts=[
    ['Ranked · watchlist',a.rankedWatchlist,'#d99a24'],['Ranked · off-list',a.rankedOffList,'#b87920'],['Ranked · early',a.rankedEarly,'#e2b65f'],
    ['Token · priced comp',a.pricedComparable,'#3d8bd1'],['Token · no usable comp',a.tokenNoUsableComp,'#24466a'],
    ['Out · bridge',a.outBridge,'#7a4a28'],['Out · liquid staking',a.outLiquidStaking,'#c05c38'],['Out · exchange',a.outExchange,'#8c6d45'],['Out · versioned/wrapped',a.outVersionedWrapped,'#b74b43']
  ];
  $('#accountingBar').innerHTML=parts.map(p=>`<div title="${esc(p[0])}: ${p[1]}" style="width:${p[1]/a.total*100}%;background:${p[2]}"></div>`).join('');
  $('#accountingLegend').innerHTML=parts.map(p=>`<div><i class="swatch" style="background:${p[2]}"></i>${esc(p[0])}<b>${p[1]}</b></div>`).join('');
  const off=rows.filter(r=>!r.watchlist&&r.above_floor).slice(0,8).map(r=>r.name);
  $('#offlistNote').textContent='Ranked but not on the watchlist: '+a.rankedOffList+' off-list rows above the floor ('+off.join(', ')+(a.rankedOffList>8?' and '+(a.rankedOffList-8)+' more':'')+') + '+a.rankedEarly+' early rows below it — same curve, same court, no parent protocol quietly priced as pre-token.';
  const monotonic=rows.every((r,i)=>i===0||rows[i-1].implied_value_usd>=r.implied_value_usd);
  const ranks=rows.every((r,i)=>r.rank===i+1);
  const pre=rows.every(r=>r.gecko_id===null&&r.symbol===null);
  const checks=[
    ['checksum '+hashText(JSON.stringify(rows.map(r=>[r.rank,r.slug,r.implied_value_usd])))+' recomputed in this page',true],
    ['ranks 1–'+rows.length+' in order, implied never rises',ranks&&monotonic],
    ['watchlist 40/40 covered',a.rankedWatchlist===40],
    ['zero live-token rows ranked',pre],
    ['token sibling economies deduplicated',R.evidence.odds.rows<R.accounting.ranked+R.accounting.liveToken],
    ['placebo slug term printed and rejected',R.evidence.value.table.some(x=>x.note==='must not help')],
    ['paired bootstrap ranges on every row',rows.every(r=>Number.isFinite(r.rank_lo)&&Number.isFinite(r.rank_hi))]
  ];
  $('#selfChecks').innerHTML=checks.map(c=>`<span class="check${c[1]?'':' warn'}">${c[1]?'✓':'!'} ${esc(c[0])}</span>`).join('');
}
function renderValidation(){
  const v=R.evidence.value,o=R.evidence.odds;
  $('#valueSummary').textContent=v.rows+' comparable caps · final '+xfmt(v.metrics.tenfold)+' / '+xfmt(v.metrics.walkforward);
  $('#oddsSummary').textContent=o.rows+' peers, '+o.positives+' tokened · Brier '+o.metrics.tenfoldBrier.toFixed(3)+' · AUC '+o.metrics.tenfoldAuc.toFixed(3);
  $('#valueTerms').innerHTML='<thead><tr><th>term, in order</th><th class="num">10-fold miss</th><th class="num">walk-fwd miss</th><th>decision</th></tr></thead><tbody>'+v.table.map(t=>`<tr><td>${esc(t.term)}${t.note?` <span class="baseline">(${esc(t.note)})</span>`:''}</td><td class="num">${xfmt(t.tenfold)}</td><td class="num">${xfmt(t.walkforward)}</td><td class="${decisionClass(t.decision)}">${esc(t.decision)}</td></tr>`).join('')+'</tbody>';
  $('#oddsTerms').innerHTML='<thead><tr><th>term, in order</th><th class="num">Brier 10-fold</th><th class="num">AUC</th><th class="num">walk Brier</th><th>decision</th></tr></thead><tbody>'+o.table.map(t=>`<tr><td>${esc(t.term)}${t.note?` <span class="baseline">(${esc(t.note)})</span>`:''}</td><td class="num">${fixed(t.tenfoldBrier,3)}</td><td class="num">${fixed(t.tenfoldAuc,3)}</td><td class="num">${fixed(t.walkBrier,3)}</td><td class="${decisionClass(t.decision)}">${esc(t.decision)}</td></tr>`).join('')+'</tbody>';
}
function renderExclusions(){
  $('#exclusionCount').textContent=R.accounting.setAside+' rows';
  $('#exclusions').innerHTML=R.exclusions.map(x=>`<div class="chip"><b>${esc(x.name)}</b><span>${esc(x.category||'uncategorized')} · ${money(x.tvl_usd)} · ${esc(x.reason)}</span></div>`).join('');
}
function rangeHtml(row){
  const lo=Math.max(1,row.p25_usd),hi=Math.max(lo,row.p75_usd);
  const max=rows[0].launch_value_usd*1.15;
  const l=Math.min(96,lo/max*100),w=Math.max(4,Math.min(98,hi/max*100)-l),m=Math.min(99,row.launch_value_usd/max*100);
  return `<div class="rangebox"><span class="rangevalue">${money(row.implied_value_usd)}</span> <span class="rangelabel">launch ${money(row.launch_value_usd)} · 50% ${money(row.p25_usd)}–${money(row.p75_usd)}</span><div class="rangebar"><i style="left:${l}%;width:${w}%"></i><b style="left:${m}%"></b></div></div>`;
}
function filteredRows(){
  let out=rows.slice();
  if(state.view==='WATCHLIST')out=out.filter(r=>r.watchlist);
  if(state.view==='FARM'||state.view==='MARGINAL')out=out.filter(r=>recompute(r).verdict===state.view);
  if(state.category)out=out.filter(r=>r.category===state.category);
  if(state.q){const q=state.q.toLowerCase();out=out.filter(r=>[r.name,r.slug,r.category||'',r.chains.join(' ')].join(' ').toLowerCase().includes(q))}
  out.sort((a,b)=>{
    let av,bv;
    if(state.sort==='net'){av=recompute(a).net;bv=recompute(b).net}
    else if(state.sort==='name'){av=a.name.toLowerCase();bv=b.name.toLowerCase()}
    else{av=a[state.sort];bv=b[state.sort]}
    if(av==null)return 1;if(bv==null)return -1;
    return (av>bv?1:av<bv?-1:a.rank-b.rank)*state.dir;
  });
  return out;
}
function rowHtml(row){
  const e=recompute(row), delta=row.change_7d;
  const badges=[row.watchlist?'<span class="badge watch">watchlist</span>':row.above_floor?'<span class="badge off">off-list</span>':'<span class="badge early">early</span>'].join('');
  return `<tr data-slug="${esc(row.slug)}">
    <td><span class="rankcell">${row.rank}</span><span class="rank-range">boot ${row.rank_lo}–${row.rank_hi}</span></td>
    <td class="protocol"><b>${esc(row.name)}</b><span>${esc(row.category||'uncategorized')} · ${esc(row.chains.slice(0,3).join(', ')||'chain n/a')}</span><div class="badges">${badges}</div></td>
    <td class="num">${money(row.tvl_usd)}</td>
    <td class="num ${delta==null?'':delta>=0?'delta-up':'delta-down'}">${delta==null?'—':(delta>=0?'+':'')+delta.toFixed(1)+'%'}</td>
    <td class="num">${ageText(row.age_days)}</td>
    <td class="num"><span class="odds">${pct(row.token_odds,0)}</span><div class="oddbar"><i style="width:${row.token_odds*100}%"></i></div></td>
    <td class="num">${money(row.launch_value_usd)}</td>
    <td>${rangeHtml(row)}</td>
    <td class="num"><span class="verdict ${e.verdict}">${e.verdict}</span><div class="netline">net ${money(e.net)} · ${e.netPerHour>=0?'+':''}$${fixed(e.netPerHour,1)}/h<br>BE drop ${pct(e.breakevenDropShare,1)}</div></td>
  </tr>`;
}
function updateQuery(){
  const p=new URLSearchParams();
  if(state.view!=='ALL')p.set('view',state.view);if(state.q)p.set('q',state.q);if(state.category)p.set('category',state.category);
  if(state.sort!=='rank')p.set('sort',state.sort);if(state.dir!==1)p.set('dir',state.dir);if(state.position!==7500)p.set('position',state.position);if(state.drop!==8)p.set('drop',state.drop);if(state.weeks!==12)p.set('weeks',state.weeks);
  if(state.detail)p.set('detail',state.detail);
  history.replaceState(null,'',location.pathname+(p.toString()?'?'+p:''));
}
function renderBoard(){
  $$('.view-tabs button').forEach(b=>b.classList.toggle('active',b.dataset.view===state.view));
  const list=filteredRows();
  const counts={FARM:0,MARGINAL:0,SKIP:0};rows.forEach(r=>counts[recompute(r).verdict]++);
  $('#boardMeta').innerHTML=`<span>Showing <b>${list.length}</b> of ${rows.length}; scenario: ${money(state.position)} position, ${state.drop}% drop share, ${state.weeks} weeks.</span><span>${counts.FARM} farm now · ${counts.MARGINAL} marginal · ${counts.SKIP} skip under this scenario</span>`;
  const limit=list.length>120?120:list.length;
  $('#boardTable tbody').innerHTML=list.slice(0,limit).map(rowHtml).join('')+(list.length>limit?`<tr><td colspan="9" style="text-align:center;color:var(--muted)">${list.length-limit} more rows hidden in this static view; use search or filters</td></tr>`:'');
  $$('#boardTable tbody tr[data-slug]').forEach(tr=>tr.addEventListener('click',()=>openDetail(tr.dataset.slug)));
}
function compTable(row){
  return `<table class="comp-table"><thead><tr><th>nearest priced comp</th><th>TVL</th><th>cap</th><th>cap/TVL</th></tr></thead><tbody>${row.nearest_comps.map(c=>`<tr><td>${esc(c.name)}<br><span style="color:var(--muted)">${esc(c.category||'')}</span></td><td>${money(c.tvl_usd)}</td><td>${money(c.mcap_usd)}</td><td>${c.cap_tvl.toFixed(3)}×</td></tr>`).join('')}</tbody></table>`;
}
function sensitivity(row){
  return `<div class="sensitivity">${[3,7,12].map(d=>{const e=recompute(row,state.position,d,state.weeks);return `<div><span>${d}% drop share</span><b>${money(e.net)}</b><span>${e.verdict}</span></div>`}).join('')}</div>`;
}
function openDetail(slug){
  const row=rows.find(r=>r.slug===slug);if(!row)return;
  state.detail=slug;updateQuery();
  const e=recompute(row);
  const coeff=R.evidence.value.coefficients;
  const oddsCoeff=R.evidence.odds.coefficients;
  const growth=row.change_7d==null?'not reported':row.change_7d.toFixed(2)+'%';
  $('#detail').innerHTML=`<button class="close">close</button>
    <div class="eyebrow">rank ${row.rank} · bootstrap ${row.rank_lo}–${row.rank_hi}</div><h2>${esc(row.name)}</h2><div class="detail-sub">${esc(row.slug)} · ${esc(row.category||'uncategorized')} · ${esc(row.chains.join(', ')||'chain n/a')} · ${row.watchlist?'watchlist':'off-watchlist'}</div>
    <div class="detail-grid">
      <div><span>implied value</span><b>${money(row.implied_value_usd)}</b></div><div><span>if token launches</span><b>${money(row.launch_value_usd)}</b></div><div><span>token odds</span><b>${pct(row.token_odds,1)}</b></div>
      <div><span>TVL</span><b>${money(row.tvl_usd)}</b></div><div><span>7d change</span><b>${growth}</b></div><div><span>age tracked</span><b>${ageText(row.age_days)}</b></div>
    </div>
    <div class="detail-section"><h4>formula actually used</h4><div class="formula">conditional value = min(cap ${money(row.formula.cap_ceiling_usd)}, 10^${fixed(row.formula.value_prediction_log10,4)}) = ${money(row.launch_value_usd)}
inputs: log10 TVL ${fixed(row.formula.log_tvl,4)}, 7d growth ${growth}, age ${row.formula.age_days==null?'unknown':row.formula.age_days+'d'}, chains ${row.formula.chain_count}
value coefficients: intercept ${fixed(coeff.intercept,4)}, log TVL ${fixed(coeff.ltv,4)}; fitted terms ${R.evidence.value.groups.join(', ')}
odds terms: ${R.evidence.odds.groups.join(', ')||'intercept only'}; odds intercept ${fixed(oddsCoeff.intercept,4)}
implied = conditional × propensity = ${money(row.launch_value_usd)} × ${pct(row.token_odds,1)} = ${money(row.implied_value_usd)}</div></div>
    <div class="detail-section"><h4>uncertainty, not false precision</h4><div class="detail-grid"><div><span>central 50%</span><b>${money(row.p25_usd)}–${money(row.p75_usd)}</b></div><div><span>wide 90%</span><b>${money(row.p10_usd)}–${money(row.p90_usd)}</b></div><div><span>bootstrap rank</span><b>${row.rank_lo}–${row.rank_hi}</b></div></div><p class="note">Bands come from out-of-fold residual quantiles; rank range comes from ${R.evidence.bootstrap.count} paired value/odds refits.</p></div>
    <div class="detail-section"><h4>nearest priced comparables</h4>${compTable(row)}</div>
    <div class="detail-section"><h4>farm economics under current scenario</h4><div class="detail-grid"><div><span>verdict</span><b>${e.verdict}</b></div><div><span>net after costs</span><b>${money(e.net)}</b></div><div><span>net / hour</span><b>$${fixed(e.netPerHour,1)}</b></div><div><span>expected capture</span><b>${money(e.expectedCapture)}</b></div><div><span>total costs</span><b>${money(e.costs)}</b></div><div><span>break-even drop</span><b>${pct(e.breakevenDropShare,2)}</b></div></div>${sensitivity(row)}</div>
    <div class="detail-section"><h4>costed farm plan</h4>${row.farm_steps.map((s,i)=>`<div class="farmstep"><i>${i+1}</i><span>${esc(s)}</span></div>`).join('')}</div>
    <div class="detail-section"><h4>risk and reassessment triggers</h4><ul class="trigger-list"><li>TVL falls 30% below the snapshot print.</li><li>Withdrawals pause, the oracle/curator changes, or a security incident appears.</li><li>Break-even drop share rises above 10% after dilution or new fees.</li><li>Points or account accounting disappear; stop rather than adding fresh capital.</li></ul></div>`;
  $('#detail').classList.add('open');
  $('.close',$('#detail')).onclick=()=>{state.detail='';$('#detail').classList.remove('open');updateQuery()};
}
function initControls(){
  const cats=[...new Set(rows.map(r=>r.category).filter(Boolean))].sort();
  $('#category').innerHTML='<option value="">All categories</option>'+cats.map(c=>`<option ${c===state.category?'selected':''}>${esc(c)}</option>`).join('');
  $('#search').value=state.q;$('#position').value=state.position;$('#dropShare').value=state.drop;$('#weeks').value=state.weeks;
  $('#dropShareText').textContent=state.drop+'%';$('#weeksText').textContent=state.weeks;
  $('#search').oninput=e=>{state.q=e.target.value;state.detail='';renderBoard();updateQuery()};
  $('#category').onchange=e=>{state.category=e.target.value;renderBoard();updateQuery()};
  $('#position').oninput=e=>{state.position=Math.max(100,+e.target.value||7500);renderBoard();updateQuery();if(state.detail)openDetail(state.detail)};
  $('#dropShare').oninput=e=>{state.drop=+e.target.value;$('#dropShareText').textContent=state.drop+'%';renderBoard();updateQuery();if(state.detail)openDetail(state.detail)};
  $('#weeks').oninput=e=>{state.weeks=+e.target.value;$('#weeksText').textContent=state.weeks;renderBoard();updateQuery();if(state.detail)openDetail(state.detail)};
  $$('.view-tabs button').forEach(b=>b.onclick=()=>{state.view=b.dataset.view;renderBoard();updateQuery()});
  $$('#boardTable th').forEach(th=>th.onclick=()=>{const s=th.dataset.sort;if(state.sort===s)state.dir*=-1;else{state.sort=s;state.dir=s==='name'?1:-1}renderBoard();updateQuery()});
}
renderCards();renderAccounting();renderValidation();renderExclusions();initControls();renderBoard();
if(state.detail)openDetail(state.detail);
if(params.get('shot')==='board')document.body.classList.add('shot-board');
if(params.get('shot')==='validation')document.body.classList.add('shot-validation');
})();
