// The port tool's command line (tools/port-model-core.mjs), run on scratch copies of the model: a backup per
// writing run, unknown options refused, --check's exit status, and what a partly ported group reports.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TOOL = path.join(__dirname, '..', 'tools', 'port-model-core.mjs');
const run = (args, opts = {}) => spawnSync('node', [TOOL, ...args], { encoding: 'utf8', ...opts });
// The site's model with a group taken back out (new -> old), as the other port tests build "before".
const prep = (body) => JSON.parse(execFileSync('node', ['--input-type=module', '-e', `
  import fs from 'node:fs';
  const { GROUPS, applyGroup } = await import('./tools/port-model-core.mjs');
  const now = fs.readFileSync('components/nhl/model-core.js', 'utf8');
  const group = (k) => GROUPS.find((g) => g.key === k);
  const undo = (text, k) => group(k).edits.reduce((x, e) => x.replace(e.new, e.old), text);
  ${body}`], { encoding: 'utf8', cwd: path.join(__dirname, '..'), maxBuffer: 64 * 1024 * 1024 }).trim());

describe('port-model-core.mjs, the command line', () => {
  let dir; let before; let twoState;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'port-tool-'));
    ({ before, twoState } = prep(`
      const before = undo(now, 'pointsEnv20261127');
      // pointsEnv would apply; defCut is out and its first anchor differs, so it is MISSING.
      const e = group('defCut20261127').edits[0];
      const twoState = undo(before, 'defCut20261127').replace(e.old, e.old.replace(/\\S/, (c) => c + ' /* local */ '));
      console.log(JSON.stringify({ before, twoState }));`));
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fresh = (name, text) => { const d = path.join(dir, name); fs.mkdirSync(d); const f = path.join(d, 'App.jsx'); fs.writeFileSync(f, text); return f; };
  const baks = (f) => fs.readdirSync(path.dirname(f)).filter((n) => n.includes('.bak-')).sort();

  test('each writing run keeps its own backup: a second run the same day leaves the first one alone', () => {
    const f = fresh('bak', before);
    expect(run([f]).status).toBe(0);
    const ported = fs.readFileSync(f, 'utf8');
    expect(ported).not.toBe(before);
    fs.writeFileSync(f, before.replace('\n', '\n// a local edit between the runs\n'));
    expect(run([f]).status).toBe(0);
    const names = baks(f);
    expect(names).toHaveLength(2);
    expect(fs.readFileSync(path.join(path.dirname(f), names[0]), 'utf8')).toBe(before);
    expect(fs.readFileSync(path.join(path.dirname(f), names[1]), 'utf8')).toContain('// a local edit between the runs');
  });

  test('an unknown option stops with the usage and writes nothing', () => {
    const f = fresh('flags', before);
    for (const flag of ['--dry-run', '--chek', '--check=true']) {
      const r = run([f, flag]);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain(`Unknown option ${flag}`);
      expect(r.stderr).toContain('Usage: node tools/port-model-core.mjs');
    }
    expect(fs.readFileSync(f, 'utf8')).toBe(before);
    expect(baks(f)).toHaveLength(0);
  });

  test('--help and -h print the usage and never touch the default file', () => {
    const home = path.join(dir, 'home'); const src = path.join(home, 'Desktop/NHL/nhl-project/nhl-predictor/src');
    fs.mkdirSync(src, { recursive: true });
    const f = path.join(src, 'App.jsx'); fs.writeFileSync(f, before);
    for (const flag of ['--help', '-h']) {
      const r = run([flag], { env: { ...process.env, HOME: home, USERPROFILE: home } });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('Usage: node tools/port-model-core.mjs');
    }
    expect(fs.readFileSync(f, 'utf8')).toBe(before);
    expect(baks(f)).toHaveLength(0);
  });

  test('--check exits 1 when a group is missing an anchor, as the real run does, and writes nothing', () => {
    const f = fresh('check', twoState);
    const r = run([f, '--check']);
    expect(r.stdout).toMatch(/would apply\s+points environment/);
    expect(r.stdout).toMatch(/MISSING\s+a tough opponent/);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('--check: nothing written.');
    expect(r.stdout).toContain('A group is missing an anchor (above)');
    expect(fs.readFileSync(f, 'utf8')).toBe(twoState);
    expect(baks(f)).toHaveLength(0);
    // The file with nothing missing still checks clean.
    const g = fresh('check-ok', before);
    expect(run([g, '--check']).status).toBe(0);
    expect(fs.readFileSync(g, 'utf8')).toBe(before);
  });
});

describe('applyGroup on a group that is partly there', () => {
  test('names the edits that are not in and leaves the ported ones out of the anchor report', () => {
    const { status, missing, same, weights } = prep(`
      const g = group('lineMove20261113');
      const src = now.replace('const TOI_MOVE_EXP = 0.8;', 'const TOI_MOVE_EXP = 0.7;');
      const r = applyGroup(src, g);
      // Group 3 with every edit in and only the constants gone: the list of what is not there is not empty.
      const w = applyGroup(now.replace('const VENUE_SPLIT_WEIGHT = ', 'const VENUE_SPLIT_WEIGHT_LOCAL = '), group('weights20261027'));
      console.log(JSON.stringify({ status: r.status, missing: r.missing, same: r.text === src, weights: { status: w.status, missing: w.missing } }));`);
    expect(status).toBe('missing');
    expect(same).toBe(true);
    const text = missing.join('\n');
    expect(text).toMatch(/not there: the line-move multiplier/);
    expect(text).not.toContain('the posted line kept on the prepared skater: the anchor was found 0 times');
    expect(text).not.toContain('the line boost (the minutes multiplier in place of the up-only step): the anchor was found 0 times');
    expect(weights.status).toBe('missing');
    expect(weights.missing.join('\n')).toMatch(/not there: the weights and venueMix constants/);
  });
});
