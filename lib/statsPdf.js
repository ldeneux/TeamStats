// Génération du PDF « Statistiques des joueuses » d'un match, dans le navigateur.
// Même mise en page que l'export de TeamStats (page 1 : score, scores par période,
// meilleures performances, tableau du match complet ; puis une page par période).
// Fonctions de dessin uniquement : les données sont préparées côté serveur par
// getMatchStatsPdfData (app/(protected)/basket/actions.js).

const NAVY = [11, 27, 58];
const AMBER = [245, 158, 11];
const AMBER_D = [217, 119, 6];
const LIGHT = [241, 245, 249];
const MUTED = [100, 116, 139];
const TEXT = [30, 41, 59];

const LEGEND =
  "PTS : points | 2PTS / 3PTS / LF : réussis sur tentés | TIR % : réussite aux tirs à 2 et 3 points | REB O / D : rebonds offensifs / défensifs | AST : passes décisives | INT : interceptions | BP : balles perdues | CT : contres | CTS : contres subis | FT : fautes commises (techniques, antisportives et disqualifiantes comprises) | FS : fautes subies | ÉVAL : évaluation = (points + rebonds + passes décisives + interceptions + contres + fautes subies) - (tirs et lancers francs manqués + balles perdues + fautes commises + contres subis) | Temps : temps de jeu";

const n = (v) => Number(v) || 0;

export const EMPTY_STATS = {
  points: 0, pts2Made: 0, pts2Att: 0, pts3Made: 0, pts3Att: 0, ftMade: 0, ftAtt: 0,
  rebOff: 0, rebDef: 0, assists: 0, steals: 0, turnovers: 0, blocks: 0, blocksAgainst: 0,
  fouls: 0, foulsDrawn: 0, secs: 0,
};

// Évaluation = (pts + reb + passes + interceptions + contres + fautes subies)
//            - (tirs et LF manqués + balles perdues + fautes + contres subis)
export function evaluation(s) {
  const missed = n(s.pts2Att) - n(s.pts2Made) + (n(s.pts3Att) - n(s.pts3Made)) + (n(s.ftAtt) - n(s.ftMade));
  return (
    n(s.points) + n(s.rebOff) + n(s.rebDef) + n(s.assists) + n(s.steals) + n(s.blocks) + n(s.foulsDrawn) -
    (missed + n(s.turnovers) + n(s.fouls) + n(s.blocksAgainst))
  );
}

const mmss = (secs) => {
  const t = Math.max(0, Math.round(n(secs)));
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};
const pct = (made, att) => (att > 0 ? `${Math.round((made * 100) / att)}%` : "-");
const slug = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function periodLabel(p, periodCount) {
  if (p > periodCount) return `OT${p - periodCount}`;
  return periodCount === 4 ? `Q${p}` : `P${p}`;
}

// Prénom seul (avec initiale(s) du nom si une autre joueuse partage le même prénom).
function shortName(player, pool) {
  const parts = player.name.trim().split(/\s+/);
  const first = parts[0] || player.name;
  const last = parts.slice(1).join(" ");
  if (!last) return first;
  const homonyms = pool.filter(
    (p) => p.id !== player.id && (p.name.trim().split(/\s+/)[0] || p.name).toUpperCase() === first.toUpperCase()
  );
  if (homonyms.length === 0) return first;
  const myLast = last.toUpperCase();
  const others = homonyms.map((p) => p.name.trim().split(/\s+/).slice(1).join(" ").toUpperCase());
  let len = 1;
  while (len < myLast.length && others.some((o) => o.slice(0, len) === myLast.slice(0, len))) len++;
  return `${first} ${myLast.slice(0, len)}.`;
}

async function loadLogo() {
  try {
    const res = await fetch("/logo-stats.png");
    const blob = await res.blob();
    return await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error("logo"));
      r.readAsDataURL(blob);
    });
  } catch {
    return null; // PDF généré sans logo
  }
}

// data = {
//   ours, theirs, weAreHome, scoreHome, scoreAway (côté « nous » / « eux » déjà orientés ci-dessous),
//   scoreUs, scoreThem, matchDate (YYYY-MM-DD), periodCount, matchType ("OFFICIEL" | "AMICAL"),
//   clubName, scoreByPeriod: { [p]: { us, them } },
//   players: [{ id, number, name, from, total: {...stats}, periods: { [p]: {...stats} } }]
// }
export async function buildStatsPdf(data) {
  const { jsPDF } = await import("jspdf");
  const atMod = await import("jspdf-autotable");
  // Selon le bundler, la fonction est sur .default, .default.default ou .autoTable.
  const autoTable = [atMod.default, atMod.default?.default, atMod.autoTable].find((f) => typeof f === "function");
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const M = 12;
  const logo = await loadLogo();

  const players = [...data.players].sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));
  const maxPeriod = Math.max(
    data.periodCount,
    ...Object.keys(data.scoreByPeriod || {}).map(Number),
    ...players.flatMap((p) => Object.keys(p.periods || {}).map(Number)),
    0
  );
  const periodsShown = Array.from({ length: maxPeriod }, (_, i) => i + 1);
  const statsOf = (p, per) => (per === "ALL" ? p.total : p.periods?.[per] || EMPTY_STATS);

  const ours = data.ours || "Notre équipe";
  const theirs = data.theirs || "Adversaire";
  const leftName = data.weAreHome ? ours : theirs;
  const rightName = data.weAreHome ? theirs : ours;
  const leftScore = data.weAreHome ? data.scoreUs : data.scoreThem;
  const rightScore = data.weAreHome ? data.scoreThem : data.scoreUs;
  const dateLabel = data.matchDate
    ? new Date(data.matchDate + "T12:00:00").toLocaleDateString("fr-FR", {
        weekday: "long", day: "numeric", month: "long", year: "numeric",
      })
    : "";

  // ---- Bandeau d'en-tête
  const BAND_H = 19;
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageW, BAND_H, "F");
  doc.setFillColor(...AMBER);
  doc.rect(0, BAND_H, pageW, 1, "F");
  let textX = M;
  if (logo) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(M, 2.5, 14, 14, 2, 2, "F");
    doc.addImage(logo, "PNG", M + 0.7, 3.2, 12.6, 12.6);
    textX = M + 18;
  }
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text("Statistiques des joueuses", textX, 9.2);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(191, 219, 254);
  doc.text(
    `${dateLabel ? dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1) + "   |   " : ""}Match ${
      data.matchType === "AMICAL" ? "amical" : "officiel"
    }   |   Vue : Match complet`,
    textX, 14.6
  );
  doc.setTextColor(...AMBER);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(data.clubName || "OLYMPIC SATHONAY", pageW - M, 11.5, { align: "right" });

  // ---- Score
  const nameW = pageW / 2 - 26 - M;
  const scoreMidY = 31;
  const lineH = 4.6;
  doc.setFontSize(11);
  doc.setTextColor(...NAVY);
  const leftLines = doc.splitTextToSize(leftName, nameW).slice(0, 2);
  const rightLines = doc.splitTextToSize(rightName, nameW).slice(0, 2);
  const drawLines = (lines, x, align) =>
    lines.forEach((ln, i) =>
      doc.text(ln, x, scoreMidY + 1.4 - ((lines.length - 1) * lineH) / 2 + i * lineH, { align })
    );
  drawLines(leftLines, pageW / 2 - 26, "right");
  drawLines(rightLines, pageW / 2 + 26, "left");
  doc.setFontSize(22);
  doc.setTextColor(...AMBER_D);
  doc.text(`${leftScore}  -  ${rightScore}`, pageW / 2, scoreMidY + 3.2, { align: "center" });

  // ---- Score par période
  const periodScore = (side, p) => {
    const s = data.scoreByPeriod?.[p];
    return s ? String(s[side]) : "-";
  };
  autoTable(doc, {
    startY: 40,
    margin: { left: M, right: pageW - M - 150, top: 24, bottom: 16 },
    head: [["", ...periodsShown.map((p) => periodLabel(p, data.periodCount)), "Total"]],
    body: [
      [ours, ...periodsShown.map((p) => periodScore("us", p)), String(data.scoreUs)],
      [theirs, ...periodsShown.map((p) => periodScore("them", p)), String(data.scoreThem)],
    ],
    theme: "grid",
    styles: { font: "helvetica", fontSize: 8.5, cellPadding: 1.8, textColor: TEXT, halign: "center", lineColor: [226, 232, 240] },
    headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold" },
    columnStyles: { 0: { halign: "left", fontStyle: "bold", cellWidth: 72 } },
    didParseCell: (d) => {
      if (d.section === "body" && d.column.index === periodsShown.length + 1) {
        d.cell.styles.fontStyle = "bold";
        d.cell.styles.fillColor = [254, 243, 199];
      }
    },
  });
  const periodsBottom = doc.lastAutoTable.finalY;

  // ---- Meilleures performances
  const withStats = players.map((p) => ({ p, st: statsOf(p, "ALL") }));
  const best = (label, value) => {
    const top = [...withStats].sort((a, b) => value(b.st) - value(a.st))[0];
    return top && value(top.st) > 0 ? `${label} : ${shortName(top.p, players)} (${value(top.st)})` : `${label} : -`;
  };
  const cardX = M + 156;
  const cardW = pageW - M - cardX;
  const cardY = 40;
  doc.setFillColor(...LIGHT);
  doc.roundedRect(cardX, cardY, cardW, 29, 3, 3, "F");
  doc.setFillColor(...AMBER);
  doc.rect(cardX, cardY, 1.6, 29, "F");
  doc.setTextColor(...NAVY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Meilleures performances", cardX + 6, cardY + 6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...TEXT);
  doc.text(best("Points", (s) => s.points), cardX + 6, cardY + 11.5);
  doc.text(best("Rebonds", (s) => s.rebOff + s.rebDef), cardX + 6, cardY + 16.3);
  doc.text(best("Passes décisives", (s) => s.assists), cardX + 6, cardY + 21.1);
  doc.text(best("Évaluation", (s) => evaluation(s)), cardX + 6, cardY + 25.9);

  // ---- Tableau principal
  const head = [["#", "Joueuse", "PTS", "2PTS", "3PTS", "LF", "TIR %", "REB O", "REB D", "REB", "AST", "INT", "BP", "CT", "CTS", "FT", "FS", "ÉVAL", "Temps"]];
  const rowOf = (p, st) => [
    `#${p.number}`,
    `${shortName(p, players)}${p.from ? ` (${p.from})` : ""}`,
    String(st.points), `${st.pts2Made}/${st.pts2Att}`, `${st.pts3Made}/${st.pts3Att}`, `${st.ftMade}/${st.ftAtt}`,
    pct(st.pts2Made + st.pts3Made, st.pts2Att + st.pts3Att),
    String(st.rebOff), String(st.rebDef), String(st.rebOff + st.rebDef),
    String(st.assists), String(st.steals), String(st.turnovers), String(st.blocks), String(st.blocksAgainst),
    String(st.fouls), String(st.foulsDrawn), String(evaluation(st)), mmss(st.secs),
  ];
  const totalRow = (rows) => {
    const sum = (f) => rows.reduce((t, x) => t + f(x.st), 0);
    return [
      "", "ÉQUIPE", String(sum((s) => s.points)),
      `${sum((s) => s.pts2Made)}/${sum((s) => s.pts2Att)}`, `${sum((s) => s.pts3Made)}/${sum((s) => s.pts3Att)}`,
      `${sum((s) => s.ftMade)}/${sum((s) => s.ftAtt)}`,
      pct(sum((s) => s.pts2Made + s.pts3Made), sum((s) => s.pts2Att + s.pts3Att)),
      String(sum((s) => s.rebOff)), String(sum((s) => s.rebDef)), String(sum((s) => s.rebOff + s.rebDef)),
      String(sum((s) => s.assists)), String(sum((s) => s.steals)), String(sum((s) => s.turnovers)),
      String(sum((s) => s.blocks)), String(sum((s) => s.blocksAgainst)),
      String(sum((s) => s.fouls)), String(sum((s) => s.foulsDrawn)),
      String(sum((s) => evaluation(s))), mmss(sum((s) => s.secs)),
    ];
  };
  const mainStartY = Math.max(periodsBottom, cardY + 29) + 5;
  const rowsCount = withStats.length + 2;
  const rowH = Math.min(10.5, (pageH - 18 - mainStartY) / rowsCount);
  const padV = Math.max(1, (rowH - 3.7) / 2);
  const tableStyles = {
    styles: { font: "helvetica", fontSize: 9, cellPadding: { top: padV, bottom: padV, left: 1.2, right: 1.2 }, textColor: TEXT, halign: "center", lineColor: [226, 232, 240] },
    headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: LIGHT },
    footStyles: { fillColor: [254, 243, 199], textColor: NAVY, fontStyle: "bold" },
    columnStyles: {
      0: { fontStyle: "bold", textColor: AMBER_D, cellWidth: 14 },
      1: { halign: "left", fontStyle: "bold", cellWidth: 46 },
      2: { fontStyle: "bold" },
      17: { fontStyle: "bold", textColor: [5, 150, 105] },
    },
    theme: "grid",
  };
  autoTable(doc, {
    ...tableStyles,
    startY: mainStartY,
    margin: { left: M, right: M, top: 24, bottom: 16 },
    head,
    body: withStats.map(({ p, st }) => rowOf(p, st)),
    foot: [totalRow(withStats)],
    showFoot: "lastPage",
  });

  // ---- Détail période par période
  const hasPeriodData = players.some((p) => Object.keys(p.periods || {}).length > 0);
  if (hasPeriodData && periodsShown.length > 1) {
    periodsShown.forEach((per) => {
      const rows = players.map((p) => ({ p, st: statsOf(p, per) }));
      const sc = data.scoreByPeriod?.[per];
      doc.addPage();
      doc.setFillColor(...NAVY);
      doc.roundedRect(M, 24, pageW - 2 * M, 10, 2, 2, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text(`Détail - ${periodLabel(per, data.periodCount)}`, M + 5, 30.7);
      doc.setTextColor(...AMBER);
      doc.text(sc ? `${ours} ${sc.us} - ${sc.them} ${theirs}` : "", pageW - M - 5, 30.7, { align: "right" });
      autoTable(doc, {
        ...tableStyles,
        startY: 38,
        margin: { left: M, right: M, top: 24, bottom: 16 },
        head,
        body: rows.map(({ p, st }) => rowOf(p, st)),
        foot: [totalRow(rows)],
        showFoot: "lastPage",
      });
    });
  }

  // ---- Légende + en-têtes fins + pieds de page
  const lastY = doc.lastAutoTable.finalY;
  doc.setTextColor(...MUTED);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(doc.splitTextToSize(LEGEND, pageW - 2 * M), M, Math.min(lastY + 8, pageH - 22));

  const pages = doc.getNumberOfPages();
  const generated = new Date().toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    if (i > 1) {
      doc.setFillColor(...NAVY);
      doc.rect(0, 0, pageW, 14, "F");
      doc.setFillColor(...AMBER);
      doc.rect(0, 14, pageW, 0.9, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text("Statistiques des joueuses", M, 9);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(191, 219, 254);
      doc.text(`${leftName} ${leftScore} - ${rightScore} ${rightName}`, pageW - M, 9, { align: "right" });
    }
    doc.setDrawColor(226, 232, 240);
    doc.line(M, pageH - 11, pageW - M, pageH - 11);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text("TeamStats - Olympic Sathonay", M, pageH - 6.5);
    doc.text(`Document généré le ${generated}`, pageW / 2, pageH - 6.5, { align: "center" });
    doc.text(`Page ${i} / ${pages}`, pageW - M, pageH - 6.5, { align: "right" });
  }

  const fileName = `Stats-${slug(ours)}-vs-${slug(theirs)}-${data.matchDate || "match"}-Match-complet.pdf`;
  return { blob: doc.output("blob"), fileName };
}
