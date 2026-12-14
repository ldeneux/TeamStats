// Numéro FFBB absent à l'enregistrement : le match saisi (équipe + jour) est-il un match OFFICIEL du calendrier du club ?
// Si oui, on enregistre sur ce match (et on remplit « ID FFBB Match ») au lieu d'en faire un match amical.
// Fichier « pur » (sans React) pour pouvoir le tester : tests/officialMatch.test.ts.

const plain = (s: string) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = (s: string) => plain(s).split(/[^a-z0-9]+/).filter(Boolean);

/** Nom d'adversaire laissé vide ou à sa valeur par défaut : il ne permet pas de départager. */
export const isBlankOpponent = (s: string) => ['', 'adversaire', 'equipe adverse'].includes(plain(s).trim());

/** « ST GENIS OULLINS STE FOY FEMI3 » ressemble à « ST GENIS OULLINS STE FOY FEMININ - 3 » : au moins un mot de 4 lettres ou plus en commun. */
export function sameOpponent(typed: string, official: string): boolean {
  const a = words(typed).filter((w) => w.length >= 4);
  const b = new Set(words(official).filter((w) => w.length >= 4));
  if (a.some((w) => b.has(w))) return true;
  const pa = plain(typed).replace(/[^a-z0-9]/g, ''), pb = plain(official).replace(/[^a-z0-9]/g, '');
  return pa.length >= 5 && pb.length >= 5 && (pa.includes(pb) || pb.includes(pa));
}

export interface OfficialPick {
  row: any;
  /** true : l'adversaire correspond (ou n'a pas été saisi) → on peut l'utiliser sans demander. false : seul match de l'équipe ce jour-là, mais adversaire différent → demander. */
  sure: boolean;
}

const dayOfLocal = (iso: string) => new Date(iso).toLocaleDateString('sv-SE');

/**
 * rows : calendrier du club (ffbb_rencontre_id, match_date, opponent…). day : AAAA-MM-JJ saisi à l'écran.
 * isOurs : la ligne du calendrier concerne-t-elle l'équipe choisie à l'écran ?
 */
export function pickOfficialMatch(rows: any[], day: string, isOurs: (u: any) => boolean, typedOpponent: string, dayOf: (iso: string) => string = dayOfLocal): OfficialPick | null {
  if (!day) return null;
  const seen = new Set<string>();
  const sameDay = rows.filter((u) => {
    const id = String(u?.ffbb_rencontre_id ?? '').trim();
    if (!id || !u.match_date || seen.has(id)) return false;
    if (dayOf(u.match_date) !== day || !isOurs(u)) return false;
    seen.add(id);
    return true;
  });
  if (sameDay.length === 0) return null;
  const blank = isBlankOpponent(typedOpponent);
  if (sameDay.length === 1) {
    const u = sameDay[0];
    return { row: u, sure: blank || sameOpponent(typedOpponent, String(u.opponent ?? '')) };
  }
  // Plusieurs matchs de l'équipe le même jour (rare) : seul l'adversaire peut départager.
  if (blank) return null;
  const byOpp = sameDay.filter((u) => sameOpponent(typedOpponent, String(u.opponent ?? '')));
  return byOpp.length === 1 ? { row: byOpp[0], sure: true } : null;
}
