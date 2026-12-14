import assert from 'node:assert/strict';
import { parseStatsPdf, matchRoster, buildReloadRows, actionsOf, periodNumber, lineKey, plain, PdfItem } from '../lib/statsPdfImport';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pages: PdfItem[][] = require('../../tests/fixtures/stats-pdf-items.json');

let ok = 0, ko = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; console.log('  ✓', name); } catch (e: any) { ko++; console.log('  ✗', name, '\n   ', e.message); } };

const p = parseStatsPdf(pages);

t('en-tête : date, type, équipes et score', () => {
  assert.equal(p.dateIso, '2026-12-13'); assert.equal(p.kind, 'OFFICIEL');
  assert.equal(p.leftName, 'Adversaire'); assert.equal(p.rightName, 'SATHONAY U15F - 2026/2027');
  assert.equal(p.leftScore, 92); assert.equal(p.rightScore, 18);
});
t('scores par période : la 1re ligne est notre équipe', () => {
  assert.deepEqual(p.periodLabels, ['Q1', 'Q2', 'Q3', 'Q4']);
  assert.equal(p.teams[0].name, 'SATHONAY U15F - 2026/2027'); assert.deepEqual(p.teams[0].byPeriod, [6, 3, 2, 7]); assert.equal(p.teams[0].total, 18);
  assert.equal(p.teams[1].name, 'Adversaire'); assert.deepEqual(p.teams[1].byPeriod, [20, 22, 24, 26]); assert.equal(p.teams[1].total, 92);
});
t('9 joueuses lues avec leurs totaux (Candice : 5 pts, 5/12 LF, 24:25)', () => {
  assert.equal(p.totals.length, 9);
  const c = p.totals.find((l) => l.name === 'CANDICE')!;
  assert.equal(c.number, 5); assert.equal(c.pts, 5); assert.equal(c.p2m, 0); assert.equal(c.p2a, 1); assert.equal(c.ftm, 5); assert.equal(c.fta, 12);
  assert.equal(c.rebD, 3); assert.equal(c.tov, 7); assert.equal(c.foulsDrawn, 8); assert.equal(c.secs, 24 * 60 + 25);
  const a = p.totals.find((l) => l.name === 'ANNABELLE')!; assert.equal(a.number, 6); assert.equal(a.p2m, 3); assert.equal(a.p2a, 11); assert.equal(a.secs, 32 * 60 + 18);
  const l = p.totals.find((x) => x.name === 'LAURA')!; assert.equal(l.blkAg, 1); assert.equal(l.blk, 0);
});
t('4 périodes de détail, 9 joueuses chacune, Q1 = 6 points', () => {
  assert.deepEqual(p.periods.map((x) => x.label), ['Q1', 'Q2', 'Q3', 'Q4']); assert.deepEqual(p.periods.map((x) => x.period), [1, 2, 3, 4]);
  p.periods.forEach((x) => assert.equal(x.rows.length, 9));
  const q1 = p.periods[0].rows.reduce((a, r) => a + 2 * r.p2m + 3 * r.p3m + r.ftm, 0); assert.equal(q1, 6);
});
t('contrôles de cohérence : aucun avertissement sur ce PDF', () => assert.deepEqual(p.warnings, []));
t('numéro de période : Q4 = 4, OT1 après 4 périodes = 5', () => { assert.equal(periodNumber('Q4', 4), 4); assert.equal(periodNumber('OT1', 4), 5); assert.equal(periodNumber('OT2', 4), 6); });
t('refuse un PDF qui n\'est pas un rapport TeamStats', () => assert.throws(() => parseStatsPdf([[{ str: 'Facture', x: 1, y: 1 }]]), /pas un rapport/));
t('refuse une autre vue que « Match complet »', () => {
  const alt = JSON.parse(JSON.stringify(pages)) as PdfItem[][];
  alt[0].forEach((i) => { if (i.str === 'Vue : Match complet') i.str = 'Vue : Q2'; });
  assert.throws(() => parseStatsPdf(alt), /Match complet/);
});

// ───── rapprochement avec l'effectif
const roster = [
  { id: 'r1', name: 'ALICE', number: 3 }, { id: 'r2', name: 'ALIYA', number: 9 }, { id: 'r3', name: 'ANNABELLE WAUTLET', number: 6 },
  { id: 'r4', name: 'ANNAELLE', number: 13 }, { id: 'r5', name: 'CANDICE DENEUX', number: 5 }, { id: 'r6', name: 'CHLOE', number: 7 }
];
t('rapprochement par prénom (nom de famille facultatif)', () => {
  const m = matchRoster(p.totals, roster);
  assert.equal(m.find((x) => x.line.name === 'CANDICE')!.playerId, 'r5');
  assert.equal(m.find((x) => x.line.name === 'ANNABELLE')!.playerId, 'r3');
  assert.equal(m.find((x) => x.line.name === 'NECKA')!.playerId, null);       // pas dans l'effectif : ligne sans lien
});
t('homonymes : « PRÉNOM N. » départagé par l\'initiale du nom, puis par le numéro', () => {
  const r2 = [{ id: 'a', name: 'LEA MARTIN', number: 4 }, { id: 'b', name: 'LEA DUPONT', number: 8 }];
  const line = (name: string, number: number) => ({ ...p.totals[0], name, number });
  assert.equal(matchRoster([line('LEA D.', 1)], r2)[0].playerId, 'b');
  assert.equal(matchRoster([line('LEA', 8)], r2)[0].playerId, 'b');
  assert.equal(matchRoster([line('LEA', 1)], r2)[0].playerId, null);          // ambigu : l'utilisateur choisit
  assert.deepEqual(matchRoster([line('LEA', 1)], r2)[0].candidates, ['a', 'b']);
  assert.equal(matchRoster([line('CHLOE (U13)', 1)], roster)[0].playerId, 'r6'); // renfort : suffixe ignoré
});

// ───── lignes écrites en base : elles doivent redonner EXACTEMENT les statistiques du PDF
const ids: Record<string, string | null> = {};
matchRoster(p.totals, roster).forEach((m) => { ids[m.key] = m.playerId; });
const target = { ffbbId: 'TEST-1', dateIso: '2026-12-13', homeName: 'Adversaire', awayName: 'SATHONAY U15F - 2026/2027', weAreHome: false, playerIds: ids };
const r = buildReloadRows(p, target);

/** Même règle de comptage que computePlayerStats (app/page.tsx), appliquée aux événements reconstruits. */
const count = (period: number | 'ALL', pid: string) => {
  const ev = r.eventRows.filter((e) => e.player_id === pid && !e.action_type.startsWith('ETAT:') && (period === 'ALL' || e.period === period));
  const n = (re: RegExp) => ev.filter((e) => re.test(e.action_type)).length;
  let ftm = 0, fta = 0; ev.forEach((e) => { const m = /LANCERS FRANCS \((\d+)\/(\d+)\)/.exec(e.action_type); if (m) { ftm += +m[1]; fta += +m[2]; } });
  const p2m = n(/^TIR 2PTS RÉUSSI/), p3m = n(/^TIR 3PTS RÉUSSI/);
  return { p2m, p2a: p2m + n(/^TIR 2PTS Manqué/), p3m, p3a: p3m + n(/^TIR 3PTS Manqué/), ftm, fta, pts: 2 * p2m + 3 * p3m + ftm,
    rebO: n(/^REBOND OFFENSIF/), rebD: n(/^REBOND DÉFENSIF/), ast: n(/^PASSE DÉCISIVE/), stl: n(/^INTERCEPTION/), tov: n(/^PERTE DE BALLE/),
    blk: n(/^CONTRE$/), blkAg: n(/^CONTRE SUBI/), fouls: n(/^FAUTE PERSONNELLE/), foulsDrawn: n(/^FAUTE SUBIE/) };
};
t('historique reconstruit : mêmes totaux que le PDF pour chaque joueuse', () => {
  for (const l of p.totals) {
    const c = count('ALL', ids[lineKey(l)] || `pdf-${plain(l.name).slice(0, 24)}-${l.number}`);
    const want = { p2m: l.p2m, p2a: l.p2a, p3m: l.p3m, p3a: l.p3a, ftm: l.ftm, fta: l.fta, pts: l.pts, rebO: l.rebO, rebD: l.rebD, ast: l.ast, stl: l.stl, tov: l.tov, blk: l.blk, blkAg: l.blkAg, fouls: l.fouls, foulsDrawn: l.foulsDrawn };
    assert.deepEqual(c, want, l.name);
  }
});
t('historique reconstruit : mêmes totaux que le PDF pour chaque période', () => {
  for (const pr of p.periods) for (const l of pr.rows) {
    const c = count(pr.period, ids[lineKey(l)] || `pdf-${plain(l.name).slice(0, 24)}-${l.number}`);
    assert.equal(c.pts, l.pts, `${l.name} ${pr.label}`); assert.equal(c.rebD, l.rebD, `${l.name} ${pr.label} reb`); assert.equal(c.tov, l.tov, `${l.name} ${pr.label} bp`);
  }
});
t('ligne du match : orientation vrai domicile / extérieur et scores', () => {
  assert.equal(r.matchRow.team_home, 'Adversaire'); assert.equal(r.matchRow.team_away, 'SATHONAY U15F - 2026/2027');
  assert.equal(r.matchRow.score_home, 92); assert.equal(r.matchRow.score_away, 18);
  assert.equal(r.matchRow.period_count, 4); assert.equal(r.matchRow.period_minutes, 10); assert.equal(r.matchRow.current_period, 'Q4'); assert.equal(r.matchRow.match_date, '2026-12-13');
});
t('score par période écrit dans la convention « domicile - extérieur »', () => {
  const m = r.eventRows.filter((e) => e.action_type.startsWith('ETAT:SCORE_PERIODE')).sort((a, b) => a.period - b.period).map((e) => e.action_type.split(':')[2]);
  assert.deepEqual(m, ['20-6', '22-3', '24-2', '26-7']);
});
t('si on est à domicile, l\'ordre est inversé', () => {
  const h = buildReloadRows(p, { ...target, weAreHome: true, homeName: 'SATHONAY U15F - 2026/2027', awayName: 'Adversaire' });
  assert.equal(h.matchRow.score_home, 18); assert.equal(h.matchRow.score_away, 92);
  assert.equal(h.eventRows.find((e) => e.action_type.startsWith('ETAT:SCORE_PERIODE') && e.period === 1)!.action_type, 'ETAT:SCORE_PERIODE:6-20');
});
t('totaux et périodes : 9 joueuses, 4 × 9 lignes ; temps de jeu repris du PDF', () => {
  assert.equal(r.totalRows.length, 9); assert.equal(r.periodRows.length, 36);
  const c = r.totalRows.find((x) => x.player_name === 'CANDICE')!; assert.equal(c.player_id, 'r5'); assert.equal(c.playing_time_seconds, 1465); assert.equal(c.points, 5); assert.equal(c.ft_att, 12);
  const necka = r.totalRows.find((x) => x.player_name === 'NECKA')!; assert.match(necka.player_id, /^pdf-necka-11$/);
  assert.equal(r.periodRows.filter((x) => x.period === 3 && x.player_name === 'ALIYA')[0].playing_time_seconds, 205);
});
t('actionsOf : un tir à 2 points manqué = tentés - réussis', () => {
  const a = actionsOf({ ...p.totals[0], p2m: 1, p2a: 4, p3m: 0, p3a: 0, ftm: 0, fta: 0, rebO: 0, rebD: 0, ast: 0, stl: 0, tov: 0, blk: 0, blkAg: 0, fouls: 0, foulsDrawn: 0 });
  assert.deepEqual(a, ['TIR 2PTS RÉUSSI', 'TIR 2PTS Manqué', 'TIR 2PTS Manqué', 'TIR 2PTS Manqué']);
});

console.log(`\n${ok} réussis, ${ko} échoués`);
if (ko) process.exit(1);
