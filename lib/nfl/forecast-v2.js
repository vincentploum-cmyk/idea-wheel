// Live NFL ensemble: existing fitted forecast + a conservative opportunity-first
// estimate from the same timestamped PropFinder game logs. No fitted nflverse
// weights are assumed. These blend limits are engineering defaults, not backtested.
export const FORECAST_V2 = Object.freeze({ version: 'nfl-forecast-v2-live-1', from: '2026-12-20', weight: 0.25, maxRelativeMove: 0.20 });
const num = x => typeof x === 'number' && Number.isFinite(x);
const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x));
const round = (x,n=3) => Math.round(x*10**n)/10**n;
const validDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) && Number.isFinite(Date.parse(d.slice(0,10)+'T00:00:00Z'));
const active = g => g.played !== false && (g.played === true || ['passAtt','rushAtt','tgt','rec'].some(k=>num(g[k])&&g[k]>0));
const mean = xs => xs.reduce((a,b)=>a+b,0)/xs.length;
const sum = (rows,key) => rows.reduce((a,r)=>a+r[key],0);
const pct = x => num(x)&&x>=0&&x<=1;
export const activeForecast = (settings, date) => !!settings && validDate(date) && date.slice(0,10)>=settings.from;

// Strictly prior dates and unique game records: no final result, future game,
// or unplayed row can become a feature. Retain genuine zero-volume played rows.
export function forecastHistory(logs,date,{qbStarts=false}={}) {
  if(!validDate(date))return [];
  const day=date.slice(0,10), seen=new Set();
  return [...(logs||[])].filter(g=>g&&validDate(g.date)&&g.date.slice(0,10)<day&&
    (!g.type||['REG','PST'].includes(g.type))&&active(g)&&(!qbStarts||g.passAtt>=10))
    .sort((a,b)=>b.date.localeCompare(a.date)).filter(g=>{
      const id=g.gameId!=null?String(g.gameId):g.date.slice(0,10);
      if(seen.has(id))return false;
      seen.add(id);return true;
    }).slice(0,12);
}
const SPECS={
  rec_yds:{v:'tgt',y:'recYds',min:10,shrink:15,max:25,move:12},
  rush_yds:{v:'rushAtt',y:'rushYds',min:12,shrink:20,max:20,move:15},
  pass_yds:{v:'passAtt',y:'passYds',min:60,shrink:80,max:15,move:25},
};
const move=(base,next,settings,maxMove,minMove=2)=>{
  const cap=Math.min(maxMove,Math.max(minMove,Math.abs(base)*settings.maxRelativeMove));
  return base+clamp(settings.weight*(next-base),-cap,cap);
};

// Project the volume independently from efficiency. Use the board's pregame
// targets/carries/attempts when available, otherwise prior-five actual volume.
// Shrink short-term efficiency to the player's longer per-opportunity rate.
export function opportunityYards({legacy,market,logs,date,pos,backup=false,volume,roleFactor=1,settings=FORECAST_V2}) {
  const s=SPECS[market];
  if(!s||!num(legacy)||legacy<0||!activeForecast(settings,date)||(pos==='QB'&&backup)||
    (market==='pass_yds'&&pos!=='QB')||(market==='rec_yds'&&pos==='QB'))return null;
  const history=forecastHistory(logs,date,{qbStarts:pos==='QB'}).filter(g=>num(g[s.v])&&g[s.v]>=0&&num(g[s.y])&&(g[s.v]>0||g[s.y]===0));
  if(history.length<3)return null;
  const attempts=sum(history,s.v);
  if(attempts<s.min)return null;
  const recent=history.slice(0,5), n=sum(recent,s.v);
  const prior=clamp(sum(history,s.y)/attempts,-s.max,s.max);
  const short=n>0?clamp(sum(recent,s.y)/n,-s.max,s.max):prior;
  const efficiency=(n*short+s.shrink*prior)/(n+s.shrink);
  const projected=num(volume)&&volume>=0?volume:mean(recent.map(g=>g[s.v]));
  const candidate=Math.max(0,projected*efficiency*clamp(num(roleFactor)?roleFactor:1,0.6,1.4));
  const value=Math.max(0,move(legacy,candidate,settings,s.move));
  return {version:settings.version,legacy:round(legacy,1),candidate:round(candidate,1),value:round(value,1),volume:round(projected,1),efficiency:round(efficiency),n:history.length,opportunities:attempts,weight:settings.weight};
}

// A scorer's touchdowns per projected touch, separately for carries and targets.
// Position-wide rate is the shrinkage prior. Passing TDs never count as scorer TDs.
// The red-zone role trend contributes only when the provider actually reports enough
// paired red-zone fields; missing red-zone figures are not treated as zero.
export function opportunityTd({legacy,logs,date,pos,backup=false,carries,targets,prior,teamFactor=1,settings=FORECAST_V2}) {
  if(!pct(legacy)||!activeForecast(settings,date)||(pos==='QB'&&backup)||!num(prior)||prior<0)return null;
  const history=forecastHistory(logs,date,{qbStarts:pos==='QB'});
  if(history.length<3)return null;
  let raw=0,totalTouches=0,covered=0;
  for(const [volume,att,td,rz] of [[carries,'rushAtt','rushTd','rzAtt'],[pos==='QB'?0:targets,'tgt','recTd','rzTgt']]){
    if(!num(volume)||volume<0)return null;
    if(!volume)continue;
    const rows=history.filter(g=>num(g[att])&&g[att]>=0&&num(g[td])&&g[td]>=0&&g[td]<=g[att]);
    if(rows.length<3||sum(rows,att)<5){raw+=volume*prior;continue;}
    const recent=rows.slice(0,5), n=sum(rows,att), recentN=sum(recent,att);
    totalTouches+=n;
    const rate=(sum(rows,td)+20*prior)/(n+20);
    const short=(sum(recent,td)+15*rate)/(recentN+15);
    const rzRows=rows.filter(g=>num(g[rz])&&g[rz]>=0&&g[rz]<=g[att]);
    let role=1;
    // Only compare rates on substantially complete and nonempty red-zone history.
    if(rzRows.length>=Math.max(5,Math.ceil(rows.length*.75))){
      const last=rzRows.slice(0,5), baseN=sum(rzRows,att), lastN=sum(last,att);
      if(baseN>=15&&lastN>=8&&sum(rzRows,rz)>0){
        const base=sum(rzRows,rz)/baseN;
        const recentRate=(sum(last,rz)+12*base)/(lastN+12);
        if(base>0)role=clamp(recentRate/base,.85,1.15);
      }
    }
    raw+=volume*short*role;covered++;
  }
  if(!covered||totalTouches<10)return null;
  const candidateLambda=raw*clamp(num(teamFactor)?teamFactor:1,.6,1.6);
  const legacyLambda=-Math.log1p(-Math.min(legacy,.999));
  const blended=Math.max(0,move(legacyLambda,candidateLambda,settings,.30,.06));
  const candidate=1-Math.exp(-candidateLambda), value=1-Math.exp(-blended);
  return {version:settings.version,legacy:round(legacy),candidate:round(candidate),value:round(Math.min(.999,value)),lambda:round(blended),n:history.length,opportunities:totalTouches,weight:settings.weight};
}

// A game has at most one first scorer. Preserve an explicit reserve for non-listed
// scorers and the probability of no touchdown. Never inflate to match the team total.
export function coherentFirst(rows,gameLambda,other=.06) {
  const starters=rows.filter(r=>!r.backup&&num(r.td?.lambda)&&r.td.lambda>=0);
  const sumLambda=starters.reduce((s,r)=>s+r.td.lambda,0);
  const hazard=Math.max(num(gameLambda)?gameLambda:0,sumLambda/(1-clamp(other,0,.5)));
  const p=hazard>0?-Math.expm1(-hazard):0;
  for(const row of rows){
    if(!row.td)continue;
    if(row.backup){row.td.pFirst=null;continue;}
    if(!num(row.td.lambda)||row.td.lambda<0||!(hazard>0))continue;
    const result=row.td.lambda/hazard*p;
    row.td.pFirst=Math.min(pct(row.td.p)?row.td.p:1,round(result));
  }
  return hazard;
}
