import { FORECAST_V2, forecastHistory, opportunityYards, opportunityTd, coherentFirst } from '../lib/nfl/forecast-v2';

const date='2026-12-20T18:00:00Z';
const logs=Array.from({length:8},(_,i)=>({
  date:new Date(Date.UTC(2026,10,1+i*5)).toISOString(),
  gameId:String(i),type:'REG',tgt:8,recYds:56,recTd:i%2,rushAtt:14,rushYds:60,rushTd:i%2,rzTgt:1,rzAtt:3,
  passAtt:32,passYds:224,passTd:3,
}));
const yard=(over={})=>opportunityYards({legacy:45,market:'rec_yds',logs,date,pos:'WR',volume:10,...over});
const td=(over={})=>opportunityTd({legacy:.30,logs,date,pos:'RB',carries:16,targets:4,prior:.035,teamFactor:1,...over});

test('receiving forecast is a nonzero, bounded blend of the legacy estimate and projected volume times efficiency',()=>{
  const r=yard();
  expect(r.candidate).toBe(70);
  expect(r.value).toBe(51.3);
  expect(r.legacy).toBe(45);
  expect(r.version).toBe(FORECAST_V2.version);
  expect(yard({volume:100}).value).toBeLessThanOrEqual(54);
});
test('rushing and passing forecasts use their own opportunities; backups and old games stay unchanged',()=>{
  expect(yard({market:'rush_yds',pos:'RB',volume:18}).value).toBeGreaterThan(45);
  const pass=yard({market:'pass_yds',pos:'QB',legacy:210,volume:36});
  expect(pass.candidate).toBe(252);
  expect(pass.value).toBeGreaterThan(210);
  expect(yard({market:'pass_yds',pos:'QB',backup:true})).toBeNull();
  expect(yard({date:'2026-12-19T18:00:00Z'})).toBeNull();
  expect(yard({settings:null})).toBeNull();
});
test('no same-day, future, pre-season, DNP, or duplicate game rows enter the forecast',()=>{
  const invalid=[{...logs[0],gameId:'today',date:'2026-12-20',recYds:999},{...logs[0],gameId:'future',date:'2026-12-21',recYds:999},
    {...logs[0],gameId:'pre',type:'PRE',recYds:999},{...logs[0],gameId:'dnp',played:false,recYds:999},logs[0]];
  expect(forecastHistory([...logs,...invalid],date)).toHaveLength(8);
  expect(yard({logs:[...logs,...invalid]}).value).toBe(yard().value);
  expect(yard({logs:logs.slice(0,2)})).toBeNull();
  expect(yard({logs:logs.map(g=>({...g,tgt:null}))})).toBeNull();
});
test('touchdown ensemble uses only scoring opportunities and ignores passing touchdowns',()=>{
  const r=td();
  expect(r.value).toBeGreaterThan(0);
  expect(r.value).toBeLessThan(1);
  expect(r.value).not.toBe(.30);
  expect(td({logs:logs.map(g=>({...g,passTd:99}))})).toEqual(r);
  expect(td({prior:null})).toBeNull();
  expect(td({pos:'QB',backup:true})).toBeNull();
  expect(td({settings:null})).toBeNull();
});
test('first-TD probabilities are exclusive, bounded by anytime, and omit inactive quarterback roles',()=>{
  const rows=Array.from({length:8},()=>({td:{lambda:.7,p:.503}}));
  rows.push({backup:true,td:{lambda:.5,p:.393,pFirst:.2}});
  const hazard=coherentFirst(rows,2,.06);
  expect(hazard).toBeGreaterThan(2);
  expect(rows.slice(0,8).reduce((s,r)=>s+r.td.pFirst,0)).toBeLessThan(1);
  expect(rows.every(r=>r.td.pFirst===null||r.td.pFirst<=r.td.p)).toBe(true);
  expect(rows[8].td.pFirst).toBeNull();
});
