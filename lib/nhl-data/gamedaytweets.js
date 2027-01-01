// Beat-writer line combinations from gamedaytweets.com/lines, the collection
// of "@GameDayLines" tweets. NHL.com's projected lineup usually appears only a
// few hours before puck drop; the writers post practice lines and warm-up
// lines much earlier. This reads the per-team page (…/lines?team=NYR), finds
// the newest tweet that reads like a full set of lines, and maps the last
// names onto the team's roster so the rink gets real players.
//
// Tweets are free text ("Bjorkstrand-Miller-Dorofeyev", "A. Protas-I. Protas-
// Kyrou", "Ekman-Larsson - Stecher"), so the parser is roster-aware: a group of
// three names is a forward line, two is a pair, and hyphenated last names are
// re-joined when the roster says so. robots.txt allows this page.
import { normName } from './model-key';
import HAND_LINES from './hand-lines.json';

export const GDT_URL = 'https://www.gamedaytweets.com/lines';
// A plain browser request: the site answers 403 to anything that looks like a bot
// when several pages are asked for at once.
const UA = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FWD = ['LW', 'C', 'RW'];
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
// Lines that are never a five-on-five unit.
const SKIP_LINE = /\b(pp\d?|pk|power ?play|penalty|kill|unit|extras?|scratch\w*|not on the ice|starter|net|injur\w*|ir|lineup|lines|pairs?|practice|skate|warm)\b/i;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…' };
export function decodeEntities(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

/** X status ids are snowflakes: the top bits are milliseconds since 2010-11-04T01:42:54.657Z. */
export function tweetTime(id) {
  if (!/^\d{15,20}$/.test(String(id || ''))) return null;
  const ms = Number(BigInt(id) >> 22n) + 1288834974657;
  return Number.isFinite(ms) && ms > 1.4e12 ? new Date(ms).toISOString() : null;
}

/** "Sep 30, 2026" → "2026-09-30". */
export function parseTweetDate(text) {
  const m = String(text || '').trim().match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (!m || !MONTHS[m[1].toLowerCase()]) return null;
  return `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
}

/** The tweets on one lines page, newest first: { id, url, handle, date, text }. */
export function parseLinesPage(html) {
  const out = [];
  // The page's script adds "twitter-tweet" to the newest blocks once it runs (as it does in
  // a real browser), so the class list may carry more than the two names.
  const re = /<blockquote class="tweet full-sized-tweet[^"]*">([\s\S]*?)<\/blockquote>/g;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const block = m[1];
    const handle = block.match(/class="handle"[^>]*>\s*@?([^<\s]+)\s*</)?.[1] || null;
    const link = block.match(/href="(https?:\/\/(?:x|twitter)\.com\/[^/"]+\/status\/(\d+))"[^>]*>([^<]+)</);
    const p = block.match(/<p\b[^>]*>([\s\S]*?)<\/p>/);
    if (!p) continue;
    const text = decodeEntities(p[1]
      .replace(/<a class="handle"[^>]*>[\s\S]*?<\/a>/, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ''))
      .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
    // The tweet's day is the Eastern one of its own timestamp: the page prints the UTC day, so a tweet from 7 PM ET on
    // read as the next day's and stood as a game-day tweet for the next game (Edmonton's lineup graphic of Nov 14,
    // 7:00 PM ET, read as Nov 15's for the game in Philadelphia, 2026-11-15).
    const at = tweetTime(link?.[2]);
    const date = at ? new Date(at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : link ? parseTweetDate(link[3]) : null;
    out.push({ id: link?.[2] || null, url: link?.[1] || null, handle, date, at, text });
  }
  return out;
}

/** Edits between two words (insert, delete, substitute, or swap two neighbours: "hk" for "kh" is one). */
export function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const cost = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}

// Letters NFD does not take apart, as a writer types them without: "Mølgaard" is the roster's Molgaard (SEA,
// 2026-12-12), "Røndbjerg" Rondbjerg. Only the matcher folds them: normName stays the model's own normalisation.
const FOLD = { ø: 'o', Ø: 'O', æ: 'ae', Æ: 'Ae', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ß: 'ss', œ: 'oe', Œ: 'Oe' };
export const foldName = (n) => String(n || '').replace(/[øØæÆłŁđĐßœŒ]/g, (c) => FOLD[c]);
const nn = (n) => normName(foldName(n));
const split = (n) => { const parts = nn(n).split(' '); return { first: parts[0] || '', last: parts.slice(1).join(' ') }; };

/**
 * Roster-aware last-name matcher for one team. Handles "A. Protas" / "N Foligno"
 * initials, multi-word last names ("Eriksson Ek", "Del Mastro") and picks between
 * same-surname players by the slot's position group (forward line vs pair).
 * `loose` (the box score's dressed skaters, settling a final game: slot-fit.js) also takes a surname one edit off from
 * four letters ("Coter", "Hroenk", "Grieg"), and a full name whose surname is ("Matthew Roberson"): eighteen names of
 * one game leave no room for the wrong one, a team's whole roster before the game does.
 */
export function rosterMatcher(roster, { loose = false } = {}) {
  const byLast = {};
  const byFull = {};
  const byFirst = {};
  for (const p of roster || []) {
    const { first, last } = split(p.name);
    if (!last) continue;
    (byLast[last] = byLast[last] || []).push(p);
    // A hyphenated first name ("Charle-Edouard D'Astous") splits into a first name and a two-word surname; his surname
    // as written is a key too (TBL's warm-up pairs of 2026-12-12 read "D'Astous-Carlson" with D'Astous unmatched).
    const written = nn(String(p.name).trim().split(/\s+/).slice(1).join(' '));
    if (written && written !== last) (byLast[written] = byLast[written] || []).push(p);
    (byFirst[first] = byFirst[first] || []).push(p);
    byFull[nn(p.name)] = p;
  }
  const isF = (p) => ['C', 'LW', 'RW', 'L', 'R', 'F'].includes(p.pos);
  // Every roster player a token could be, before the position group breaks a tie.
  const candidates = (token) => {
    const jersey = String(token || '').trim().match(JERSEY);
    if (jersey) {
      // "EP40": the roster player wearing 40 whose initials are E. P. (the initials alone when the roster has no numbers).
      const initials = jersey[1].toLowerCase();
      const num = Number(jersey[2]);
      const initialsOf = (p) => nn(p.name).split(' ').map((w) => w[0]).join('');
      return (roster || []).filter((p) => p.number != null && Number(p.number) === num && (initialsOf(p) === initials || initialsOf(p).startsWith(initials)));
    }
    const n = nn(token);
    if (!n) return [];
    if (byFull[n]) return [byFull[n]];
    const found = direct(token, n);
    if (found.length) return found;
    const raw = String(token || '').trim();
    // An initial joined to the surname, with a full stop or without ("M.Foligno" as reads stored before cleanToken split
    // it; "AXhekaj", "ELindholm": MTL and BOS, 2026-11): the spaced form.
    const joined = raw.match(/^([A-Za-z])\.\s*([A-Za-zÀ-ž].+)$/) || raw.match(/^([A-Z])([A-Z][a-zà-ž'’].+)$/);
    if (joined) { const c = direct(`${joined[1]}. ${joined[2]}`, nn(`${joined[1]}. ${joined[2]}`)); if (c.length) return c; }
    // A word the writer added after the name ("McLeod hmmm", "Palmieri same"): the name alone.
    const tail = raw.match(/^(\S+)\s+[a-z]+$/);
    if (tail) { const c = direct(tail[1], nn(tail[1])); if (c.length) return c; }
    // A middle name ("Elias Nils Pettersson"): first and last.
    const words = n.split(' ');
    if (words.length >= 3) { const two = `${words[0]} ${words[words.length - 1]}`; if (byFull[two]) return [byFull[two]]; }
    // A first name and the surname's initial ("Brady T-Bennett-Matthew T", FLA's warm-ups of 2026-11-17).
    const fi = n.match(/^([a-z]{3,}) ([a-z])$/);
    if (fi) { const c = (byFirst[fi[1]] || []).filter((p) => split(p.name).last[0] === fi[2]); if (c.length === 1) return c; }
    return [];
  };
  const direct = (token, n) => {
    let initial = null;
    let last = n;
    const im = n.match(/^([a-z]) (.+)$/);
    if (im) { initial = im[1]; last = im[2]; }
    let cands = byLast[last] || [];
    if (!cands.length && !im && /\s/.test(String(token).trim())) {
      // "Jack Hughes" written in full but with a different spelling of the first name. Only a
      // token with a real space: "Bennett-Tkachuk" is two surnames the hyphen split missed, not
      // a first name and a surname.
      const { first, last: l2 } = split(token);
      cands = (byLast[l2] || []).filter((p) => split(p.name).first[0] === first[0]);
    }
    if (initial) cands = cands.filter((p) => split(p.name).first[0] === initial);
    if (cands.length) return cands;
    // A nickname of initials ("RNH" for Ryan Nugent-Hopkins, "JVR"): three or four capitals that are one roster player's
    // initials, the parts of a double-barrelled surname counted (Edmonton's practice lines of 2026-11-13 read
    // "Kapanen-RNH-Hyman" and the centre went unread).
    const raw = String(token || '').trim();
    if (/^[A-Z]{3,4}$/.test(raw)) {
      // "DOC" is Drew O'Connor: an apostrophe starts a part too.
      const initialsOf = (name) => [nn(name).split(' ').map((w) => w[0]).join(''), nn(String(name).replace(/['’‘`]/g, ' ')).split(' ').map((w) => w[0]).join('')];
      const byInitials = (roster || []).filter((p) => initialsOf(p.name).includes(raw.toLowerCase()));
      if (byInitials.length === 1) return byInitials;
    }
    // A surname cut short ("Lekk" for Lekkerimäki): four letters or more that begin exactly one roster surname.
    if (!im && /^[a-z]{4,}$/.test(n)) {
      const starts = Object.keys(byLast).filter((l) => l.length > n.length && l.startsWith(n));
      if (starts.length === 1 && byLast[starts[0]].length === 1) return byLast[starts[0]];
    }
    // A surname misspelt ("Muhkamudillin" for Mukhamadullin): one word of seven letters or more with the same first
    // letter as exactly one roster surname within a quarter of its length in edits, and no other surname as close.
    if (!im && /^[a-z]{7,}$/.test(n)) {
      const near = Object.keys(byLast).filter((l) => l[0] === n[0] && !/\s/.test(l)).map((l) => [l, editDistance(n, l)]).sort((a, b) => a[1] - b[1]);
      const limit = Math.floor(n.length / 4);
      if (near.length && near[0][1] <= limit && (near.length === 1 || near[1][1] >= near[0][1] + 2)) return byLast[near[0][0]];
    }
    if (loose) {
      // Among one game's dressed skaters: a surname (or the surname of a full name) one edit off from four letters,
      // a quarter of its length from eight, with the same first letter and no other surname as close.
      const full = n.match(/^([a-z]+) ([a-z]{4,})$/);
      const word = !im && /^[a-z]{4,}$/.test(n) ? n : full ? full[2] : im && /^[a-z]{4,}$/.test(last) ? last : null;
      const lead = full ? full[1][0] : initial;
      if (word) {
        const limit = Math.max(1, Math.floor(word.length / 4));
        const near = Object.keys(byLast).filter((l) => l[0] === word[0] && !/\s/.test(l)).map((l) => [l, editDistance(word, l)]).sort((a, b) => a[1] - b[1]);
        if (near.length && near[0][1] <= limit && (near.length === 1 || near[1][1] > near[0][1])) {
          const hit = byLast[near[0][0]].filter((p) => !lead || split(p.name).first[0] === lead);
          if (hit.length) return hit;
        }
      }
    }
    return cands;
  };
  const match = (token, group) => {
    let cands = candidates(token);
    if (cands.length > 1 && group) cands = cands.filter((p) => (group === 'F' ? isF(p) : p.pos === 'D'));
    return cands.length === 1 ? cands[0] : null;
  };
  match.candidates = candidates;
  // A first name on its own ("Timo", "Nico"): the one roster player who carries it.
  match.first = (token) => { const c = byFirst[normName(token)] || []; return c.length === 1 ? c[0] : null; };
  return match;
}

// An initial joined to the surname reads as the spaced form: "B.Tkachuk" is "B. Tkachuk" (@darraghfla's FLA morning
// skate, 2026-12-12: the Tkachuks' line matched nobody, so the third and fourth lines moved up a slot).
// A note in brackets beside a name is not part of it ("Holmstrom (300th NHL game)-Horvat-Palmieri", NYI's warm-ups of
// 2026-11-19: the digits made the line read as no names, so the first line went unread).
const cleanToken = (t) => t.replace(/\([^)]*\)/g, ' ').replace(/[()*]/g, '').replace(/\s+/g, ' ').replace(/^[,.\s]+|[,.\s]+$/g, '').replace(/^([A-Za-z])\.(?=[A-Za-zÀ-ž])/, '$1. ').split('/')[0].trim();
// A jersey nickname: initials and his number ("EP40", "EP25": the Canucks' two Elias Petterssons).
const JERSEY = /^([A-Za-z]{1,3}) ?(\d{1,2})$/;
const looksLikeName = (t) => JERSEY.test(t) || (/^[A-Za-zÀ-ž'’.\- ]{2,32}$/.test(t) && t.split(' ').length <= 3 && !/^\d/.test(t));

/**
 * Split one tweet line into name tokens: spaced dashes win, else bare dashes, else full stops
 * ("DeBrusk. EP40. Boeser.", @BatchHockey's warm-up lines for VAN, 2026-10-31: read as nothing, so
 * the Canucks' rink fell back to NHL.com's preview). A full-stop line must end with one, and a lone
 * initial joins the name after it ("J. Hughes. Bratt. Mercer.").
 */
export function splitNames(line) {
  const s = line.replace(/\s*[|]\s*/g, ' | ');
  if (s.includes(' | ')) return null; // "Allen | Daws" — goalies
  const spaced = /\s+[-–—]+\s+/;
  // Beside a spaced dash, one with a space on a single side splits too ("B. Tkachuk- Barkov - Reinhart", FLA 2026-12-26: read as one
  // player, so neither had a read); a bare hyphen stays inside its name ("Ekman-Larsson - Stecher").
  let parts = spaced.test(s) ? s.split(/\s+[-–—]+\s*|\s*[-–—]+\s+/) : s.split(/[-–—]+/);
  if (parts.length < 2 && /\.\s*$/.test(s) && /\.\s+\S/.test(s)) {
    parts = [];
    for (const piece of s.split(/\.(?:\s+|$)/)) {
      if (parts.length && /^[A-Za-z]$/.test(parts[parts.length - 1])) parts[parts.length - 1] += `. ${piece}`;
      else parts.push(piece);
    }
  }
  const tokens = parts.map(cleanToken).filter(Boolean);
  return tokens.length >= 2 && tokens.every(looksLikeName) ? tokens : null;
}

/**
 * Re-join tokens that a bare-hyphen split broke apart ("Ekman", "Larsson",
 * "Stecher" → "Ekman-Larsson", "Stecher") by trying every segmentation into
 * groups of one or two adjacent tokens and keeping the one the roster likes best.
 */
function segment(tokens, match, group) {
  let best = null;
  const walk = (i, acc) => {
    if (i === tokens.length) {
      if (acc.length < 2 || acc.length > 3) return;
      const hits = acc.filter((t) => match(t, group)).length;
      const score = hits * 10 - acc.length; // prefer more matches, then fewer names
      if (!best || score > best.score) best = { names: acc, hits, score };
      return;
    }
    walk(i + 1, [...acc, tokens[i]]);
    if (i + 1 < tokens.length) walk(i + 2, [...acc, `${tokens[i]}-${tokens[i + 1]}`]);
  };
  walk(0, []);
  return best;
}

/**
 * One tweet → { forwards: [[{name,id,pos}×3]…], defense: [[…×2]…] }, or null when
 * it does not read like a set of lines. `roster` is the team's players, and it decides
 * the group a row belongs to: a pair holds a defenseman; two forwards side by side are
 * a short forward line (an 11-forward, 7-defenseman night), never a pair; three names
 * are always a forward line. At most four lines and three pairs. A surname two roster
 * players share ("Tkachuk" with Brady and Matthew both dressed) is the one the tweet
 * did not place elsewhere ("B. Tkachuk - Eller - Reinhart" on another line).
 */
export function parseLineTweet(text, roster) {
  const match = rosterMatcher(roster);
  const forwards = [];
  const defense = [];
  const isD = (p) => p.pos === 'D';
  const row = (names, group) => names.map((n) => { const p = match(n, group); return p ? { name: p.name, id: p.id } : { name: n, id: null, token: n }; });
  for (const raw of String(text || '').split('\n')) {
    // A team code before the first line ("VGK: Barbashev-Eichel-Stone", "WSH: Protas-Dubois-Tuch"; VGK, 2026-10-08: the
    // colon skipped the line, so the first line went unread and the three below it each sat a line high): the line after it.
    // The tweet's own link after its last line ("Fowler - Carlo https://t.co/…", STL, 2026-10-03: the link skipped the line,
    // so the third pair went unread): the line before it.
    const line = raw.trim().replace(/^[A-Z]{2,3}:\s+(?=[A-ZÀ-Ž])/, '').replace(/\s*https?:\/\/\S+\s*$/i, '');
    if (!line || /https?:\/\//i.test(line) || /[#@:]/.test(line) || SKIP_LINE.test(line)) continue;
    const tokens = splitNames(line);
    if (!tokens || tokens.length > 6) continue;
    // Try the tokens as a forward line, then as a pair; the roster decides.
    const asF = tokens.length >= 3 ? segment(tokens, match, 'F') : null;
    const asD = segment(tokens, match, 'D');
    const pick = [asF, asD].filter(Boolean).sort((a, b) => b.score - a.score)[0];
    if (!pick) continue;
    if (pick.names.length === 3 && forwards.length < 4 && pick.hits >= 2) {
      forwards.push(row(pick.names, 'F'));
    } else if (pick.names.length === 2 && pick.hits >= 1) {
      const placed = pick.names.map((n) => match(n, 'D') || match(n, 'F')).filter(Boolean);
      if (placed.some(isD)) { if (defense.length < 3) defense.push(row(pick.names, 'D')); }
      // Not the goalies' row ("Vasilevskiy-Johansson" after three lines), nor one name the roster knows beside two
      // it does not, read as a single hyphenated skater ("Girgensons-Duke-Finley").
      else if (forwards.length < 4 && !placed.some((p) => p.pos === 'G')
        && !(tokens.length === 3 && pick.names.some((n) => !tokens.includes(n) && !match(n, 'F')))) forwards.push(row(pick.names, 'F'));
    }
  }
  if (forwards.length < 3) return null;
  // A shared surname the tweet left unresolved: the roster player not placed elsewhere in it.
  const taken = new Set([...forwards.flat(), ...defense.flat()].map((p) => p.id).filter((id) => id != null));
  for (const p of [...forwards.flat(), ...defense.flat()]) {
    if (p.id != null || !p.token) continue;
    const free = match.candidates(p.token).filter((c) => !taken.has(c.id));
    if (free.length === 1) { p.name = free[0].name; p.id = free[0].id; taken.add(free[0].id); }
  }
  for (const p of [...forwards.flat(), ...defense.flat()]) delete p.token;
  return { forwards, defense };
}

/** Parsed lines → the { normName → { name, id, pos, line } } shape the position snapshot stores. */
export function linesToPlayers(lines) {
  const players = {};
  lines.forwards.forEach((row, i) => row.forEach((p, k) => { if (p) players[normName(p.name)] = { name: p.name, id: p.id, pos: FWD[k], line: i + 1 }; }));
  lines.defense.forEach((row, i) => row.forEach((p) => { if (p) players[normName(p.name)] = { name: p.name, id: p.id, pos: 'D', line: i + 1 }; }));
  return players;
}

// A tweet that confirms the previous lines without repeating them ("Sturm: Same lineup,
// Swayman in net.", "No changes to the lines", "Lines unchanged from Tuesday", "The #Oilers will continue with the
// same winning lineup").
const SAME_LINES = /\b(same (winning |starting |exact )?(lineup|line-?up|lines|forward lines|group|combos?|d-?pairs?|pairs|pairings|look)|(lineup|lines|pairs|combos?) (is |are |remains? |stays? )?(the )?same|unchanged|no (lineup |line |line-?up )?changes?|no changes? to (the )?(lineup|lines)|running it back)\b/i;
export const confirmsSameLines = (text) => SAME_LINES.test(String(text || '').replace(/https?:\/\/\S+/g, ''));

// A tweet that changes some lines without reposting them all ("#NJDevils line changes:
// Arseny Gritsyuk is headed up to the Jack Hughes line with Jesper Bratt tonight. Mercer up
// with Timo and Nico. Mantha with Rodrigues and Noesen."). It needs a change cue and at least
// one sentence naming two or three roster players. A sentence says the players skate together,
// unless it names a replacement ("Jones in for Janmark": the first takes the second's slot) or a
// swap ("Kapanen and Janmark swap spots"): read as linemates, those kept the player coming out
// and pushed a linemate off the line.
const CHANGE_CUE = /\b(line ?changes?|changes? (to|on|up front|at forward|on d)|headed (up|down)|mov(es?|ing|ed) (up|down|to|onto)|(up|down) (with|alongside|beside|next to)|(back )?(with|alongside) [A-Z]|swap\w*|flip\w*|switch\w* (places|spots|lines|sides)|trad(e|es|ed|ing) (places|spots)|in for|replac\w*|slots? in|drops? (to|down)|bump\w*|promot\w*|shuffl\w*|new look|reunit\w*|rejoin\w*|joins?|skating with|slides? (up|down|to|in))\b/i;
const REPLACE = /\b(in for|in with \S+( \S+)? out|replac\w*|takes? (over )?(the )?(place|spot) of|takes? \S+['’]s (place|spot))\b/i;
const SWAP = /\b(swap\w*|flip\w*|switch\w*|trad(e|es|ed|ing) (places|spots))\b/i;
// "X flips up to the top line with Y" / "switches to the wing with Y" join Y: a flip or a switch is an exchange only
// when the sentence pairs the two ("X and Y flip", "switch spots") without putting one with the other.
// The word must lead to a name: "Sturm flipped Geekie and Peterka late in the first, and is sticking with it in the second"
// (BOS, 2026-12-30) read as linemates, put Peterka on Pastrnak's side of line 1 and Pastrnak at LW2.
const MATES = /\b([Ww]ith|[Aa]longside|[Bb]eside|[Nn]ext to)\s+(?:[a-z][\w'’-]*\s+){0,2}[A-ZÀ-Ž]/;
// A scratch list's label leads the sentence ("Scratches:", "Healthy scratches:", "Out tonight:"); "Line changes coming out
// of the timeout:" is no such label.
const OUT_LABEL = /^\s*(healthy\s+)?(scratch\w*|extras?|injur\w*|out|ir|ltir)\b[^:]{0,20}:/i;
const NAME_WORD = /^[A-ZÀ-Ž][A-Za-zÀ-ž'’.\-]*$/;
const FIRST_NAME_STOP = new Set(['will', 'max', 'mark', 'chase', 'jack', 'nick', 'drew', 'reid', 'cole', 'chance', 'rush']);

/** The roster players a prose sentence names, in order: full names, surnames, then lone first names. */
function sentencePlayers(sentence, match) {
  const words = sentence.replace(/[,;:()"“”]/g, ' ').split(/\s+/).filter(Boolean);
  const out = [];
  const seen = new Set();
  const take = (p) => { if (p && !seen.has(p.id)) { seen.add(p.id); out.push(p); } };
  for (let i = 0; i < words.length;) {
    let used = 0;
    for (const len of [3, 2]) {
      const run = words.slice(i, i + len);
      if (run.length === len && run.every((w) => NAME_WORD.test(w))) {
        const c = match.candidates(run.join(' '));
        if (c.length === 1) { take(c[0]); used = len; break; }
      }
    }
    if (!used && NAME_WORD.test(words[i])) {
      const c = match.candidates(words[i]);
      if (c.length === 1) take(c[0]);
      else if (!c.length && i > 0 && (!FIRST_NAME_STOP.has(normName(words[i])) || /^(with|alongside|beside)$/i.test(words[i - 1]))) take(match.first(words[i])); // "reunited with Jack"
      used = 1;
    }
    i += used || 1;
  }
  return out;
}

/**
 * One prose change tweet → [{ players: [{name,id,pos}×2-3], kind? }…] (each sentence's named
 * group), or null when the tweet carries no change cue or no group. A sentence about the
 * power play, the penalty kill, the net or the scratches never forms a group. `kind` is
 * 'replace' (players[0] comes in for players[1]) or 'swap'; either names exactly two players.
 */
export function parseLineChanges(text, roster) {
  const clean = String(text || '').replace(/https?:\/\/\S+/g, ' ').replace(/[#@]\w+/g, ' ');
  if (!CHANGE_CUE.test(clean) || confirmsSameLines(clean)) return null;
  const match = rosterMatcher(roster);
  const groups = [];
  for (const sentence of clean.split(/(?<=[.!?])\s+|\n+/)) {
    // The label says who sits ("Scratches: A, B") where the body is only names; SKIP_LINE stays off it ("Lineup change:").
    if (OUT_LABEL.test(sentence)) continue;
    const body = sentence.replace(/^[^:]{0,40}:\s*/, '');
    if (!body.trim() || SKIP_LINE.test(body) || /\b(pp|pk|power|penalty|net|goalie|starts?|starting)\b/i.test(body)) continue;
    const players = sentencePlayers(body, match);
    if (players.length < 2 || players.length > 3) continue;
    const kind = REPLACE.test(body) ? 'replace' : SWAP.test(body) && (/\bswap\w*|\btrad/i.test(body) || !MATES.test(body)) ? 'swap' : null;
    if (kind && players.length !== 2) continue;
    if (kind === 'replace' && /\breplaced by\b/i.test(body)) players.reverse();
    const dCount = players.filter((p) => p.pos === 'D').length;
    if (dCount && (dCount !== players.length || players.length !== 2)) continue; // a pair is two defensemen; a line holds no defenseman
    groups.push({ players: players.map((p) => ({ name: p.name, id: p.id, pos: p.pos })), ...(kind ? { kind } : {}) });
  }
  return groups.length ? groups : null;
}

/**
 * Apply change groups to a full set of lines. Each group lands on the row it shares the most
 * players with: the players who stay keep their slots, the newcomers take the vacated slots
 * in the order named, and a player a newcomer left behind moves into the newcomer's old slot
 * when nothing else claims it (a swap). Rows the groups never touch stay as they were.
 * A 'replace' group puts its first player in the second's slot (the second takes the first's
 * old slot, or leaves the lines when the first was not dressed); a 'swap' exchanges two slots.
 */
export function applyLineChanges(lines, groups) {
  const forwards = lines.forwards.map((row) => row.map((p) => p && { ...p }));
  const defense = lines.defense.map((row) => row.map((p) => p && { ...p }));
  const idOf = (p) => p?.id ?? `name:${normName(p?.name || '')}`;
  const find = (rows, id) => { for (let r = 0; r < rows.length; r++) { const k = rows[r].findIndex((p) => p && idOf(p) === id); if (k >= 0) return { r, k }; } return null; };
  const findAny = (id) => { for (const rows of [forwards, defense]) { const at = find(rows, id); if (at) return { rows, ...at }; } return null; };
  const displaced = [];
  for (const g of groups || []) {
    if (g.kind) {
      const [a, b] = g.players.map((p) => findAny(idOf(p)));
      if (!b || (g.kind === 'swap' && !a)) continue;
      const out = b.rows[b.r][b.k];
      b.rows[b.r][b.k] = a ? a.rows[a.r][a.k] : { name: g.players[0].name, id: g.players[0].id };
      if (a) a.rows[a.r][a.k] = out;
      continue;
    }
    const isPair = g.players.every((p) => p.pos === 'D');
    const rows = isPair ? defense : forwards;
    if (!rows.length) continue;
    const ids = g.players.map(idOf);
    let best = null;
    rows.forEach((row, r) => { const shared = row.filter((p) => p && ids.includes(idOf(p))).length; if (shared && (!best || shared > best.shared)) best = { r, shared }; });
    if (!best) continue;
    const row = rows[best.r];
    const stay = new Set(row.filter((p) => p && ids.includes(idOf(p))).map(idOf));
    const incoming = g.players.filter((p) => !stay.has(idOf(p)));
    const holed = row.includes(null); // a slot an earlier sentence emptied is open too ("Bratt with Jack. Brown with Boqvist and Rodrigues.")
    const vacated = row.map((p, k) => (!p || !stay.has(idOf(p)) ? k : -1)).filter((k) => k >= 0);
    // Fewer newcomers than open slots ("Bratt is reunited with Jack"), or a hole: each takes the side he plays, the rest
    // what is left; two who play the same side go in the order named, as does a full set of newcomers.
    const sides = incoming.map((p) => FWD.indexOf(p.pos));
    const bySide = (holed || incoming.length < vacated.length) && new Set(sides).size === sides.length;
    const kept = bySide ? sides.map((k) => (vacated.includes(k) ? k : null)) : [];
    const left = vacated.filter((k) => !kept.includes(k));
    const slots = bySide ? kept.map((k) => k ?? left.shift()) : vacated;
    incoming.forEach((p, i) => {
      const slot = slots[i];
      if (slot == null) return;
      const leaving = row[slot];
      const from = find(rows, idOf(p));
      row[slot] = { name: p.name, id: p.id };
      if (from && !(from.r === best.r && from.k === slot)) rows[from.r][from.k] = null;
      if (leaving) displaced.push({ p: leaving, rows, to: from });
    });
  }
  // Swaps: a player pushed off a row takes an empty slot, the one his replacement left first.
  for (const { p, rows, to } of displaced) {
    if (find(rows, idOf(p))) continue;
    const hole = to && rows[to.r][to.k] === null ? to : (() => { for (let r = 0; r < rows.length; r++) { const k = rows[r].indexOf(null); if (k >= 0) return { r, k }; } return null; })();
    if (hole) rows[hole.r][hole.k] = { name: p.name, id: p.id };
  }
  // A picture's unread names are holes in their own slots (lineup-image.js): every name keeps the slot it was read in.
  if ([...lines.forwards, ...lines.defense].some((row) => row.includes(null))) return { forwards, defense };
  const drop = (rows) => rows.map((row) => row.filter(Boolean)).filter((row) => row.length >= 2);
  return { forwards: drop(forwards), defense: drop(defense) };
}

/**
 * Newest usable lines tweet for a team from an already-fetched page, dated `since` or later
 * and, with `until` (an ISO instant: the game's start plus a few hours), posted no later
 * than that: a page read after the game still answers with the lines for that game, not
 * the next day's practice. A tweet with no posting time is judged by its date. A newer
 * tweet that only confirms the lines ("same lineup") stands for the lines tweet before it:
 * the lines are that older tweet's, the time and link are the confirmation's, so the read
 * counts as game-day and the chain knows the lineup is in. `images` ({ [tweetId]: { lines, image } },
 * from lineupImageLines in lineup-image.js) holds the lines read from a tweet's picture: a tweet
 * whose text reads as no lines stands on its lineup graphic when it has one.
 */
export function latestTeamLines(html, roster, { since = null, until = null, images = null } = {}) {
  const untilDate = until ? String(until).slice(0, 10) : null;
  let confirm = null;
  const changes = []; // newest first; each applied, oldest first, to the full lines tweet before them
  for (const tw of parseLinesPage(html)) {
    if (!confirm && !changes.length && since && tw.date && tw.date < since) break; // newest first; a confirmation or a change may reach back past the floor
    if (until && (tw.at ? tw.at > until : tw.date && tw.date > untilDate)) continue; // posted after the game
    // A photo typed in by hand (hand-lines.json) is the tweet's lineup in full, ahead of its prose.
    let lines = (tw.id && HAND_LINES[tw.id] && parseLineTweet(HAND_LINES[tw.id].lines.join('\n'), roster)) || parseLineTweet(tw.text, roster);
    const pictured = !lines && tw.id && images?.[tw.id]?.lines ? images[tw.id] : null;
    if (pictured) lines = { forwards: pictured.lines.forwards.map((r) => r.map((p) => p && { ...p })), defense: pictured.lines.defense.map((r) => r.map((p) => p && { ...p })) };
    if (!lines) {
      if (!confirm && !changes.length && confirmsSameLines(tw.text)) { confirm = tw; continue; }
      const groups = parseLineChanges(tw.text, roster);
      if (groups) changes.push({ tw, groups });
      continue;
    }
    const by = confirm || changes[0]?.tw || tw;
    if (changes.length) for (const c of [...changes].reverse()) lines = applyLineChanges(lines, c.groups);
    const from = { handle: tw.handle, date: tw.date, at: tw.at, url: tw.url, text: tw.text, ...(pictured ? { image: pictured.image } : {}) };
    return {
      players: linesToPlayers(lines),
      forwards: lines.forwards.length, pairs: lines.defense.length,
      matched: [...lines.forwards.flat(), ...lines.defense.flat()].filter((p) => p?.id).length,
      meta: {
        source: 'gamedaytweets', handle: by.handle, date: by.date, at: by.at, url: by.url, text: by.text,
        ...(pictured ? { image: pictured.image } : {}),
        ...(confirm ? { confirmed: true } : {}),
        ...(changes.length ? { changed: changes.length } : {}),
        ...(confirm || changes.length ? { linesFrom: from } : {}),
      },
    };
  }
  return null;
}

/** Fetch one team's lines page and return its newest usable lines, or null. */
const pageCache = new Map(); // abbr → { at, html }: a page is asked for at most once per PAGE_TTL_MS
const PAGE_TTL_MS = 10 * 60 * 1000;

export async function fetchTeamLines(abbr, roster, { since = null, until = null, timeoutMs = 10000, retryMs = 3000 } = {}) {
  const hit = pageCache.get(abbr);
  if (hit && Date.now() - hit.at < PAGE_TTL_MS) return latestTeamLines(hit.html, roster, { since, until });
  const get = () => fetch(`${GDT_URL}?team=${encodeURIComponent(abbr)}`, { headers: UA, cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
  let res = await get();
  if (res.status === 403 || res.status === 429) {
    // Refused as too many requests: one more try after a pause.
    await sleep(retryMs);
    res = await get();
  }
  if (!res.ok) {
    // Say who refused: Cloudflare's filter (cf-mitigated) or the site itself.
    const via = res.headers.get('cf-mitigated') ? `cloudflare ${res.headers.get('cf-mitigated')}` : res.headers.get('server') || 'site';
    const body = (await res.text().catch(() => '')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    throw new Error(`gamedaytweets answered ${res.status} for ${abbr} (${via}${body ? `: ${body}` : ''})`);
  }
  const html = await res.text();
  pageCache.set(abbr, { at: Date.now(), html });
  return latestTeamLines(html, roster, { since, until });
}
