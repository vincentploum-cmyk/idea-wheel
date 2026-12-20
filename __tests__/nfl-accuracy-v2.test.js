import { freezeAccuracy, gradeAccuracy, accuracySummary, accuracyActual, walkForwardProjections, pregameWindow } from '../lib/nfl/accuracy-v2';
const now=Date.parse('2026-12-20T16:00:00Z');
function board() { return { sources:{propfinder:{at:'2026-12-20T15:00:00Z'}}, games:[{id:'g1',date:'2026-12-20T18:00:00Z',state:'pre',final:false,tables:{a:{rows:[{id:'a',team:'A'}]}},sides:{A:{team:'A',players:[{key:'p',player:'Player',pos:'RB',plays:[{id:'a',market:'rush_yds',line:49.5,side:'over',p:.7,books:3,noVig:.5,actual:999,hit:true},{id:'b',market:'rush_yds',line:60,side:'under',p:.6,books:3,noVig:.4}]}]}}}],projections:{rows:{p:{game:'g1',team:'A',key:'p',player:'Player',pos:'RB',yards:{rush_yds:{proj:70,beforePages:60,actual:999,tiers:{strong:{mark:50,p:.7}}}},td:{p:.4,p2:.1,beforePages:.35,actual:99}}}}}; }
test('captures only pregame inputs and never overwrites after kickoff',()=>{const b=board();const first=freezeAccuracy(null,b,now);expect(first.logged).toBe(1);expect(first.log.games.g1.rows[0].actual).toBeUndefined();expect(first.log.games.g1.plays[0].hit).toBeUndefined();b.projections.rows.p.yards.rush_yds.proj=100;const updated=freezeAccuracy(first.log,b,now+60000);expect(updated.log.games.g1.rows[0].projection).toBe(100);const after=freezeAccuracy(updated.log,b,now+3*3600000);expect(after.logged).toBe(0);expect(after.log.games.g1).toEqual(updated.log.games.g1);});
test('rejects unknown kickoff, invalid or future source, and live games',()=>{for(const mutate of [b=>b.games[0].date='2026-12-20',b=>b.sources.propfinder.at=null,b=>b.sources.propfinder.at='2026-12-20T17:00:00Z',b=>b.games[0].state='in']){const b=board();mutate(b);expect(freezeAccuracy(null,b,now).logged).toBe(0);}});
test('scores point forecasts, ladder and TD separately; excludes pushes and unknown actuals',()=>{const snap=freezeAccuracy(null,board(),now).log.games.g1;const rows=gradeAccuracy(snap,r=>r.market==='rush_yds'?60:r.market==='anytime_td'?1:null);expect(rows.filter(r=>r.kind==='play')).toHaveLength(1);expect(rows.find(r=>r.kind==='play').fair).toBe(.5);expect(rows.find(r=>r.kind==='tier').hit).toBe(1);const s=accuracySummary(rows);expect(s.rush_yds.yards).toEqual({n:1,baseline:10,challenger:0,delta:-10});expect(s.anytime_td.td.brier).toBe(.36);expect(s.two_td.td).toBeNull();});
test('rejects a fabricated post-kickoff snapshot',()=>{const snap=freezeAccuracy(null,board(),now).log.games.g1;snap.at=snap.kickoff;expect(gradeAccuracy(snap,()=>1)).toEqual([]);});
test('does not use an under quote as an over probability',()=>{const plays=freezeAccuracy(null,board(),now).log.games.g1.plays;expect(plays[1].fair).toBeNull();});

test('identity is restricted to the recorded team and stable ID',()=>{
  const result={final:true,players:[{name:'Player',team:'B',espnId:'7',td:3},{name:'Player',team:'A',espnId:'8',td:1}]};
  const actualFor=(r,c)=>r.players.find(p=>p.name===c.player)||null;
  const statOf=r=>r.td;
  expect(accuracyActual(result,{player:'Player',team:'A',espnId:'8',market:'anytime_td'},actualFor,statOf)).toBe(1);
  expect(accuracyActual(result,{player:'Player',team:'A',espnId:'7',market:'anytime_td'},actualFor,statOf)).toBeNull();
  expect(accuracyActual(result,{player:'Player',team:'C',market:'anytime_td'},actualFor,statOf)).toBeNull();
});
test('projection calibration fits earlier weeks only and keeps post-season after regular season',()=>{
  const rows=[];
  for(const week of ['w15','w16','w17','w18','p1']) for(let i=0;i<80;i++)rows.push({week,game:week+'-'+Math.floor(i/10),market:'rush_yds',kind:'yards',projection:60,actual:week==='p1'?80:50});
  const r=walkForwardProjections(rows)['rush_yds:yards'];
  expect(r.weeks.map(w=>w.week)).toEqual(['w18','p1']);
  expect(r.weeks[0].bias).toBeLessThan(0);
  expect(r.weeks[1].bias).toBeLessThan(0);
  expect(r.productionPromotion).toBe(false);
});
test('snapshot requires an explicit UTC offset',()=>{const b=board();b.games[0].date='2026-12-20T18:00:00';expect(freezeAccuracy(null,b,now).logged).toBe(0);});
test('preserves backup QB rows and omits outcomes',()=>{const b=board();b.projections.rows.p.backup=true; const snap=freezeAccuracy(null,b,now).log.games.g1;expect(snap.rows[0].backup).toBe(true);expect(snap.plays[0].onBoard).toBe(true);});

test('pregame watch only rebuilds the board near an unstarted kickoff',()=>{
  const b=board();
  expect(pregameWindow(b.games,now)).toBe(false);
  expect(pregameWindow(b.games,now+3600000)).toBe(true);
  expect(pregameWindow(b.games,now+2*3600000)).toBe(false);
  b.games[0].final=true;
  expect(pregameWindow(b.games,now+3600000)).toBe(false);
});
