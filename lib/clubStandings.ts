// Classement d'une poule : calcul à partir des résultats, et complément du classement officiel FFBB.
//
// Particularité des pages competitions.ffbb.com : les données embarquées ne contiennent que les 5 PREMIÈRES lignes du
// classement officiel (vérifié sur une page de poule réelle : les 18 tableaux « classements » de la page ont 5 entrées).
// Dans une poule de 6 équipes ou plus, les suivantes manquent : on les ajoute derrière les équipes officielles, avec des
// chiffres calculés à partir des résultats selon le barème de la catégorie (voir rulesFor), et on les signale à l'écran.

// Champs utilisés (sous-ensemble de ClubMatch / ClubStanding de lib/clubDb.ts, compatibles tels quels) : ce module
// reste sans dépendance, donc testable sans navigateur ni base.
export interface ClubStanding {
  id: string; engagement_id: string; engagement_nom: string | null; position: number | null; points: number | null;
  matches_joues: number | null; gagnes: number | null; perdus: number | null; is_us: boolean;
}
export interface ClubMatch {
  status: 'a_venir' | 'joue';
  team1_name: string | null; team1_score: number | null; team1_engagement_id: string | null;
  team2_name: string | null; team2_score: number | null; team2_engagement_id: string | null;
}

// Barème des points au classement, selon la catégorie de la compétition :
//   - U9 et U11 : victoire 3 pts, nul 2 pts, défaite 1 pt ;
//   - toutes les autres catégories : pas de nul, victoire 2 pts, défaite 1 pt.
export interface PointsRules { win: number; draw: number; loss: number }
export const RULES_STANDARD: PointsRules = { win: 2, draw: 1, loss: 1 };   // « draw » : jamais utilisé en pratique (pas de nul)
export const RULES_MINI: PointsRules = { win: 3, draw: 2, loss: 1 };       // U9 et U11

// La catégorie se lit dans le nom ou le code de la compétition (« Départementale féminine U11 », « DMU9-4 »...) :
// on prend le premier texte qui contient « U » suivi d'un nombre.
export function rulesFor(...labels: (string | null | undefined)[]): PointsRules {
  for (const label of labels) {
    const m = /U\s?(\d{1,2})(?!\d)/i.exec(label ?? '');
    if (m) return m[1] === '9' || m[1] === '11' ? RULES_MINI : RULES_STANDARD;
  }
  return RULES_STANDARD;
}

// Phrase affichée à l'écran : « victoire 2 pts, défaite 1 pt » ou « victoire 3 pts, nul 2 pts, défaite 1 pt ».
export function describeRules(r: PointsRules): string {
  return r.win === RULES_MINI.win ? `victoire ${r.win} pts, nul ${r.draw} pts, défaite ${r.loss} pt` : `victoire ${r.win} pts, défaite ${r.loss} pt`;
}

function compute(matches: ClubMatch[], ourEngagement: string | null, rules: PointsRules): { rows: ClubStanding[]; diff: Map<string, number> } {
  const t = new Map<string, ClubStanding>();
  const get = (id: string, nom: string | null) => {
    let r = t.get(id);
    if (!r) { r = { id, engagement_id: id, engagement_nom: nom, position: null, points: 0, matches_joues: 0, gagnes: 0, perdus: 0, is_us: id === ourEngagement }; t.set(id, r); }
    return r;
  };
  const diff = new Map<string, number>();
  for (const m of matches) {
    if (m.status !== 'joue' || m.team1_score == null || m.team2_score == null || !m.team1_engagement_id || !m.team2_engagement_id) continue;
    const a = get(m.team1_engagement_id, m.team1_name), b = get(m.team2_engagement_id, m.team2_name);
    a.matches_joues = (a.matches_joues ?? 0) + 1; b.matches_joues = (b.matches_joues ?? 0) + 1;
    diff.set(a.engagement_id, (diff.get(a.engagement_id) ?? 0) + m.team1_score - m.team2_score);
    diff.set(b.engagement_id, (diff.get(b.engagement_id) ?? 0) + m.team2_score - m.team1_score);
    if (m.team1_score === m.team2_score) { a.points = (a.points ?? 0) + rules.draw; b.points = (b.points ?? 0) + rules.draw; continue; }
    const [w, l] = m.team1_score > m.team2_score ? [a, b] : [b, a];
    w.gagnes = (w.gagnes ?? 0) + 1; w.points = (w.points ?? 0) + rules.win;
    l.perdus = (l.perdus ?? 0) + 1; l.points = (l.points ?? 0) + rules.loss;
  }
  const rows = Array.from(t.values()).sort((x, y) => (y.points ?? 0) - (x.points ?? 0) || (diff.get(y.engagement_id) ?? 0) - (diff.get(x.engagement_id) ?? 0));
  rows.forEach((r, i) => { r.position = i + 1; });
  return { rows, diff };
}

// Classement entièrement calculé depuis les résultats (quand la page FFBB n'a aucun classement officiel).
export function computeStandings(matches: ClubMatch[], ourEngagement: string | null, rules: PointsRules = RULES_STANDARD): ClubStanding[] {
  return compute(matches, ourEngagement, rules).rows;
}

// Classement officiel + équipes de la poule absentes de ce classement (calculées, placées à la suite).
// `estimatedIds` : les équipes ajoutées, pour les signaler à l'affichage.
export function completeStandings(
  official: ClubStanding[], matches: ClubMatch[], ourEngagement: string | null, rules: PointsRules = RULES_STANDARD,
): { rows: ClubStanding[]; estimatedIds: Set<string> } {
  const estimatedIds = new Set<string>();
  if (official.length === 0) return { rows: official, estimatedIds };
  const have = new Set(official.map((s) => s.engagement_id));
  const names = new Map<string, string | null>();
  for (const m of matches) {
    if (m.team1_engagement_id) names.set(m.team1_engagement_id, m.team1_name);
    if (m.team2_engagement_id) names.set(m.team2_engagement_id, m.team2_name);
  }
  const missing = Array.from(names.keys()).filter((id) => !have.has(id));
  if (missing.length === 0) return { rows: official, estimatedIds };

  const { rows: calc, diff } = compute(matches, ourEngagement, rules);
  const byId = new Map(calc.map((r) => [r.engagement_id, r]));
  const extra: ClubStanding[] = missing.map((id) => byId.get(id) ?? {
    id, engagement_id: id, engagement_nom: names.get(id) ?? null, position: null, points: 0, matches_joues: 0, gagnes: 0, perdus: 0, is_us: id === ourEngagement,
  });
  extra.sort((x, y) => (y.points ?? 0) - (x.points ?? 0) || (diff.get(y.engagement_id) ?? 0) - (diff.get(x.engagement_id) ?? 0));
  let pos = official.reduce((mx, s) => Math.max(mx, s.position ?? 0), 0);
  for (const r of extra) {
    r.position = ++pos;
    r.engagement_nom = r.engagement_nom ?? names.get(r.engagement_id) ?? null;
    estimatedIds.add(r.engagement_id);
  }
  return { rows: [...official, ...extra], estimatedIds };
}
