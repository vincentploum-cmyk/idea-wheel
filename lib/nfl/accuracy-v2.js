// Prospective NFL accuracy cohort. Keep legacy and live ensemble predictions paired.
export const ACCURACY_VERSION = 'nfl-v2-shadow-1';
export const YARDS = ['rec_yds', 'rush_yds', 'pass_yds'];
const TD = { p: 'anytime_td', p1h: 'h1_anytime_td', p2: 'two_td', pFirst: 'first_td' };
const finite = x => typeof x === 'number' && Number.isFinite(x);
const prob = x => finite(x) && x >= 0 && x <= 1;
export const snapshotTime = x => typeof x === 'string' && /T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(x) ? Date.parse(x) : NaN;
const time = snapshotTime;
export function pregameWindow(games, now=Date.now(), minutes=90) {
  return (games||[]).some(g=>!g.final && (!g.state||g.state==='pre'||g.state==='scheduled') &&
    Number.isFinite(time(g.date)) && time(g.date)>now && time(g.date)-now<=minutes*60000);
}
const round = x => Math.round(x * 10000) / 10000;
const clip = x => Math.min(.999,Math.max(.001,x));
const logit = x => Math.log(clip(x)/(1-clip(x)));
const sigmoid = x => 1/(1+Math.exp(-x));
const marketOK = m => YARDS.includes(m) || Object.values(TD).includes(m);
const ident = r => ({ key: r.key, player: r.player, team: r.team, pos: r.pos ?? null, espnId: r.espnId == null ? null : String(r.espnId), backup: !!r.backup });
// Recompute the documented ±12% cap after removing one input page. Do not divide the capped final factor.
function pageAlternatives(y, td=false) {
  if (!finite(y?.beforePages) || !y.pages?.parts?.length) return {};
  const parts=y.pages.parts.filter(p=>typeof p.page==='string'&&finite(p.factor));
  return Object.fromEntries([...new Set(parts.map(p=>p.page))].map(page=>{
    const f=Math.min(1.12,Math.max(.88,parts.filter(p=>p.page!==page).reduce((s,p)=>s*p.factor,1)));
    return [page,td?Math.round((1-Math.exp(Math.log(1-Math.min(.999,y.beforePages))*f))*1000)/1000:Math.round(y.beforePages*f*10)/10];
  }));
}

/** Capture a board exactly as observed, with outcomes deliberately excluded. */
export function freezeAccuracy(prev, board, now = Date.now(), pricedRows = []) {
  if (!Number.isFinite(now)) throw new Error('Invalid snapshot clock');
  const log = { version: ACCURACY_VERSION, games: { ...(prev?.version === ACCURACY_VERSION ? prev.games : {}) } };
  const pullAt = board?.sources?.propfinder?.at;
  const source = time(pullAt);
  let logged = 0, late = 0, skipped = 0;
  // Same default filter as the NFL Mispriced view, including its first 100 rows.
  // Keep it distinct from the original priced board's plays and cohorts.
  const projectedPrices = pricedRows.filter(r => r.forecastSource === 'projection' && prob(r.p));
  const defaultShown = new Set(projectedPrices.filter(r => r.main && r.edge >= .03).slice(0,100).map(r => r.id));
  for (const g of board?.games || []) {
    const kickoff = time(g.date), id = String(g.id);
    if (!Number.isFinite(kickoff) || !g.id) { skipped++; continue; }
    if (g.final || (g.state && g.state !== 'pre' && g.state !== 'scheduled') || now >= kickoff) { if (!log.games[id]) late++; continue; }
    if (!Number.isFinite(source) || source > now || source >= kickoff || now - source > 8 * 86400000) { skipped++; continue; }
    if (log.games[id] && time(log.games[id].at) >= now) continue;
    const rows = [], plays = [];
    const shown = new Set(Object.values(g.tables || {}).flatMap(t => (t.rows || []).filter(r => !r.under && !r.sheetOnly).map(r => `${r.team}|${r.id}`)));
    for (const r of Object.values(board?.projections?.rows || {})) {
      if (String(r.game) !== id || r.final) continue;
      for (const market of YARDS) {
        const y = r.yards?.[market];
        if (!finite(y?.proj)) continue;
        rows.push({ ...ident(r), market, projection: y.proj, legacy: finite(y.forecastV2?.legacyFinal) ? y.forecastV2.legacyFinal : y.proj, forecastV2: y.forecastV2?.version ?? null, withoutPages: finite(y.beforePages) ? y.beforePages : y.proj,
          pageAlternatives: pageAlternatives(y), modelOnly: finite(y.model?.pred) ? y.model.pred : null, beforeModel: finite(y.model?.before) ? y.model.before : null, floor: finite(y.floor) ? y.floor : null, ceiling: finite(y.ceiling) ? y.ceiling : null, line: finite(y.line) ? y.line : null, sd: finite(y.sd) ? y.sd : null,
          tiers: Object.values(y.tiers || {}).filter(t => finite(t?.mark) && prob(t.p)).map(t => ({ mark: t.mark, p: t.p })) });
      }
      for (const [field, market] of Object.entries(TD)) {
        if (!prob(r.td?.[field])) continue;
        const old = ({p:r.td.forecastV2?.legacyFinal,p1h:r.td.forecastV2?.legacy1h,p2:r.td.forecastV2?.legacy2,pFirst:r.td.legacyFirst})[field];
        rows.push({ ...ident(r), market, p: r.td[field], legacy: prob(old) ? old : r.td[field], forecastV2: r.td.forecastV2?.version ?? null, withoutPages: field === 'p' ? (prob(r.td.beforePages) ? r.td.beforePages : r.td.p) : null, modelOnly: field === 'p' && prob(r.td.model?.pred) ? r.td.model.pred : null, pageAlternatives: field==='p'?pageAlternatives(r.td,true):{} });
      }
    }
    // First-TD outcomes are mutually exclusive. Score a normalization challenger only
    // when the summed listed-player probabilities exceed one. Never publish it live.
    const first = rows.filter(r => r.market === 'first_td' && !r.backup);
    const total = first.reduce((sum,r)=>sum+r.p,0);
    for (const r of first) r.coherent = total > 1 ? r.p / total : r.p;
    for (const side of Object.values(g.sides || {})) for (const p of side.players || []) {
      if (p.out) continue;
      for (const x of p.plays || []) {
        if (!marketOK(x.market) || !prob(x.p) || !finite(x.line)) continue;
        // In the current NFL shared board, noVig is an OVER/YES quote, not an under quote.
        // Exclude under/no from this candidate rather than risk misreading the quote's orientation.
        const over = x.side === 'over' || x.side === 'yes';
        const fair = over && x.books >= 2 && prob(x.noVig) && x.noVig > 0 && x.noVig < 1 ? x.noVig : null;
        plays.push({ ...ident({ ...p, team: side.team }), market: x.market, line: x.line, side: x.side, p: x.p, raw: prob(x.raw) ? x.raw : x.p,
          fair, onBoard: shown.has(`${side.team}|${x.id}`), steep: !!x.steep, odds: finite(x.odds) ? x.odds : null });
      }
    }
    const mispriced = projectedPrices.filter(r => String(r.game) === id).map(r => ({
      ...ident(board.projections?.rows?.[`${r.key}|${r.team}`] || r), market:r.market, line:r.line, side:r.side,
      p:r.p, legacy:prob(r.legacyP) ? r.legacyP : null, fair:prob(r.noVig) ? r.noVig : null,
      odds:r.odds, implied:r.implied, edge:r.edge, ev:r.ev, main:!!r.main, onBoard:defaultShown.has(r.id),
    }));
    if (!rows.length && !plays.length && !mispriced.length) { skipped++; continue; }
    log.games[id] = { at: new Date(now).toISOString(), kickoff: g.date, pullAt, model: board.projections?.constants?.FORECAST_V2?.version && g.date.slice(0,10)>=board.projections.constants.FORECAST_V2.from ? board.projections.constants.FORECAST_V2.version : board.projections?.constants?.MODEL?.version ?? null, away: g.away, home: g.home, rows, plays, ...(mispriced.length ? { mispriced } : {}) };
    logged++;
  }
  return { log, logged, late, skipped };
}

/** Grade snapshots using only the official completed-game result adapter. */
// Identity must match the actual team; the shared scoreboard helper falls
// back to the first namesake and is therefore insufficient for research.
export function accuracyActual(result, row, actualFor, statOf) {
  if (!result?.final || !row.team) return null;
  const players = (result.players || []).filter(p => p.team === row.team);
  const exact = row.espnId ? players.filter(p => p.espnId != null && String(p.espnId) === row.espnId) : [];
  if (exact.length > 1) return null;
  const named = exact.length ? [] : players.filter(p => actualFor({ players: [p] }, row) === p);
  if (named.length > 1) return null;
  const line = exact[0] || named[0];
  if (!line || line.played === false || (row.espnId && line.espnId && String(line.espnId) !== row.espnId)) return null;
  // Missing scorer identity in a game with at least one known player TD is not a zero.
  if (row.market === 'first_td' && !result.firstTd && result.players.some(p=>p.td>0)) return null;
  return statOf(line,row.market);
}

export function gradeAccuracy(game, actualOf) {
  const t = time(game?.at), k = time(game?.kickoff), s = time(game?.pullAt);
  if (![t,k,s].every(Number.isFinite) || !(s <= t && t < k) || t-s>8*86400000) return [];
  const graded = [];
  for (const row of game.rows || []) {
    const actual = actualOf(row);
    if (!finite(actual)) continue;
    if (YARDS.includes(row.market)) {
      graded.push({ ...row, kind: 'yards', actual });
      for (const tier of row.tiers || []) graded.push({ ...row, kind: 'tier', mark: tier.mark, p: tier.p, hit: Number(actual >= tier.mark), actual });
    } else {
      graded.push({ ...row, kind: 'td', actual, hit: Number(actual >= (row.market === 'two_td' ? 2 : 1)) });
    }
  }
  for (const [kind, group] of [['play',game.plays],['mispriced',game.mispriced]]) for (const row of group || []) {
    const actual = actualOf(row);
    if (!finite(actual) || actual === row.line) continue;
    const over = row.side === 'over' || row.side === 'yes';
    if (!over && row.side !== 'under' && row.side !== 'no') continue;
    graded.push({ ...row, kind, actual, hit: Number(over ? actual > row.line : actual < row.line) });
  }
  return graded;
}

function compare(rows, baseline, challenger, target, loss) {
  const paired = rows.filter(r => finite(r[baseline]) && finite(r[challenger]) && finite(r[target]));
  if (!paired.length) return null;
  const avg = field => paired.reduce((s,r) => s + loss(r[field],r[target]),0)/paired.length;
  return { n: paired.length, baseline: round(avg(baseline)), challenger: round(avg(challenger)), delta: round(avg(challenger)-avg(baseline)) };
}
const abs = (a,b) => Math.abs(a-b);
const square = (a,b) => (a-b)**2;
function calibration(rows) {
  const xs = rows.filter(r => prob(r.p) && (r.hit === 0 || r.hit === 1));
  if (!xs.length) return null;
  const avg = fn => round(xs.reduce((s,r) => s+fn(r),0)/xs.length);
  return { n: xs.length, predicted: avg(r=>r.p), actual: avg(r=>r.hit), brier: avg(r=>square(r.p,r.hit)), buckets: Array.from({length:10},(_,i)=>{
    const a=xs.filter(r=>Math.min(9,Math.floor(r.p*10))===i); return a.length?{ lo:i/10,hi:(i+1)/10,n:a.length,predicted:round(a.reduce((s,r)=>s+r.p,0)/a.length),actual:round(a.reduce((s,r)=>s+r.hit,0)/a.length)}:null;
  }).filter(Boolean) };
}
export function accuracySummary(rows) {
  const out = {};
  for (const market of [...YARDS,...Object.values(TD),...(rows.some(r=>r.kind==='mispriced'&&r.market==='receptions')?['receptions']:[])]) {
    const all = rows.filter(r=>r.market===market), yards = all.filter(r=>r.kind==='yards'), td = all.filter(r=>r.kind==='td'), plays = all.filter(r=>r.kind==='play'), tiers = all.filter(r=>r.kind==='tier');
    const summary = { liveVsLegacy: YARDS.includes(market) ? compare(yards,'legacy','projection','actual',abs) : compare(td,'legacy','p','hit',square), yards: compare(yards,'projection','withoutPages','actual',abs), td: calibration(td), tdWithoutPages: compare(td,'p','withoutPages','hit',square), tdModelOnly: compare(td,'p','modelOnly','hit',square), firstTdCoherence: compare(td,'p','coherent','hit',square), tiers: calibration(tiers), plays: calibration(plays), shown: calibration(plays.filter(r=>r.onBoard)), marketAnchor: compare(plays,'p','fair','hit',square), shownMarketAnchor: compare(plays.filter(r=>r.onBoard),'p','fair','hit',square) };
    const mispriced = all.filter(r=>r.kind==='mispriced');
    summary.mispriced = calibration(mispriced);
    summary.mispricedVsLegacy = compare(mispriced,'legacy','p','hit',square);
    summary.mispricedVsMarket = compare(mispriced,'fair','p','hit',square);
    summary.mispricedShown = calibration(mispriced.filter(r=>r.onBoard));
    if (yards.length) {
      summary.modelOnly = compare(yards,'projection','modelOnly','actual',abs);
      const interval = yards.filter(r=>finite(r.floor)&&finite(r.ceiling));
      summary.interval = interval.length ? {n:interval.length,coverage:round(interval.filter(r=>r.floor<=r.actual&&r.actual<=r.ceiling).length/interval.length)} : null;
      summary.byRole = Object.fromEntries(['starterOrSkill','backup'].map(role=>[role,compare(yards.filter(r=>r.backup===(role==='backup')),'projection','withoutPages','actual',abs)]));
      summary.within10 = round(yards.filter(r=>abs(r.projection,r.actual)<=10).length/yards.length);
      summary.largeError = round(yards.filter(r=>abs(r.projection,r.actual)>30).length/yards.length);
      summary.bias = round(yards.reduce((s,r)=>s+r.projection-r.actual,0)/yards.length);
      summary.byPosition = Object.fromEntries([...new Set(yards.map(r=>r.pos))].map(pos=>[pos,compare(yards.filter(r=>r.pos===pos),'projection','withoutPages','actual',abs)]));
    }
    const relevant=YARDS.includes(market)?yards:td;
    summary.pageAblation=Object.fromEntries([...new Set(relevant.flatMap(r=>Object.keys(r.pageAlternatives||{})))].map(page=>[page,compare(relevant.map(r=>({...r,alternative:r.pageAlternatives?.[page]})),YARDS.includes(market)?'projection':'p','alternative',YARDS.includes(market)?'actual':'hit',YARDS.includes(market)?abs:square)]));
    out[market] = summary;
  }
  return out;
}


/** Prospective calibration experiment. Train only on earlier weeks. No live override is emitted. */
export function walkForwardCalibration(rows) {
  const plays=rows.filter(r=>r.kind==='play'&&prob(r.fair)&&r.fair>0&&r.fair<1&&prob(r.raw)&&[0,1].includes(r.hit)&&typeof r.week==='string');
  const groups={yards:plays.filter(r=>YARDS.includes(r.market)),touchdowns:plays.filter(r=>!YARDS.includes(r.market))};
  const out={};
  const predict=(r,a,w)=>sigmoid(logit(r.fair)+a+w*(logit(r.raw)-logit(r.fair)));
  const mean=(r,fn)=>r.length?r.reduce((s,x)=>s+fn(x),0)/r.length:null;
  for(const [name,list] of Object.entries(groups)) {
    const ordinal=w=>w.startsWith('p')?18+Number(w.slice(1)):Number(w.slice(1));
    const weeks=[...new Set(list.map(r=>r.week))].sort((a,b)=>ordinal(a)-ordinal(b)), scored=[];
    for(let i=3;i<weeks.length;i++) {
      const train=list.filter(r=>ordinal(r.week)<ordinal(weeks[i])), test=list.filter(r=>r.week===weeks[i]);
      if(train.length<300||test.length<30)continue;
      let best={a:0,w:0,loss:mean(train,r=>square(r.fair,r.hit))};
      for(const a of [-.4,-.2,-.1,0,.1,.2,.4])for(const w of [0,.1,.25,.5,.75,1]){
        const loss=mean(train,r=>square(predict(r,a,w),r.hit))+.0005*(a*a+w*w);
        if(loss<best.loss)best={a,w,loss};
      }
      scored.push({week:weeks[i],n:test.length,printed:round(mean(test,r=>square(r.p,r.hit))),modelWeight:best.w,intercept:best.a,raw:round(mean(test,r=>square(r.raw,r.hit))),market:round(mean(test,r=>square(r.fair,r.hit))),candidate:round(mean(test,r=>square(predict(r,best.a,best.w),r.hit)))});
    }
    const total=scored.reduce((s,r)=>s+r.n,0); const avg=k=>total?round(scored.reduce((s,r)=>s+r[k]*r.n,0)/total):null;
    const raw=avg('raw'),market=avg('market'),printed=avg('printed'),candidate=avg('candidate');
    out[name]={n:total,weeks:scored,raw,market,printed,candidate,eligibleForFurtherReview:scored.length>=3&&total>=300&&candidate<raw&&candidate<market&&candidate<printed&&scored.every(r=>r.candidate<=r.printed),productionPromotion:false};
  }
  return out;
}

// Per-market calibration of the *projection tabs*, independently of priced plays.
// An intercept/temperature is monotone within a market, so all yardage tiers retain
// their ordering. The TD markets are evaluated separately, never auto-published.
export function walkForwardProjections(rows) {
  const ordinal = w => w.startsWith('p') ? 18 + Number(w.slice(1)) : Number(w.slice(1));
  const mean = (xs, fn) => xs.reduce((s,r)=>s+fn(r),0)/xs.length;
  const median = xs => { const a=xs.slice().sort((a,b)=>a-b); return (a[(a.length-1)>>1]+a[a.length>>1])/2; };
  const summaries = {};
  for (const market of [...YARDS,...Object.values(TD)]) {
    for (const kind of (YARDS.includes(market)?['yards','tier']:['td'])) {
      const list=rows.filter(r=>r.market===market&&r.kind===kind&&!r.backup&&typeof r.week==='string'&&
        (kind==='yards'?finite(r.projection)&&finite(r.actual):prob(r.p)&&[0,1].includes(r.hit)));
      const weeks=[...new Set(list.map(r=>r.week))].sort((a,b)=>ordinal(a)-ordinal(b));
      const scored=[], pairs=[];
      for(let i=3;i<weeks.length;i++){
        const week=weeks[i], train=list.filter(r=>ordinal(r.week)<ordinal(week)), test=list.filter(r=>r.week===week);
        if(train.length<200||test.length<25)continue;
        let predict, params, loss, truth, baseline;
        if(kind==='yards'){
          // Median residual for MAE, shrunk toward zero to reduce small-sample noise.
          const bias=median(train.map(r=>r.actual-r.projection))*train.length/(train.length+200);
          params={bias:round(bias)}; predict=r=>r.projection+bias; loss=abs; truth=r=>r.actual; baseline=r=>r.projection;
        }else{
          loss=square; truth=r=>r.hit; baseline=r=>r.p;
          let best={a:0,b:1,l:mean(train,r=>square(r.p,r.hit))};
          for(const a of [-.6,-.4,-.2,0,.2,.4,.6])for(const b of [.5,.75,1,1.25]){
            const l=mean(train,r=>square(sigmoid(a+b*logit(r.p)),r.hit))+.001*(a*a+(b-1)**2);
            if(l<best.l)best={a,b,l};
          }
          params={intercept:best.a,temperature:best.b}; predict=r=>sigmoid(best.a+best.b*logit(r.p));
        }
        const a=mean(test,r=>loss(baseline(r),truth(r))), b=mean(test,r=>loss(predict(r),truth(r)));
        scored.push({week,n:test.length,baseline:round(a),candidate:round(b),...params});
        for(const r of test) pairs.push({game:r.game,base:loss(baseline(r),truth(r)),fit:loss(predict(r),truth(r))});
      }
      const n=pairs.length, base=n?mean(pairs,r=>r.base):null, fit=n?mean(pairs,r=>r.fit):null;
      // Game-cluster uncertainty: resample whole games rather than correlated rungs/players.
      const clusters=new Map();
      for(const r of pairs){if(!r.game)continue;const c=clusters.get(r.game)||{n:0,d:0};c.n++;c.d+=r.fit-r.base;clusters.set(r.game,c);}
      const games=[...clusters.values()];let interval=null;
      if(games.length>=20){
        let seed=20261220;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
        const draws=Array.from({length:1000},()=>{let d=0,count=0;for(let j=0;j<games.length;j++){const g=games[Math.floor(rng()*games.length)];d+=g.d;count+=g.n;}return d/count;}).sort((a,b)=>a-b);
        interval=[round(draws[25]),round(draws[974])];
      }
      summaries[market+':'+kind]={n,games:games.length,metric:kind==='yards'?'MAE':'Brier',baseline:base==null?null:round(base),candidate:fit==null?null:round(fit),delta95:interval,weeks:scored,eligibleForFurtherReview:scored.length>=3&&n>=300&&interval!=null&&interval[1]<0&&scored.every(r=>r.candidate<=r.baseline),productionPromotion:false};
    }
  }
  return summaries;
}
