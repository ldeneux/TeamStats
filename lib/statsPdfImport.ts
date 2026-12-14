// RECHARGEMENT DES STATISTIQUES D'UN MATCH DEPUIS LE PDF « Statistiques des joueuses » (vue « Match complet »).
// Réservé au superadmin. Le PDF ne contient que des TOTAUX (par joueuse, par période) : l'historique action par action
// n'existe plus. On en reconstruit donc un historique « de remplacement » qui redonne exactement les mêmes totaux
// (ex. 5 tirs à 2 points réussis = 5 événements), sans horaire (chrono « 00:00 », origine « PDF »).
// Ce fichier est « pur » (aucune dépendance au navigateur) : il est testé avec le vrai PDF (tests/statsPdfImport.test.ts).

export interface PdfItem { str: string; x: number; y: number }

/** Une ligne de joueuse du PDF (totaux du match ou d'une période). */
export interface PdfPlayerLine {
  number: number; name: string;
  pts: number; p2m: number; p2a: number; p3m: number; p3a: number; ftm: number; fta: number;
  rebO: number; rebD: number; ast: number; stl: number; tov: number; blk: number; blkAg: number;
  fouls: number; foulsDrawn: number; evalPdf: number; secs: number;
}
export interface PdfTeamScores { name: string; byPeriod: Array<number | null>; total: number }
export interface PdfPeriod { label: string; period: number; rows: PdfPlayerLine[] }
export interface ParsedStatsPdf {
  dateIso: string | null;
  kind: 'OFFICIEL' | 'AMICAL' | null;
  leftName: string; rightName: string; leftScore: number; rightScore: number;   // en-tête : à gauche = équipe qui reçoit
  periodLabels: string[];                                                       // « Q1 », « Q2 »… (prolongations « OT1 »)
  teams: PdfTeamScores[];                                                       // tableau des scores par période : 1re ligne = NOTRE équipe
  totals: PdfPlayerLine[];
  periods: PdfPeriod[];
  warnings: string[];
}

const MONTHS: Record<string, number> = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12 };
export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const num = (s: string) => parseInt(s, 10);
const isInt = (s: string) => /^-?\d+$/.test(s);
const frac = (s: string): [number, number] | null => { const m = /^(\d+)\/(\d+)$/.exec(s); return m ? [num(m[1]), num(m[2])] : null; };
const mmss = (s: string): number | null => { const m = /^(\d+):(\d{2})$/.exec(s); return m ? num(m[1]) * 60 + num(m[2]) : null; };

interface Row { y: number; items: PdfItem[] }
/** Regroupe les textes d'une page en lignes (même hauteur), de haut en bas ; chaque ligne est triée de gauche à droite. */
function rowsOf(items: PdfItem[], tol = 2.2): Row[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Row[] = [];
  for (const it of sorted) {
    const r = rows.find((q) => Math.abs(q.y - it.y) <= tol);
    if (r) r.items.push(it); else rows.push({ y: it.y, items: [it] });
  }
  rows.forEach((r) => r.items.sort((a, b) => a.x - b.x));
  return rows;
}

/** Lit une ligne de joueuse : « #9 », prénom, puis 17 cellules (PTS … Temps). null si la ligne n'en est pas une. */
function readPlayerRow(r: Row): PdfPlayerLine | { error: string } | null {
  const it = r.items.map((i) => i.str);
  const m = /^#(\d+)$/.exec(it[0] || '');
  if (!m) return null;
  let k = 1; const name: string[] = [];
  while (k < it.length && !isInt(it[k])) name.push(it[k++]);
  const v = it.slice(k);
  const label = `#${m[1]} ${name.join(' ')}`;
  if (v.length !== 17) return { error: `Ligne illisible (${v.length} colonnes au lieu de 17) : ${label}` };
  const two = frac(v[1]), three = frac(v[2]), ft = frac(v[3]), secs = mmss(v[16]);
  const intCols = [0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  if (!two || !three || !ft || secs === null || !intCols.every((i) => isInt(v[i]))) return { error: `Ligne illisible : ${label}` };
  return {
    number: num(m[1]), name: name.join(' ').trim(),
    pts: num(v[0]), p2m: two[0], p2a: two[1], p3m: three[0], p3a: three[1], ftm: ft[0], fta: ft[1],
    rebO: num(v[5]), rebD: num(v[6]), ast: num(v[8]), stl: num(v[9]), tov: num(v[10]), blk: num(v[11]), blkAg: num(v[12]),
    fouls: num(v[13]), foulsDrawn: num(v[14]), evalPdf: num(v[15]), secs
  };
}

function readPlayerRows(rows: Row[], warnings: string[], where: string): PdfPlayerLine[] {
  const out: PdfPlayerLine[] = [];
  for (const r of rows) {
    const p = readPlayerRow(r);
    if (!p) continue;
    if ('error' in p) warnings.push(`${where} : ${p.error}`); else out.push(p);
  }
  return out;
}

/** Numéro de période : Q1…Qn = 1…n, OT1 = n + 1… */
export function periodNumber(label: string, periodCount: number): number {
  const q = /^Q(\d+)$/i.exec(label); if (q) return num(q[1]);
  const o = /^OT(\d*)$/i.exec(label); if (o) return periodCount + (o[1] ? num(o[1]) : 1);
  return 0;
}

export function parseStatsPdf(pages: PdfItem[][]): ParsedStatsPdf {
  const warnings: string[] = [];
  const first = pages[0] || [];
  if (!first.some((i) => i.str === 'Statistiques des joueuses')) throw new Error("Ce PDF n'est pas un rapport « Statistiques des joueuses » de TeamStats.");
  const rows1 = rowsOf(first);

  // ── En-tête : date, type de match, vue
  const head = rows1.find((r) => r.items.some((i) => /^Vue\s*:/.test(i.str)));
  const headText = head ? head.items.map((i) => i.str).join(' ') : '';
  if (!/Vue\s*:\s*Match complet/i.test(headText)) throw new Error("Ce PDF n'est pas la vue « Match complet ». Générez le PDF des statistiques avec la vue « Match complet » (c'est elle qui contient le détail par période).");
  const dm = /(\d{1,2})\s+([A-Za-zéèêàûôîç]+)\s+(\d{4})/.exec(headText);
  const mon = dm ? MONTHS[plain(dm[2])] : 0;
  const dateIso = dm && mon ? `${dm[3]}-${String(mon).padStart(2, '0')}-${String(num(dm[1])).padStart(2, '0')}` : null;
  if (!dateIso) warnings.push('Date du match non lue dans le PDF.');
  const km = /Match\s+(officiel|amical)/i.exec(headText);
  const kind = km ? (km[1].toLowerCase() === 'officiel' ? 'OFFICIEL' : 'AMICAL') : null;

  // ── Score et noms des deux équipes (à gauche : équipe qui reçoit)
  const scoreIt = first.find((i) => /^\d+\s*-\s*\d+$/.test(i.str) && i.x > 250 && i.x < 600);
  if (!scoreIt) throw new Error('Score du match introuvable dans le PDF.');
  const sm = /^(\d+)\s*-\s*(\d+)$/.exec(scoreIt.str) as RegExpExecArray;
  const nameIts = first.filter((i) => Math.abs(i.y - scoreIt.y) <= 14 && i !== scoreIt && !/^[\d\s\-:/]+$/.test(i.str));
  const side = (left: boolean) => nameIts.filter((i) => (left ? i.x < scoreIt.x : i.x > scoreIt.x)).sort((a, b) => b.y - a.y || a.x - b.x).map((i) => i.str).join(' ').trim();
  const leftName = side(true), rightName = side(false);

  // ── Tableau des scores par période (zone gauche de la page, x < 480)
  const headTot = first.find((i) => i.str === 'Total' && i.x < 480);
  const periodLabels: string[] = [];
  const teams: PdfTeamScores[] = [];
  if (headTot) {
    const hrow = rows1.find((r) => Math.abs(r.y - headTot.y) <= 2.2) as Row;
    hrow.items.filter((i) => /^(Q\d+|OT\d*)$/i.test(i.str)).forEach((i) => periodLabels.push(i.str.toUpperCase()));
    for (const r of rows1) {
      if (r.y >= headTot.y - 1 || r.y < headTot.y - 70) continue;
      const left = r.items.filter((i) => i.x < 480);
      if (left.length < 2 || isInt(left[0].str) || left[0].str === '-') continue;
      const nums = left.slice(1);
      if (nums.length !== periodLabels.length + 1) continue;
      const vals = nums.map((i) => (i.str === '-' ? null : isInt(i.str) ? num(i.str) : NaN));
      if (vals.some((v) => Number.isNaN(v))) continue;
      teams.push({ name: left[0].str, byPeriod: vals.slice(0, -1) as Array<number | null>, total: (vals[vals.length - 1] as number) });
    }
  }
  if (teams.length < 2) warnings.push('Tableau des scores par période non lu : le score par période ne sera pas rechargé.');
  if (periodLabels.length === 0) throw new Error('Périodes (Q1, Q2…) introuvables dans le PDF.');

  // ── Totaux du match par joueuse
  const totals = readPlayerRows(rows1, warnings, 'Total du match');
  if (totals.length === 0) throw new Error('Aucune joueuse lue dans le tableau du PDF.');

  // ── Détail période par période (pages 2 et suivantes)
  const periodCount = Math.max(0, ...periodLabels.map((l) => (/^Q(\d+)$/i.test(l) ? num(l.slice(1)) : 0))) || periodLabels.length;
  const periods: PdfPeriod[] = [];
  for (const items of pages.slice(1)) {
    const t = items.find((i) => /^Détail\s*-\s*\S+/.test(i.str));
    if (!t) continue;
    const label = (/^Détail\s*-\s*(\S+)/.exec(t.str) as RegExpExecArray)[1].toUpperCase();
    const rows = readPlayerRows(rowsOf(items), warnings, `Détail ${label}`);
    periods.push({ label, period: periodNumber(label, periodCount), rows });
  }
  if (periods.length === 0 && periodLabels.length > 1) warnings.push('Pages « Détail » par période absentes : seuls les totaux du match sont rechargés.');

  const parsed: ParsedStatsPdf = { dateIso, kind, leftName, rightName, leftScore: num(sm[1]), rightScore: num(sm[2]), periodLabels, teams, totals, periods, warnings };
  checkConsistency(parsed);
  return parsed;
}

const keyOf = (p: { number: number; name: string }) => `${p.number}|${p.name}`;
export const lineKey = keyOf;

/** Contrôles : chaque ligne est cohérente, le détail par période retombe sur les totaux, le score retombe sur les points. */
function checkConsistency(p: ParsedStatsPdf): void {
  const w = p.warnings;
  for (const l of p.totals) {
    const pts = 2 * l.p2m + 3 * l.p3m + l.ftm;
    if (pts !== l.pts) w.push(`${l.name} : ${l.pts} points affichés mais ${pts} d'après les tirs (les tirs sont gardés).`);
  }
  const teamPts = p.totals.reduce((a, l) => a + 2 * l.p2m + 3 * l.p3m + l.ftm, 0);
  const ours = p.teams[0];
  if (ours && ours.total !== teamPts) w.push(`Score de notre équipe : ${ours.total} dans le PDF, ${teamPts} d'après les tirs des joueuses.`);
  if (ours && p.teams[1]) {
    const okOrder = (plain(p.leftName) === plain(ours.name) && p.leftScore === ours.total) || (plain(p.rightName) === plain(ours.name) && p.rightScore === ours.total);
    if (!okOrder) w.push("Le score de l'en-tête ne correspond pas au tableau des scores par période.");
  }
  if (p.periods.length) {
    const fields: Array<keyof PdfPlayerLine> = ['p2m', 'p2a', 'p3m', 'p3a', 'ftm', 'fta', 'rebO', 'rebD', 'ast', 'stl', 'tov', 'blk', 'blkAg', 'fouls', 'foulsDrawn', 'secs'];
    for (const t of p.totals) {
      const rows = p.periods.map((pr) => pr.rows.find((r) => keyOf(r) === keyOf(t)));
      const missing = rows.filter((r) => !r).length;
      if (missing) { w.push(`${t.name} : absente de ${missing} page(s) de détail.`); continue; }
      const bad = fields.filter((f) => rows.reduce((a, r) => a + ((r as PdfPlayerLine)[f] as number), 0) !== (t[f] as number));
      if (bad.length) w.push(`${t.name} : les périodes ne retombent pas sur le total (${bad.join(', ')}).`);
    }
    for (const pr of p.periods) for (const r of pr.rows) if (!p.totals.some((t) => keyOf(t) === keyOf(r))) w.push(`${r.name} (${pr.label}) : absente du total du match.`);
  }
}

// ───────────────────────── Rapprochement avec l'effectif de l'équipe ─────────────────────────
export interface RosterPlayer { id: string; name: string; number: number }
export interface RosterMatch { key: string; line: PdfPlayerLine; playerId: string | null; candidates: string[] }

/** Le PDF affiche « PRÉNOM » (ou « PRÉNOM N. » en cas d'homonyme, ou « PRÉNOM (U13) » pour un renfort). */
export function matchRoster(lines: PdfPlayerLine[], roster: RosterPlayer[]): RosterMatch[] {
  return lines.map((line) => {
    const cleaned = line.name.replace(/\s*\(.*\)\s*$/, '').trim();
    const parts = cleaned.split(/\s+/);
    const first = plain(parts[0] || '');
    const initials = plain(parts.slice(1).join(''));
    let cands = roster.filter((r) => plain(r.name.trim().split(/\s+/)[0] || '') === first);
    if (cands.length > 1 && initials) {
      const f = cands.filter((r) => plain(r.name.trim().split(/\s+/).slice(1).join('')).startsWith(initials));
      if (f.length) cands = f;
    }
    if (cands.length > 1) {
      const f = cands.filter((r) => r.number === line.number);
      if (f.length) cands = f;
    }
    return { key: keyOf(line), line, playerId: cands.length === 1 ? cands[0].id : null, candidates: cands.map((c) => c.id) };
  });
}

// ───────────────────────── Fabrication des lignes à écrire en base ─────────────────────────
/** Actions qui redonnent exactement les statistiques d'une ligne (mêmes libellés que la saisie en match). */
export function actionsOf(l: PdfPlayerLine): string[] {
  const out: string[] = [];
  const rep = (n: number, a: string) => { for (let i = 0; i < n; i++) out.push(a); };
  rep(l.p2m, 'TIR 2PTS RÉUSSI'); rep(Math.max(0, l.p2a - l.p2m), 'TIR 2PTS Manqué');
  rep(l.p3m, 'TIR 3PTS RÉUSSI'); rep(Math.max(0, l.p3a - l.p3m), 'TIR 3PTS Manqué');
  if (l.fta > 0) out.push(`LANCERS FRANCS (${l.ftm}/${l.fta})`);
  rep(l.rebO, 'REBOND OFFENSIF'); rep(l.rebD, 'REBOND DÉFENSIF'); rep(l.ast, 'PASSE DÉCISIVE');
  rep(l.stl, 'INTERCEPTION'); rep(l.tov, 'PERTE DE BALLE'); rep(l.blk, 'CONTRE'); rep(l.blkAg, 'CONTRE SUBI');
  rep(l.fouls, 'FAUTE PERSONNELLE'); rep(l.foulsDrawn, 'FAUTE SUBIE');
  return out;
}

export interface ReloadTarget {
  ffbbId: string; dateIso: string;
  homeName: string; awayName: string;       // noms en base (vrai domicile / extérieur)
  weAreHome: boolean;
  /** Rapprochement joueuse du PDF → identifiant en base (null = ligne sans lien : identifiant généré). */
  playerIds: Record<string, string | null>;
}
/** Ligne stats_matches à écrire. */
export interface MatchRowOut {
  ffbb_match_id: string; match_date: string; team_home: string; team_away: string;
  score_home: number; score_away: number; period_count: number; period_minutes: number; current_period: string; current_timer: number;
}
export interface ReloadRows { matchRow: MatchRowOut; eventRows: any[]; totalRows: any[]; periodRows: any[]; ourScore: number; oppScore: number; eventCount: number }

const slug = (s: string) => plain(s).slice(0, 24) || 'x';

export function buildReloadRows(p: ParsedStatsPdf, t: ReloadTarget): ReloadRows {
  const idOf = (l: { number: number; name: string }) => t.playerIds[keyOf(l)] || `pdf-${slug(l.name)}-${l.number}`;
  const ours = p.teams[0], opp = p.teams[1];
  const ourScore = ours ? ours.total : (plain(p.leftName) === plain(t.homeName) === t.weAreHome ? p.leftScore : p.rightScore);
  const oppScore = opp ? opp.total : (ourScore === p.leftScore ? p.rightScore : p.leftScore);
  const periodCount = Math.max(1, ...p.periodLabels.map((l) => (/^Q(\d+)$/i.test(l) ? num(l.slice(1)) : 0)));
  const nPeriods = p.periodLabels.length;
  const unit = (rows: PdfPlayerLine[]) => rows.reduce((a, r) => a + r.secs, 0);
  const firstSecs = p.periods.length ? unit(p.periods[0].rows) : unit(p.totals) / Math.max(1, nPeriods);
  const periodMinutes = Math.max(1, Math.round(firstSecs / 5 / 60));
  const lastLabel = p.periodLabels[p.periodLabels.length - 1];

  const matchRow: MatchRowOut = {
    ffbb_match_id: t.ffbbId,
    match_date: t.dateIso,
    team_home: t.homeName,
    team_away: t.awayName,
    score_home: t.weAreHome ? ourScore : oppScore,
    score_away: t.weAreHome ? oppScore : ourScore,
    period_count: periodCount,
    period_minutes: periodMinutes,
    current_period: lastLabel,
    current_timer: 0
  };

  // Détail par période si on l'a, sinon on met tout le match en période 1.
  const blocks: Array<{ period: number; rows: PdfPlayerLine[] }> = p.periods.length
    ? p.periods.map((pr) => ({ period: pr.period, rows: pr.rows }))
    : [{ period: 1, rows: p.totals }];

  const eventRows: any[] = [];
  for (const b of blocks) for (const l of b.rows) for (const a of actionsOf(l)) {
    eventRows.push({ period: b.period, clock_time: '00:00', timestamp_str: 'PDF', player_id: idOf(l), action_type: a });
  }
  const eventCount = eventRows.length;

  // Score par période (marqueurs d'état lus à la réouverture du match). Convention base : domicile - extérieur.
  if (ours && opp) {
    p.periodLabels.forEach((label, i) => {
      const o = ours.byPeriod[i], x = opp.byPeriod[i];
      if (o === null || o === undefined || x === null || x === undefined) return;
      const h = t.weAreHome ? o : x, a = t.weAreHome ? x : o;
      eventRows.push({ period: periodNumber(label, periodCount), clock_time: '00:00', timestamp_str: 'PDF', player_id: '', action_type: `ETAT:SCORE_PERIODE:${h}-${a}` });
    });
  }

  const stat = (l: PdfPlayerLine) => ({
    points: 2 * l.p2m + 3 * l.p3m + l.ftm,
    pts2_made: l.p2m, pts2_att: l.p2a, pts3_made: l.p3m, pts3_att: l.p3a, ft_made: l.ftm, ft_att: l.fta,
    reb_off: l.rebO, reb_def: l.rebD, assists: l.ast, steals: l.stl, turnovers: l.tov, blocks: l.blk, blocks_against: l.blkAg,
    fouls: l.fouls, fouls_drawn: l.foulsDrawn, playing_time_seconds: l.secs
  });
  const totalRows = p.totals.map((l) => ({ player_id: idOf(l), player_number: l.number, player_name: l.name, ...stat(l) }));
  const periodRows: any[] = [];
  for (const b of blocks) for (const l of b.rows) {
    periodRows.push({ player_id: idOf(l), player_number: l.number, player_name: l.name, period: b.period, is_starter: false, ...stat(l) });
  }
  return { matchRow, eventRows, totalRows, periodRows, ourScore, oppScore, eventCount };
}
