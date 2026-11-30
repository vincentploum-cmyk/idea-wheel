// The weekly Patterns refit's own gates (tools/predictors/patterns-refit.sh, nhl-patterns-refit.yml): a failed
// refit fails the run, the row gate counts this season's rules only, no game yet is a clean stop, and the
// exported trees stay valid JSON.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gbChance } from '../lib/nhl-data/patterns-model-pure.js';

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'tools/predictors/patterns-refit.sh');
const sh = (cmd, env = {}) => spawnSync('bash', ['-c', cmd], { encoding: 'utf8', cwd: ROOT, env: { ...process.env, ...env } });
// The script needs GNU date (-d) and python3: the runner has both, a Mac's own date does not.
const gnu = sh('date -d 2027-07-04 +%F && python3 -I -c "import json"').status === 0;
const onRunner = gnu ? test : test.skip;
const sig = (z) => 1 / (1 + Math.exp(-z));

describe('patterns refit: the gates', () => {
  onRunner('no regular-season game between the season\'s start and `through`: says so and stops clean', () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'refit-'));
    try {
      const r = spawnSync('bash', [SCRIPT, '2027-07-04', work], { encoding: 'utf8', cwd: os.tmpdir() });
      expect(r.stdout).toMatch(/no regular-season game between 2027-09-25 and 2027-07-04/);
      expect(r.status).toBe(0);
      expect(fs.existsSync(path.join(work, 'refit.txt'))).toBe(false);
    } finally { fs.rmSync(work, { recursive: true, force: true }); }
  });

  onRunner('the shipped rows count only when the shipped rules are this season\'s', () => {
    const line = fs.readFileSync(SCRIPT, 'utf8').split('\n').find((l) => l.startsWith('shipped='));
    const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/nhl-data/patterns-rules.json'), 'utf8'));
    const season = `${Number(rules.fit[0].slice(0, 4)) - (Number(rules.fit[0].slice(5, 7)) >= 7 ? 0 : 1)}`;
    const read = (from) => sh(`${line}\necho "$shipped"`, { from }).stdout.trim();
    expect(read(`${season}-09-25`)).toBe(String(rules.rows));
    expect(read(`${Number(season) + 1}-09-25`)).toBe('0');   // next season starts its own count
  });

  test('the workflow\'s Refit step keeps the script\'s exit status through the pipe to grep', () => {
    const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/nhl-patterns-refit.yml'), 'utf8');
    const step = yml.slice(yml.indexOf('- name: Refit'), yml.indexOf('- name: Summary'));
    expect(step).toMatch(/patterns-refit\.sh .*\| grep/);
    expect(step).toMatch(/^\s+shell: bash$/m);   // GitHub runs `shell: bash` with -eo pipefail; the default has no pipefail
    const body = step.match(/run: (.*)/)[1].replace('tools/predictors/patterns-refit.sh "$THROUGH"', '{ echo "::error::fewer skater-games"; exit 1; }');
    expect(spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', body], { encoding: 'utf8' }).status).toBe(1);
  });
});

describe('patterns model: a split with every present figure on the left', () => {
  // scikit-learn's threshold for it is inf; the export writes 1e300 (JSON has no Infinity).
  const gb = { baseline: 0, trees: [[[0, 1e300, 0, 1, 2], [-1], [1]]] };
  test('any figure goes left, a missing one right', () => {
    expect(gbChance([1e12], gb)).toBeCloseTo(sig(-1), 10);
    expect(gbChance([-3], gb)).toBeCloseTo(sig(-1), 10);
    expect(gbChance([null], gb)).toBeCloseTo(sig(1), 10);
  });
  test('the export clamps the threshold and refuses a non-finite figure', () => {
    const py = fs.readFileSync(path.join(ROOT, 'tools/predictors/patterns_model.py'), 'utf8');
    expect(py).not.toMatch(/float\(n\['num_threshold'\]\)/);
    expect(py).toMatch(/json\.dump\(model, .*allow_nan=False/);
    const model = fs.readFileSync(path.join(ROOT, 'lib/nhl-data/patterns-model.json'), 'utf8');
    expect(model).not.toMatch(/Infinity|NaN/);
  });
});
