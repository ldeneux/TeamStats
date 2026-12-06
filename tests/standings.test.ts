// tests/standings.test.ts — classement complété (équipes absentes des 5 premières lignes FFBB), sans navigateur ni réseau.
// Lancer : npm run test:standings
import assert from 'node:assert/strict';
import { completeStandings, computeStandings, describeRules, RULES_MINI, RULES_STANDARD, rulesFor } from '../lib/clubStandings';
import type { ClubMatch, ClubStanding } from '../lib/clubStandings';

const NAMES: Record<string, string> = { A: 'ST GENIS', B: 'ASVEL', C: 'AL GERLAND', D: 'OUEST RHODANIEN', E: 'OLYMPIC SATHONAY', F: 'NORD LYONNAIS', G: 'SEPTIEME' };
// Match joué : l'équipe `h` (domicile) bat ou perd contre `a` avec ce score.
const played = (h: string, a: string, sh: number, sa: number): ClubMatch => ({
  status: 'joue',
  team1_name: NAMES[h], team1_score: sh, team1_engagement_id: h,
  team2_name: NAMES[a], team2_score: sa, team2_engagement_id: a,
});
const upcoming = (h: string, a: string): ClubMatch => ({ ...played(h, a, 0, 0), status: 'a_venir', team1_score: null, team2_score: null });
const row = (id: string, position: number, points: number, j: number, g: number, p: number): ClubStanding => ({
  id, engagement_id: id, engagement_nom: NAMES[id], position, points, matches_joues: j, gagnes: g, perdus: p, is_us: id === 'E',
});

// ───── Cas réel : poule de 6, la page FFBB ne contient que 5 lignes (la dernière équipe manque)
const matches: ClubMatch[] = [
  played('A', 'F', 123, 23), played('E', 'F', 83, 59), played('B', 'E', 92, 24), played('D', 'C', 43, 67),
  played('A', 'D', 80, 50), played('B', 'F', 70, 40), played('C', 'F', 60, 30), upcoming('F', 'D'),
];
const official = [row('A', 1, 6, 3, 3, 0), row('B', 2, 5, 3, 2, 1), row('C', 3, 5, 3, 2, 1), row('D', 4, 5, 3, 2, 1), row('E', 5, 5, 4, 1, 3)];
const { rows, estimatedIds } = completeStandings(official, matches, 'E');
assert.equal(rows.length, 6, 'la 6e équipe doit apparaître');
assert.deepEqual(rows.slice(0, 5).map((r) => r.engagement_id), ['A', 'B', 'C', 'D', 'E'], 'les 5 lignes officielles restent inchangées et en tête');
const f = rows[5];
assert.equal(f.engagement_id, 'F');
assert.equal(f.position, 6, 'placée à la suite');
assert.equal(f.engagement_nom, 'NORD LYONNAIS');
assert.equal(f.matches_joues, 4, '4 matchs joués (le match à venir ne compte pas)');
assert.equal(f.gagnes, 0); assert.equal(f.perdus, 4); assert.equal(f.points, 4, '4 défaites = 4 points (1 pt par défaite)');
assert.deepEqual(Array.from(estimatedIds), ['F'], 'seule la ligne ajoutée est signalée');
assert.equal(official.length, 5, "la liste d'origine n'est pas modifiée");

// ───── Deux équipes absentes : classées entre elles par points puis différence de points
// (F cumule 5 défaites = 5 pts ; G, avec 3 victoires = 6 pts, passe devant)
const twoMissing = completeStandings(official, [...matches, played('G', 'F', 90, 20), played('G', 'B', 70, 60), played('G', 'D', 65, 61)], 'E');
assert.deepEqual(twoMissing.rows.slice(5).map((r) => [r.engagement_id, r.position]), [['G', 6], ['F', 7]], 'G (6 pts) devant F (5 pts)');
assert.deepEqual(Array.from(twoMissing.estimatedIds).sort(), ['F', 'G']);

// ───── Équipe absente qui n'a encore joué aucun match : ligne à zéro, pas d'erreur
const noGame = completeStandings(official, [upcoming('F', 'A'), ...matches.filter((m) => m.team1_engagement_id !== 'F' && m.team2_engagement_id !== 'F')], 'E');
const f0 = noGame.rows.find((r) => r.engagement_id === 'F');
assert.ok(f0 && f0.position === 6 && f0.points === 0 && f0.matches_joues === 0, 'ligne à zéro');

// ───── Pas de changement quand le classement officiel est complet, ou absent
const complete = [...official, row('F', 6, 4, 4, 0, 4)];
const same = completeStandings(complete, matches, 'E');
assert.equal(same.rows, complete, 'classement complet : renvoyé tel quel');
assert.equal(same.estimatedIds.size, 0);
const none = completeStandings([], matches, 'E');
assert.equal(none.rows.length, 0); assert.equal(none.estimatedIds.size, 0);

// ───── computeStandings (classement 100 % calculé) : inchangé par rapport à l'ancienne version de ClubCalendar
const calc = computeStandings(matches, 'E');
assert.equal(calc[0].engagement_id, 'A', 'A : 2 victoires, meilleure différence');
assert.ok(calc.every((r, i) => r.position === i + 1));

// ───── Barème par catégorie : U9 et U11 = 3/2/1 (avec nul) ; les autres = 2/1 (pas de nul)
assert.equal(rulesFor('Départementale féminine U11'), RULES_MINI);
assert.equal(rulesFor('Départementale masculine U9', 'DMU9-4'), RULES_MINI);
assert.equal(rulesFor(null, 'DMU11-2'), RULES_MINI, 'repli sur le code de la compétition');
for (const label of ['Départementale féminine U15', 'Départementale masculine U13', 'Départementale masculine U18', 'Régionale masculine 2', 'DMU13', 'DFU15-2', null, undefined, '']) {
  assert.equal(rulesFor(label), RULES_STANDARD, `barème standard pour ${label}`);
}
assert.equal(rulesFor('DMU110'), RULES_STANDARD, 'U110 ne compte pas pour U11');
assert.equal(describeRules(RULES_STANDARD), 'victoire 2 pts, défaite 1 pt');
assert.equal(describeRules(RULES_MINI), 'victoire 3 pts, nul 2 pts, défaite 1 pt');

// U11 : 3 pts la victoire, 2 pts le nul, 1 pt la défaite ; le total de points par match joué vaut 4 (3+1 ou 2+2)
const mini: ClubMatch[] = [played('A', 'B', 40, 30), played('C', 'D', 25, 25), played('A', 'C', 31, 30), played('B', 'D', 20, 35), played('E', 'F', 50, 10)];
const miniRows = computeStandings(mini, null, RULES_MINI);
const pts = Object.fromEntries(miniRows.map((r) => [r.engagement_id, r.points]));
assert.deepEqual(pts, { A: 6, B: 2, C: 3, D: 5, E: 3, F: 1 }, 'U11 : A 2 victoires = 6 ; C nul (2) + défaite (1) = 3 ; D nul (2) + victoire (3) = 5');
assert.equal(miniRows.reduce((s, r) => s + (r.points ?? 0), 0), 4 * mini.length, '4 points distribués par match en U9/U11');
const std = computeStandings(mini, null, RULES_STANDARD);
assert.equal(std.reduce((s, r) => s + (r.points ?? 0), 0), 3 * 4 + 2 * 1, 'barème standard : 3 pts par match décidé (4 matchs), 2 pts pour le nul');

// Équipe ajoutée (absente des 5 premières lignes) en U11 : barème 3/2/1 appliqué à sa ligne
const officialMini = [row('A', 1, 9, 3, 3, 0), row('B', 2, 7, 3, 2, 1), row('C', 3, 5, 3, 1, 2), row('D', 4, 4, 3, 1, 2), row('E', 5, 3, 3, 0, 3)];
const miniMatches = [played('A', 'F', 50, 20), played('B', 'F', 44, 40), played('F', 'C', 33, 33), played('F', 'D', 10, 20)];
const addedMini = completeStandings(officialMini, miniMatches, null, RULES_MINI).rows[5];
assert.equal(addedMini.engagement_id, 'F');
assert.equal(addedMini.points, 5, 'F : 3 défaites (3 × 1 pt) + 1 nul (2 pts)');

console.log('standings.test.ts : OK');
