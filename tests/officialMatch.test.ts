import assert from 'node:assert/strict';
import { pickOfficialMatch, sameOpponent, isBlankOpponent } from '../lib/officialMatch';

let ok = 0, ko = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; console.log('  ✓', name); } catch (e: any) { ko++; console.log('  ✗', name, '\n   ', e.message); } };

const cal = [
  { ffbb_rencontre_id: '200000014737720', match_date: '2026-12-13T08:30:00', opponent: 'ST GENIS OULLINS STE FOY FEMININ - 3', stats_team_id: 'U15F' },
  { ffbb_rencontre_id: '200000014737721', match_date: '2026-12-13T10:30:00', opponent: 'LYON BASKET', stats_team_id: 'U13F' },
  { ffbb_rencontre_id: '200000014737800', match_date: '2026-12-20T08:30:00', opponent: 'AUTRE CLUB', stats_team_id: 'U15F' }
];
const dayOf = (iso: string) => iso.slice(0, 10);                       // indépendant du fuseau pour les tests
const ours = (id: string) => (u: any) => u.stats_team_id === id;

t('adversaire écrit en abrégé (« FEMI3 ») : reconnu comme le même match', () => assert.equal(sameOpponent('ST GENIS OULLINS STE FOY FEMI3', 'ST GENIS OULLINS STE FOY FEMININ - 3'), true));
t('adversaires différents : pas reconnu', () => assert.equal(sameOpponent('LYON BASKET', 'ST GENIS OULLINS STE FOY FEMININ - 3'), false));
t('adversaire vide ou « Adversaire » = non renseigné', () => { assert.equal(isBlankOpponent(''), true); assert.equal(isBlankOpponent(' Adversaire '), true); assert.equal(isBlankOpponent('LYON'), false); });
t('même équipe, même jour, adversaire proche : match officiel sûr', () => {
  const r = pickOfficialMatch(cal, '2026-12-13', ours('U15F'), 'ST GENIS OULLINS STE FOY FEMI3', dayOf)!;
  assert.equal(r.row.ffbb_rencontre_id, '200000014737720'); assert.equal(r.sure, true);
});
t('adversaire non renseigné : le seul match de l\'équipe ce jour-là est retenu', () => {
  const r = pickOfficialMatch(cal, '2026-12-13', ours('U15F'), 'Adversaire', dayOf)!; assert.equal(r.row.ffbb_rencontre_id, '200000014737720'); assert.equal(r.sure, true);
});
t('adversaire très différent : proposé mais à confirmer (sure = false)', () => {
  const r = pickOfficialMatch(cal, '2026-12-13', ours('U15F'), 'TOURNOI AMICAL', dayOf)!; assert.equal(r.row.ffbb_rencontre_id, '200000014737720'); assert.equal(r.sure, false);
});
t('autre équipe du club le même jour : ignorée', () => assert.equal(pickOfficialMatch(cal, '2026-12-13', ours('U11F'), 'X', dayOf), null));
t('aucun match officiel ce jour-là : null (reste un match amical)', () => assert.equal(pickOfficialMatch(cal, '2026-12-14', ours('U15F'), 'X', dayOf), null));
t('date non saisie : null', () => assert.equal(pickOfficialMatch(cal, '', ours('U15F'), 'X', dayOf), null));
t('deux matchs de l\'équipe le même jour : l\'adversaire départage, sinon rien', () => {
  const two = [...cal, { ffbb_rencontre_id: '1', match_date: '2026-12-13T15:00:00', opponent: 'LYON BASKET', stats_team_id: 'U15F' }];
  assert.equal(pickOfficialMatch(two, '2026-12-13', ours('U15F'), 'LYON BASKET', dayOf)!.row.ffbb_rencontre_id, '1');
  assert.equal(pickOfficialMatch(two, '2026-12-13', ours('U15F'), 'Adversaire', dayOf), null);
});
t('le même match présent deux fois dans le calendrier (deux équipes liées) n\'est pas pris pour une ambiguïté', () => {
  const dup = [...cal, { ...cal[0] }];
  assert.equal(pickOfficialMatch(dup, '2026-12-13', ours('U15F'), 'Adversaire', dayOf)!.row.ffbb_rencontre_id, '200000014737720');
});
t('par défaut le jour est celui de l\'appareil (même règle que le reste de l\'appli)', () => {
  const r = pickOfficialMatch([{ ffbb_rencontre_id: '9', match_date: new Date(2026, 11, 13, 9, 0).toISOString(), opponent: 'A B C D' }], '2026-12-13', () => true, 'Adversaire');
  assert.equal(r!.row.ffbb_rencontre_id, '9');
});

console.log(`\n${ok} réussis, ${ko} échoués`);
if (ko) process.exit(1);
