// Logistic fits on 14,130 matched October–November 2026 skater-games.
// The intercepts include standardization. See docs/audits/2026-12-17-nhl-propfinder.md.
import { calibrateP1p } from './points-calibration';

export const POINTS_VERSION = 'pf-2026-11-v1';
export const pointsMode = () => {
  const mode = process.env.NEXT_PUBLIC_NHL_SKATER_POINTS;
  return ['off', 'shadow', 'on'].includes(mode) ? mode : 'on';
};

const ONE = {
  "intercept": -0.6658632785220556,
  "weights": {
    "basePt": 0.09840796641480615,
    "home": 0.05832443027182857,
    "D": -0.5796850212893382,
    "time": 1.3633980136195256,
    "trend": 0.890403307535564,
    "logsog": -0.07644273576663177,
    "logicf": 0.17944412024950587,
    "logiff": 0.03597146595421686,
    "logiscf": 0.15857193194059171,
    "logg": 0.016673755190762904,
    "loga": 0.23051723511796082,
    "recentsog": 0.02544723221334207,
    "recenticf": 0.18744321623879268,
    "recentiff": -0.05939938827167452,
    "recentiscf": 0.10341949839506717,
    "recentg": 0.03998861131070508,
    "recenta": 0.02491800299925628
  }
};
const TWO = {
  "intercept": -2.698522891380863,
  "weights": {
    "basePt": 0.1493087419161629,
    "home": 0.03935594235346816,
    "D": -0.7853413454044142,
    "time": 2.0769174839256808,
    "trend": 1.3457925452705193,
    "logsog": -0.27472862832518063,
    "logicf": 0.407780825619203,
    "logiff": -0.051814751358378576,
    "logiscf": 0.2814839009974917,
    "logg": 0.1345540629969412,
    "loga": 0.20629789941097137,
    "recentsog": 0.3510733220668457,
    "recenticf": 0.09615932091621764,
    "recentiff": 0.07658227883787097,
    "recentiscf": -0.08501755638219853,
    "recentg": -0.018861447846922293,
    "recenta": 0.0773311925418459
  }
};

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round = (x) => +x.toFixed(4);

function predict(fit, features) {
  let z = fit.intercept;
  for (const [key, weight] of Object.entries(fit.weights)) z += weight * features[key];
  return 1 / (1 + Math.exp(-z));
}

// Use the original PropFinder position, not a resolved postgame position.
// Missing workbooks or unplayed skaters retain the existing points path.
export function skaterPoints(s, home, p1, p2, g1, g2, mode = pointsMode()) {
  if (mode === 'off' || !s || !(s.gp > 0 && s.gpL5 > 0) || !['C', 'LW', 'RW', 'D'].includes(s.pos)
      || ![p1, p2, g1, g2].every((x) => Number.isFinite(x) && x >= 0 && x <= 1)
      || !p1 || !(s.toiSeason > 0 && s.toiL5 > 0)) return null;
  const base = round(p1);
  const q = clamp(base, 0.001, 0.999);
  const x = {
    home: Number(home), D: Number(s.pos === 'D'), basePt: Math.log(q / (1 - q)),
    time: Math.log(clamp(s.toiSeason, 5, 30) / 16),
    trend: Math.log(clamp(s.toiL5 / s.toiSeason, 0.6, 1.5)),
  };
  for (const [key, column] of Object.entries({ sog: 'shots', icf: 'icf', iff: 'iff', iscf: 'iscf', g: 'goals', a: 'ast' })) {
    const offset = key === 'g' || key === 'a' ? 0.15 : 0.5;
    const season = s[column + 'Season'];
    const recent = s[column + 'L5'];
    if (![season, recent].every((v) => Number.isFinite(v) && v >= 0)) return null;
    x['log' + key] = Math.log(season + offset);
    x['recent' + key] = Math.log(recent + offset);
  }
  const one = round(Math.max(g1, predict(ONE, x)));
  const two = round(Math.min(one, Math.max(g2, predict(TWO, x))));
  if (![one, two].every(Number.isFinite)) return null;
  return {
    pfPointsVersion: POINTS_VERSION, pfPointsMode: mode, pfPoint1: one, pfPoint2: two,
    ...(mode === 'on' ? { p1pBase: base, p2pBase: round(p2), p1pCal: calibrateP1p(base) } : {}),
  };
}
