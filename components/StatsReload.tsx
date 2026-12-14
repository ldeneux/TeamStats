'use client';
// RECHARGEMENT DES STATISTIQUES D'UN MATCH DEPUIS SON PDF (superadmin uniquement).
// Lit le PDF « Statistiques des joueuses – Match complet » dans le navigateur, montre ce qui a été lu, demande de
// choisir le match à (ré)écrire et de rapprocher les joueuses de l'effectif, puis — après confirmation écrite —
// remplace en base l'historique et les statistiques de ce match. Voir lib/statsPdfImport.ts.
import React, { useMemo, useState } from 'react';
import { extractPdfPages } from '../lib/rosterPdf';
import { parseStatsPdf, matchRoster, buildReloadRows, lineKey, plain, ParsedStatsPdf, RosterPlayer } from '../lib/statsPdfImport';

interface TeamLite { id: string; name: string; roster: RosterPlayer[] }
interface WriteArgs { matchRow: any; eventRows: any[]; totalRows: any[]; periodRows: any[]; force: boolean; savedByName: string }

interface Props {
  savedTeams: TeamLite[];
  existingMatches: any[];     // matchs déjà en base (stats_matches)
  upcomingMatches: any[];     // calendrier (matchs à venir / non enregistrés)
  savedByName: string;
  onWrite: (a: WriteArgs) => Promise<{ matchId: string; version: number }>;
  onClose: () => void;
  onDone: () => void;         // rafraîchit les listes de l'appli
}

const fr = (iso?: string | null) => (iso ? new Date(String(iso).slice(0, 10) + 'T12:00:00').toLocaleDateString('fr-FR') : '?');
const dayOf = (v: any) => (v ? new Date(v).toLocaleDateString('sv-SE') : '');
const NEW_LINK = '';   // valeur du menu : « sans lien avec une joueuse de l'effectif »

export default function StatsReload({ savedTeams, existingMatches, upcomingMatches, savedByName, onWrite, onClose, onDone }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedStatsPdf | null>(null);
  const [teamId, setTeamId] = useState('');
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [target, setTarget] = useState('');            // ex:<id de la ligne stats_matches> | up:<ffbb> | amical | manual
  const [manualId, setManualId] = useState('');
  const [oppName, setOppName] = useState('');
  const [weAreHomeNew, setWeAreHomeNew] = useState(true);
  const [confirmText, setConfirmText] = useState('');
  const [result, setResult] = useState('');

  const team = savedTeams.find((t) => t.id === teamId) || null;

  const proposeTarget = (p: ParsedStatsPdf) => {
    const sameDay = existingMatches.filter((m) => String(m.match_date || '').slice(0, 10) === p.dateIso);
    const upDay = upcomingMatches.filter((u) => dayOf(u.match_date) === p.dateIso);
    if (sameDay.length === 1) return `ex:${sameDay[0].id}`;
    if (sameDay.length === 0 && upDay.length === 1) return `up:${String(upDay[0].ffbb_rencontre_id || '').slice(0, 20)}`;
    return p.kind === 'AMICAL' ? 'amical' : 'manual';
  };

  const onFile = async (f: File | null) => {
    setError(''); setResult(''); setParsed(null); setConfirmText('');
    if (!f) return;
    setFileName(f.name); setBusy(true);
    try {
      const pages = await extractPdfPages(await f.arrayBuffer());
      const p = parseStatsPdf(pages);
      setParsed(p);
      const ours = p.teams[0]?.name || '';
      const t = savedTeams.find((x) => plain(x.name) === plain(ours)) || savedTeams.find((x) => ours && (plain(x.name).includes(plain(ours)) || plain(ours).includes(plain(x.name)))) || null;
      setTeamId(t ? t.id : '');
      const tg = proposeTarget(p);
      setTarget(tg);
      setWeAreHomeNew(plain(p.leftName) === plain(ours));
      const opp = p.teams[1]?.name || (plain(p.leftName) === plain(ours) ? p.rightName : p.leftName);
      setOppName(tg.startsWith('up:') ? String(upcomingMatches.find((u) => String(u.ffbb_rencontre_id || '').slice(0, 20) === tg.slice(3))?.opponent || opp) : opp);
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally { setBusy(false); }
  };

  // Rapprochement des joueuses du PDF avec l'effectif de l'équipe choisie
  const matches = useMemo(() => (parsed ? matchRoster(parsed.totals, team ? team.roster : []) : []), [parsed, team]);
  React.useEffect(() => {
    const m: Record<string, string> = {};
    matches.forEach((x) => { m[x.key] = x.playerId || NEW_LINK; });
    setMapping(m);
  }, [matches]);

  const existingRow = target.startsWith('ex:') ? existingMatches.find((m) => String(m.id) === target.slice(3)) : null;
  const upRow = target.startsWith('up:') ? upcomingMatches.find((u) => String(u.ffbb_rencontre_id || '').slice(0, 20) === target.slice(3)) : null;

  const resolved = useMemo(() => {
    if (!parsed) return null;
    const ourName = team?.name || parsed.teams[0]?.name || 'Notre équipe';
    let weAreHome = weAreHomeNew, homeName = '', awayName = '', ffbbId = '', dateIso = parsed.dateIso || '';
    if (existingRow) {
      ffbbId = String(existingRow.ffbb_match_id || '');
      homeName = existingRow.team_home || ''; awayName = existingRow.team_away || '';
      if (plain(homeName) === plain(ourName)) weAreHome = true;
      else if (plain(awayName) === plain(ourName)) weAreHome = false;
      else weAreHome = plain(parsed.leftName) === plain(parsed.teams[0]?.name || '');
      dateIso = String(existingRow.match_date || '').slice(0, 10) || dateIso;
    } else {
      if (upRow) { weAreHome = !String(upRow.home_away || '').toLowerCase().startsWith('ext'); dateIso = dayOf(upRow.match_date) || dateIso; }
      ffbbId = upRow ? String(upRow.ffbb_rencontre_id || '').slice(0, 20) : target === 'manual' ? manualId.trim().slice(0, 20) : target === 'amical' ? 'AMICAL-?' : '';
      homeName = weAreHome ? ourName : oppName; awayName = weAreHome ? oppName : ourName;
    }
    return { ourName, weAreHome, homeName, awayName, ffbbId, dateIso };
  }, [parsed, team, existingRow, upRow, target, manualId, oppName, weAreHomeNew]);

  const preview = useMemo(() => {
    if (!parsed || !resolved) return null;
    const ids: Record<string, string | null> = {};
    parsed.totals.forEach((l) => { ids[lineKey(l)] = mapping[lineKey(l)] || null; });
    return buildReloadRows(parsed, { ffbbId: resolved.ffbbId, dateIso: resolved.dateIso, homeName: resolved.homeName, awayName: resolved.awayName, weAreHome: resolved.weAreHome, playerIds: ids });
  }, [parsed, resolved, mapping]);

  const canWrite = !!parsed && !!resolved && !!resolved.ffbbId && !!resolved.dateIso && !!resolved.homeName && !!resolved.awayName && confirmText.trim().toLowerCase() === 'confirmation' && !busy;

  const doWrite = async () => {
    if (!parsed || !resolved || !preview || !canWrite) return;
    setBusy(true); setError(''); setResult('');
    try {
      const rows = JSON.parse(JSON.stringify(preview)) as typeof preview;
      if (resolved.ffbbId === 'AMICAL-?') (rows.matchRow as any).ffbb_match_id = `AMICAL-${Date.now()}`;
      const out = await onWrite({ matchRow: rows.matchRow, eventRows: rows.eventRows, totalRows: rows.totalRows, periodRows: rows.periodRows, force: true, savedByName });
      setResult(`✅ Statistiques rechargées : ${rows.totalRows.length} joueuses, ${rows.eventCount} actions reconstituées, score ${rows.ourScore}-${rows.oppScore}. Si ce match est ouvert à l'écran, rouvrez-le depuis la liste (version ${out.version || '—'}).`);
      setConfirmText('');
      onDone();
    } catch (e: any) {
      setError(`Rechargement refusé : ${e?.message || e}`);
    } finally { setBusy(false); }
  };

  const nearest = useMemo(() => {
    if (!parsed?.dateIso) return existingMatches.slice(0, 30);
    const t = new Date(parsed.dateIso + 'T12:00:00').getTime();
    return [...existingMatches].sort((a, b) => Math.abs(new Date(String(a.match_date).slice(0, 10) + 'T12:00:00').getTime() - t) - Math.abs(new Date(String(b.match_date).slice(0, 10) + 'T12:00:00').getTime() - t)).slice(0, 30);
  }, [existingMatches, parsed]);
  const upNear = useMemo(() => (parsed?.dateIso ? upcomingMatches.filter((u) => dayOf(u.match_date) === parsed.dateIso) : []), [upcomingMatches, parsed]);

  const inp = 'w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white';
  const lab = 'text-[11px] font-bold text-slate-400 uppercase tracking-wide';

  return (
    <div className="fixed inset-0 bg-black/75 flex items-start sm:items-center justify-center z-[70] p-3 overflow-y-auto" onClick={onClose}>
      <div className="bg-slate-900 border border-fuchsia-500/50 rounded-2xl p-5 w-full max-w-2xl space-y-4 my-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-fuchsia-300">📥 Rechargement de statistiques depuis un PDF</h3>
            <p className="text-[11px] text-slate-400 mt-1">Réservé au superadmin. Lit le PDF « Statistiques des joueuses – Match complet » et réécrit en base le score, les statistiques par joueuse et par période, et un historique reconstitué.</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-lg leading-none" aria-label="Fermer">✕</button>
        </div>

        <div className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-3 text-[11px] text-amber-200 leading-snug">
          <b>Ce qu&apos;on peut recharger :</b> score final et par période, et pour chaque joueuse : points, tirs, lancers francs, rebonds, passes, interceptions, balles perdues, contres, fautes et temps de jeu, match complet et période par période.
          <br /><b>Ce qu&apos;on ne peut pas :</b> l&apos;ordre et l&apos;heure des actions, les cinq de départ et les changements. L&apos;historique est reconstitué (« PDF », sans horaire) ; il redonne exactement les mêmes totaux.
        </div>

        <div className="space-y-1">
          <span className={lab}>1 · Le PDF</span>
          <input type="file" accept="application/pdf" disabled={busy} onChange={(e) => void onFile(e.target.files?.[0] || null)} className="block w-full text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-fuchsia-700 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white" />
          {busy && !parsed && <p className="text-xs text-slate-400">Lecture du PDF…</p>}
          {error && <p className="text-xs text-rose-300 font-bold">{error}</p>}
        </div>

        {parsed && resolved && preview && (<>
          <div className="rounded-xl bg-slate-800/70 border border-slate-700 p-3 text-xs text-slate-200 space-y-1">
            <p className="font-bold text-white">{fileName}</p>
            <p>{fr(parsed.dateIso)} · match {parsed.kind === 'OFFICIEL' ? 'officiel' : parsed.kind === 'AMICAL' ? 'amical' : '?'} · <b>{parsed.leftName} {parsed.leftScore} - {parsed.rightScore} {parsed.rightName}</b></p>
            <p className="text-slate-400">Périodes : {parsed.periodLabels.join(' · ')} — {parsed.totals.length} joueuses — {preview.eventCount} actions à reconstituer</p>
            {parsed.warnings.length > 0 && (
              <div className="mt-2 rounded-lg bg-rose-500/10 border border-rose-500/40 p-2 text-rose-200">
                <p className="font-bold">À vérifier ({parsed.warnings.length}) :</p>
                <ul className="list-disc pl-4 space-y-0.5">{parsed.warnings.slice(0, 8).map((w, i) => <li key={i}>{w}</li>)}</ul>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <span className={lab}>2 · Notre équipe (effectif utilisé pour rapprocher les joueuses)</span>
            <select value={teamId} onChange={(e) => setTeamId(e.target.value)} className={inp}>
              <option value="">— aucune : joueuses sans lien avec l&apos;effectif —</option>
              {savedTeams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>

          <div className="space-y-1">
            <span className={lab}>3 · Match à (ré)écrire</span>
            <select value={target} onChange={(e) => { setTarget(e.target.value); setConfirmText(''); }} className={inp}>
              <optgroup label="Matchs déjà enregistrés (leurs données seront REMPLACÉES)">
                {nearest.map((m) => <option key={m.id} value={`ex:${m.id}`}>{fr(m.match_date)} · {m.team_home} {m.score_home}-{m.score_away} {m.team_away}</option>)}
              </optgroup>
              {upNear.length > 0 && (
                <optgroup label="Calendrier du même jour (nouveau match)">
                  {upNear.map((u) => <option key={u.ffbb_rencontre_id} value={`up:${String(u.ffbb_rencontre_id || '').slice(0, 20)}`}>{fr(dayOf(u.match_date))} · {u.opponent} ({u.home_away})</option>)}
                </optgroup>
              )}
              <optgroup label="Nouveau match">
                <option value="amical">Match amical (identifiant automatique)</option>
                <option value="manual">Saisir un numéro de match FFBB…</option>
              </optgroup>
            </select>
            {target === 'manual' && <input value={manualId} onChange={(e) => setManualId(e.target.value)} placeholder="Numéro de match FFBB" className={inp} />}
            {!existingRow && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="text-[11px] text-slate-400">Adversaire
                  <input value={oppName} onChange={(e) => setOppName(e.target.value)} className={inp + ' mt-1'} />
                </label>
                <label className="text-[11px] text-slate-400">Notre équipe joue
                  <select value={weAreHomeNew ? 'dom' : 'ext'} disabled={!!upRow} onChange={(e) => setWeAreHomeNew(e.target.value === 'dom')} className={inp + ' mt-1'}>
                    <option value="dom">à domicile</option><option value="ext">à l&apos;extérieur</option>
                  </select>
                </label>
              </div>
            )}
            <p className="text-[11px] text-slate-500">En base : {resolved.homeName || '?'} {preview.matchRow.score_home}-{preview.matchRow.score_away} {resolved.awayName || '?'} · {fr(resolved.dateIso)} · n° {resolved.ffbbId || '—'}</p>
          </div>

          <div className="space-y-1">
            <span className={lab}>4 · Joueuses : lien avec l&apos;effectif</span>
            <div className="rounded-xl border border-slate-700 divide-y divide-slate-800 max-h-56 overflow-y-auto">
              {matches.map((m) => (
                <div key={m.key} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                  <span className="w-10 font-black text-amber-400">#{m.line.number}</span>
                  <span className="w-28 font-bold text-white truncate">{m.line.name}</span>
                  <span className="text-slate-400 w-16 tabular-nums">{m.line.pts} pts</span>
                  <select value={mapping[m.key] ?? NEW_LINK} onChange={(e) => setMapping((c) => ({ ...c, [m.key]: e.target.value }))} className="flex-1 min-w-0 bg-slate-800 border border-slate-600 rounded-md px-2 py-1 text-xs text-white">
                    <option value={NEW_LINK}>{m.candidates.length > 1 ? '⚠ à choisir (plusieurs possibles)' : 'sans lien (non trouvée dans l\u2019effectif)'}</option>
                    {(team?.roster || []).map((r) => <option key={r.id} value={r.id}>{r.name} (#{r.number})</option>)}
                  </select>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">Sans lien : la ligne est écrite avec un identifiant propre au PDF ; ses statistiques du match sont conservées mais ne s&apos;ajoutent pas au cumul d&apos;une joueuse de l&apos;effectif.</p>
          </div>

          <div className="rounded-xl bg-rose-500/10 border border-rose-500/50 p-3 space-y-2">
            <p className="text-xs text-rose-200 leading-snug">
              {existingRow
                ? <>⚠ <b>Remplacement.</b> Tout l&apos;historique et toutes les statistiques déjà enregistrés pour ce match seront <b>supprimés et remplacés</b> par le contenu du PDF.</>
                : <>Un <b>nouveau match</b> sera créé avec le contenu du PDF.</>} Pour confirmer, écrivez le mot <b>confirmation</b> :
            </p>
            <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void doWrite(); }} placeholder="confirmation" autoCapitalize="none" className={inp} />
            <button onClick={() => void doWrite()} disabled={!canWrite} className="w-full bg-rose-600 hover:bg-rose-500 text-white font-bold py-2.5 rounded-xl text-sm transition disabled:opacity-40 disabled:cursor-not-allowed">
              {busy ? 'Écriture en cours…' : 'Recharger les statistiques'}
            </button>
            {result && <p className="text-xs text-emerald-300 font-bold">{result}</p>}
            {error && <p className="text-xs text-rose-300 font-bold">{error}</p>}
          </div>
        </>)}
      </div>
    </div>
  );
}
