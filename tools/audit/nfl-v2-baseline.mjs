// Download authenticated scorecards without printing the token. Run from repo root.
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const season=Number(process.argv[2] || 2026), through=Number(process.argv[3] || 15);
const token=process.env.NHL_ACTIONS_TOKEN;
if (!token || !Number.isInteger(season) || season<2000 || season>2100 || !Number.isInteger(through) || through<1 || through>18) throw new Error('Usage: NHL_ACTIONS_TOKEN=... node tools/audit/nfl-v2-baseline.mjs 2026 15');
const dir=path.resolve('.nhl-data/audit/nfl-v2',String(season));
await fs.mkdir(dir,{recursive:true});
let count=0;
for(let w=1;w<=through;w++) {
  const res=await fetch(`https://ideareels.io/api/nfl/scorecard?season=${season}&from=${w}&to=${w}&rows=1`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(300000)});
  if(!res.ok) throw new Error(`Scorecard week ${w}: HTTP ${res.status}`);
  const data=await res.json();
  if(!Array.isArray(data.rows?.plays)) throw new Error(`Unexpected scorecard format, week ${w}`);
  if(!data.rows.plays.length) {console.log(`Week ${w}: no graded rows`);continue;}
  await fs.writeFile(path.join(dir,`w${w}.json`),JSON.stringify(data)); count++;
  console.log(`Week ${w}: ${data.rows.plays.length} graded plays`);
}
if(count<4) throw new Error('Need at least four graded weeks for existing walk-forward audit');
console.log('REPLAY ONLY: historical stored pulls may include postgame defense / odds. Do not promote from this report alone.');
const r=spawnSync(process.execPath,['--import','./tools/audit/register.mjs','tools/audit/nfl-board-selection.mjs',dir],{stdio:'inherit'});
if(r.status!==0) process.exit(r.status || 1);
