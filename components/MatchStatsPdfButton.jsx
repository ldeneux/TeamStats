"use client";

import { useEffect, useState, useTransition } from "react";
import { BarChart3, Download, X, Loader2 } from "lucide-react";
import { getMatchStatsPdfData } from "@/app/(protected)/basket/actions";

// Icône « Statistiques » d'un match du calendrier (affichée seulement si des
// statistiques ont été saisies dans TeamStats). Au clic : relit la saisie,
// génère le PDF « Statistiques des joueuses » dans le navigateur et l'affiche.
export default function MatchStatsPdfButton({ matchId }) {
  const [open, setOpen] = useState(false);
  const [pdf, setPdf] = useState(null); // { url, fileName }
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  // Libère l'URL du PDF à la fermeture / au démontage.
  useEffect(() => {
    return () => {
      if (pdf?.url) URL.revokeObjectURL(pdf.url);
    };
  }, [pdf]);

  function openPdf() {
    setOpen(true);
    if (pdf) return;
    setError("");
    startTransition(async () => {
      try {
        const data = await getMatchStatsPdfData(matchId);
        const { buildStatsPdf } = await import("@/lib/statsPdf");
        const { blob, fileName } = await buildStatsPdf(data);
        setPdf({ url: URL.createObjectURL(blob), fileName });
      } catch (err) {
        setError(err?.message || "Impossible de générer le PDF.");
      }
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={openPdf}
        title="Statistiques du match (PDF)"
        aria-label="Statistiques du match"
        className="shrink-0 rounded-lg border border-amber-300 bg-amber-50 p-1.5 text-amber-600 hover:bg-amber-100"
      >
        <BarChart3 size={16} />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex flex-col bg-ink/60 p-2 sm:p-6">
          <div className="mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-card bg-white shadow-lg">
            <div className="flex items-center justify-between gap-2 border-b border-ink/10 px-4 py-2">
              <p className="font-display text-sm uppercase tracking-tight text-navy">Statistiques du match</p>
              <div className="flex items-center gap-2">
                {pdf && (
                  <a
                    href={pdf.url}
                    download={pdf.fileName}
                    className="inline-flex items-center gap-1 rounded-full bg-navy px-3 py-1 text-xs font-semibold text-white hover:bg-navy/90"
                  >
                    <Download size={14} /> Télécharger
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Fermer"
                  className="rounded-full p-1 text-ink/50 hover:bg-sand hover:text-ink"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 bg-sand">
              {isPending && !pdf && (
                <div className="flex h-full items-center justify-center gap-2 text-sm text-ink/60">
                  <Loader2 size={18} className="animate-spin" /> Génération du PDF…
                </div>
              )}
              {error && (
                <div className="flex h-full items-center justify-center p-6 text-center text-sm text-cardinal">
                  {error}
                </div>
              )}
              {pdf && (
                <>
                  <iframe src={pdf.url} title="Statistiques du match" className="hidden h-full w-full sm:block" />
                  {/* Les navigateurs mobiles n'affichent pas un PDF dans une iframe : on l'ouvre à part. */}
                  <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-ink/70 sm:hidden">
                    <p>Le PDF est prêt.</p>
                    <a
                      href={pdf.url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-full bg-navy px-4 py-2 text-xs font-semibold text-white"
                    >
                      Ouvrir le PDF
                    </a>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
