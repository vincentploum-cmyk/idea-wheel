import assert from 'node:assert/strict';
import { nflMispricedRows, nflForecastProbability } from '../lib/nfl/mispriced';
import { mispricedRows, mispricedView } from '../lib/picks/mispriced';
import { FORECAST_V2 } from '../lib/nfl/forecast-v2';
import { chanceAtMark, residFor } from '../lib/nfl/projections';
import { freezeAccuracy, gradeAccuracy, accuracySummary } from '../lib/nfl/accuracy-v2';

const NOW = Date.parse('2026-12-20T15:00:00Z');
const plays = [
  {market:'rec_yds',line:49.5,side:'over',p:.01,odds:100,book:'Book A',main:true,noVig:.48},
  {market:'rec_yds',line:49.5,side:'under',p:.99,odds:-110,book:'Book B',main:true,noVig:.48},
  {market:'anytime_td',line:.5,side:'yes',p:.20,odds:200,main:true},
  {market:'h1_anytime_td',line:.5,side:'yes',p:.10,odds:300,main:true},
  {market:'first_td',line:.5,side:'yes',p:.20,odds:900,main:true},
  {market:'two_td',line:1.5,side:'yes',p:.05,odds:600,main:true},
  {market:'pass_td',line:1.5,side:'over',p:.58,odds:100,main:true},
];
const rung = (line,p,main=false) => ({line,p,main,odds:100,underOdds:-110,books:3,noVig:.48});
const y = {proj:65,sd:30,tiers:{strong:{mark:50,p:.70}}};
const fixture = () => {
  const pl = {key:'p',player:'Player',pos:'WR',plays:structuredClone(plays),ladders:{rec_yds:[rung(49.5,.01,true),rung(59.5,.4),rung(80,.4)],rush_yds:[rung(20.5,.5,true)]}};
  const g = {id:'g',date:'2026-12-20T18:00:00Z',state:'pre',away:'AAA',home:'BBB',sides:{AAA:{team:'AAA',opp:'BBB',players:[pl]}}};
  const row = {key:'p',player:'Player',team:'AAA',game:'g',pos:'WR',yards:{rec_yds:structuredClone(y)},td:{p:.45,p1h:.24,pFirst:.13,p2:.16}};
  return {games:[g],projections:{constants:{FORECAST_V2},rows:{'p|AAA':row}},sources:{propfinder:{at:'2026-12-20T14:00:00Z'}}};
};
const find = (rows,market,line,side='over') => rows.find(r=>r.market===market&&r.line===line&&r.side===side);

test('replaces legacy play and ladder chances before filtering, reprices both sides and keeps actual book quotes',()=>{
  const rows=nflMispricedRows(fixture(),{now:NOW});
  const over=find(rows,'rec_yds',49.5), under=find(rows,'rec_yds',49.5,'under');
  assert.equal(over.p,.70); assert.equal(over.edge,.20); assert.equal(over.ev,.40);
  assert.equal(over.book,'Book A'); assert.equal(over.legacyP,.01); assert.equal(over.noVig,.48);
  assert.equal(under.p,.30); assert.equal(under.book,'Book B'); assert.equal(under.noVig,.52);
  assert.equal(over.forecastSource,'projection'); assert.equal(over.p+under.p,1);
  assert.ok(mispricedView(rows,{minEdge:.03}).includes(over));
  const alt=find(rows,'rec_yds',59.5), altUnder=find(rows,'rec_yds',59.5,'under');
  assert.equal(alt.p,chanceAtMark(y,60,'rec_yds',residFor('rec_yds','WR')));
  assert.equal(alt.p+altUnder.p,1); assert.ok(alt.p<=over.p);
});

test('uses exactly the four live scorer probabilities, but never a different touchdown market',()=>{
  const rows=nflMispricedRows(fixture(),{now:NOW});
  assert.equal(find(rows,'anytime_td',.5,'yes').p,.45);
  assert.equal(find(rows,'h1_anytime_td',.5,'yes').p,.24);
  assert.equal(find(rows,'first_td',.5,'yes').p,.13);
  assert.equal(find(rows,'two_td',1.5,'yes').p,.16);
  const pass=find(rows,'pass_td',1.5);
  assert.equal(pass.p,.58); assert.equal(pass.forecastSource,'legacy');
});

test('covered ambiguous, missing, backup and wrong-game forecasts are suppressed, not reverted to stale probabilities',()=>{
  const b=fixture();
  let rows=nflMispricedRows(b,{now:NOW});
  assert.equal(find(rows,'rec_yds',80),undefined);
  assert.equal(find(rows,'rush_yds',20.5),undefined);
  b.projections.rows['p|AAA'].backup=true;
  rows=nflMispricedRows(b,{now:NOW});
  assert.deepEqual(rows.map(r=>r.market),['pass_td']);
  b.projections.rows['p|AAA'].backup=false;
  b.projections.rows['p|AAA'].game='other';
  assert.deepEqual(nflMispricedRows(b,{now:NOW}).map(r=>r.market),['pass_td']);
});

test('the rollback switch and older games preserve the shared model; other sports need no new projection',()=>{
  const b=fixture(); b.projections.constants.FORECAST_V2=null;
  const old=mispricedRows(b,{now:NOW});
  assert.deepEqual(nflMispricedRows(b,{now:NOW}).map(({forecastSource,...r})=>r),old);
  assert.equal(nflForecastProbability({constants:{FORECAST_V2}}, {game:{date:'2026-12-19'},market:'rec_yds'}),undefined);
  assert.equal(nflMispricedRows(fixture(),{now:Date.parse('2026-12-20T19:00:00Z')}).length,0);
});

test('the prospective audit records updated Mispriced separately and grades the same displayed probability',()=>{
  const b=fixture(); const rows=nflMispricedRows(b,{now:NOW});
  const snap=freezeAccuracy(null,b,NOW,rows).log.games.g;
  const p=find(snap.mispriced,'rec_yds',49.5);
  assert.equal(p.p,.70); assert.equal(p.legacy,.01); assert.equal(p.onBoard,true); assert.equal(p.edge,.20);
  assert.ok(!snap.mispriced.some(r=>r.market==='pass_td'));
  const result=gradeAccuracy(snap,r=>r.market==='rec_yds'?55:1);
  assert.ok(result.some(r=>r.kind==='mispriced'&&r.market==='rec_yds'&&r.p===.70&&r.hit===1));
  assert.ok(accuracySummary(result).rec_yds.mispricedVsLegacy.n>0);
});

test('rushing, passing and receptions use their own positional residual curve',()=>{
  const b=fixture(), row=b.projections.rows['p|AAA'];
  const pl=b.games[0].sides.AAA.players[0];
  for(const [market,pos,line,proj,sd] of [['rush_yds','RB',49.5,66,35],['pass_yds','QB',224.5,251,55],['receptions','WR',4.5,6,3]]) {
    row.pos=pos; pl.pos=pos;
    row.yards[market]={proj,sd};
    pl.ladders[market]=[rung(line,.4,true)];
    const rows=nflMispricedRows(b,{now:NOW});
    assert.equal(find(rows,market,line).p,chanceAtMark(row.yards[market],line+.5,market,residFor(market,pos)));
  }
});
