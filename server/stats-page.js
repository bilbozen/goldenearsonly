// Page /stats, en français : seul James la lit.
import { QUALITIES } from "./db.js";

const LUCK = 100 / QUALITIES.length;
const escape = text => String(text).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const percent = (part, whole) => whole ? Math.round(100 * part / whole) : 0;
const number = n => n.toLocaleString("fr-FR");
const s = n => n > 1 ? "s" : "";
const plural = (n, word) => `${number(n)} ${word}${s(n)}`;
const shortDay = day => day.slice(8) + "/" + day.slice(5, 7); // AAAA-MM-JJ devient JJ/MM

const table = (heads, rows) => `<details><summary>Voir les chiffres</summary>
    <table><thead><tr>${heads.map(head => `<th>${head}</th>`).join("")}</tr></thead><tbody>
    ${rows.map(row => `<tr>${row.map(cell => `<td>${escape(cell)}</td>`).join("")}</tr>`).join("\n    ")}
    </tbody></table>
  </details>`;

const bar = ({ name, tip, part, whole, other }) => `<li tabindex="0" class="${other ? "other" : ""}" data-tip="${tip}" data-name="${escape(name)}">
      <span class="name"><span>${escape(name)}</span><strong>${percent(part, whole)} %</strong></span>
      <span class="scale"><span class="fill" style="width:${100 * part / whole}%"></span><span class="luck"></span></span>
    </li>`;

function charts({ games, finished, answers, correct, qualities, tracks, days }){
  const peak = Math.max(...days.map(day => day.answers)), top = days.findIndex(day => day.answers === peak);
  const named = tracks.map(track => ({ ...track, name: track.track ? track.track.replace(/\.wav$/, "") : "Fichier du joueur" }));
  return `
  <section class="tiles" aria-label="En résumé">
    <div class="tile main"><strong>${percent(correct, answers)} %</strong><span>de bonnes réponses, contre ${LUCK} % au hasard</span></div>
    <div class="tile"><strong>${number(games)}</strong><span>partie${s(games)} lancée${s(games)}</span></div>
    <div class="tile"><strong>${number(finished)}</strong><span>partie${s(finished)} finie${s(finished)}</span></div>
    <div class="tile"><strong>${number(answers)}</strong><span>réponse${s(answers)}</span></div>
  </section>

  <section class="panel">
    <h2>Ce que les gens prennent pour le WAV</h2>
    <p class="note">Part des réponses. Trait pointillé : le hasard (${LUCK} %).</p>
    <ul class="bars">
    ${QUALITIES.map(quality => bar({
      name: quality === "wav" ? "WAV (bonne réponse)" : "MP3 " + quality, tip: plural(qualities[quality] ?? 0, "réponse"),
      part: qualities[quality] ?? 0, whole: answers, other: quality !== "wav"
    })).join("\n    ")}
    </ul>
    ${table(["Qualité choisie", "Réponses"], QUALITIES.map(quality => [quality, qualities[quality] ?? 0]))}
  </section>

  <section class="panel">
    <h2>Réussite par morceau</h2>
    <p class="note">Part de bonnes réponses, du morceau le plus joué au moins joué. Avec peu de réponses, le chiffre ne veut pas dire grand-chose.</p>
    <ul class="bars">
    ${named.map(track => bar({
      name: track.name, tip: `${plural(track.correct, "bonne")} sur ${plural(track.answers, "réponse")}`,
      part: track.correct, whole: track.answers
    })).join("\n    ")}
    </ul>
    ${table(["Morceau", "Bonnes", "Réponses"], named.map(track => [track.name, track.correct, track.answers]))}
  </section>

  <section class="panel">
    <h2>Réponses par jour</h2>
    <p class="note">${peak ? "Les 30 derniers jours, heure de Paris." : "Aucune réponse ces 30 derniers jours."}</p>
    ${peak ? `<div class="days">
    ${days.map((day, i) => `<div class="day" data-tip="${plural(day.answers, "réponse")}" data-name="${shortDay(day.day)}">${i === top ? `<b>${number(peak)}</b>` : ""}${day.answers ? `<i style="height:${82 * day.answers / peak}%"></i>` : ""}</div>`).join("\n    ")}
    </div>
    <div class="ends"><span>${shortDay(days[0].day)}</span><span>Aujourd'hui</span></div>
    ${table(["Jour", "Réponses"], days.filter(day => day.answers).reverse().map(day => [shortDay(day.day) + "/" + day.day.slice(0, 4), day.answers]))}` : ""}
  </section>`;
}

const loginForm = error => `
  <form class="login lead" method="post" action="/stats">
    <label>Mot de passe
      <input type="password" name="password" autocomplete="current-password" required autofocus${error ? ' aria-describedby="error" aria-invalid="true"' : ""}>
    </label>
    ${error ? `<p id="error" class="error" role="alert">${error}</p>` : ""}
    <button class="primary raised">Voir les statistiques</button>
  </form>`;

const WHERE = "Dans Cloudflare, ouvre le projet, puis <strong>Settings</strong>";
const MESSAGES = {
  no_password: ["Il manque le mot de passe.", `${WHERE} et <strong>Variables and Secrets</strong>. Ajoute <code>STATS_PASSWORD</code> avec le mot de passe de ton choix, puis relance le dernier déploiement.`],
  no_database: ["La base de données n'est pas reliée.", `Aucune réponse n'est gardée pour l'instant. ${WHERE} et <strong>Bindings</strong>. Ajoute ta base D1 sous le nom <code>DB</code>, puis relance le dernier déploiement.`],
  database_error: ["La base de données ne répond pas.", "Recharge la page dans une minute. Si ça continue, la limite gratuite du jour est peut-être atteinte : elle repart à zéro à minuit UTC."],
  empty: ["Aucune réponse pour l'instant.", "La base est bien reliée. Joue une partie, puis recharge cette page."]
};

export function statsPage(state, { status = 200, error, data } = {}){
  const [lead, text] = MESSAGES[state] ?? [];
  const body = state === "ready" ? charts(data) : state === "login" ? loginForm(error)
    : `\n  <p class="lead">${lead}</p>\n  <p class="rules">${text}</p>`;
  return layout(body, { status, logout: !["no_password", "login"].includes(state), tip: state === "ready" });
}

export function layout(body, { status = 200, logout = true, tip = false } = {}){
  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Statistiques</title>
<link rel="icon" href="/static/alink.ico">
<link rel="stylesheet" href="/static/style.css">
<style>${STYLE}</style>
</head>
<body style="--luck:${LUCK}%">
<main>
  <h1>Statistiques</h1>
${body}
${!logout ? "" : '  <form class="logout" method="post" action="/stats/logout"><button class="raised">Se déconnecter</button></form>'}
</main>
${tip ? `<div id="tip" hidden><strong></strong><span></span></div>\n<script>${SCRIPT}</script>` : ""}
</body>
</html>`;
  return new Response(html, { status, headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex"
  } });
}

const STYLE = `
.lead+form,.lead+.btn{margin-top:22px}
form.login{display:grid;gap:14px;text-align:left}
input{font:inherit;width:100%;min-height:48px;margin-top:6px;padding:10px 14px;border:var(--line);border-radius:var(--radius);background:var(--paper);color:var(--ink)}
.error{font-family:var(--black);color:var(--bad)}
code{font-size:.95em;overflow-wrap:anywhere}
.tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:22px 0 0}
.tile,.panel{background:var(--paper);border:var(--line);border-radius:var(--radius)}
.tile{padding:12px 6px}
.tile strong{display:block;font:clamp(1.4rem,6vw,1.9rem)/1.1 var(--black)}
.tile span{display:block;font-size:.875rem;line-height:1.25;margin-top:6px}
.tile.main{grid-column:1/-1;background:var(--ink);color:var(--sun);padding:18px}
.tile.main strong{font-size:clamp(3rem,14vw,4.5rem)}
.tile.main span{font-size:1rem}
.panel{margin-top:18px;padding:16px;text-align:left}
h2{font:1.25rem/1.2 var(--black);margin:0}
.note{font-size:.875rem;margin-top:4px}
.bars{list-style:none;margin:16px 0 0;padding:0;display:grid;gap:12px}
.bars li{outline-offset:4px;border-radius:4px}
.name{display:flex;justify-content:space-between;gap:12px;line-height:1.3;margin-bottom:5px}
.name span{overflow-wrap:anywhere}
.name strong{font:1rem/1.3 var(--black);white-space:nowrap}
/* l'échelle va toujours de 0 à 100 % ; le trait marque le hasard */
.scale{display:block;position:relative;height:18px;border-bottom:1px solid #d9d7c8}
.fill{display:block;height:100%;min-width:2px;background:var(--blue);border-radius:0 4px 4px 0}
.other .fill{background:#8f8d80}
.luck{position:absolute;left:var(--luck);top:-3px;bottom:-3px;border-left:1.5px dashed var(--ink)}
.days{display:flex;gap:2px;height:130px;margin-top:22px;border-bottom:1px solid #8f8d80}
.day{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;outline-offset:0;position:relative}
.day i{display:block;width:100%;max-width:24px;background:var(--blue);border-radius:4px 4px 0 0}
.day b{font:.875rem/1.3 var(--black)}
.ends{display:flex;justify-content:space-between;font-size:.875rem;margin-top:4px}
[data-tip]:hover .fill,.day:hover i{filter:brightness(.85)}
details{margin-top:14px;font-size:.9375rem}
summary{cursor:pointer;padding:6px 0}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{padding:6px 4px;border-top:1px solid #d9d7c8;text-align:right}
th:first-child,td:first-child{text-align:left;overflow-wrap:anywhere}
#tip{position:fixed;z-index:1;pointer-events:none;max-width:min(280px,90vw);padding:6px 10px;border-radius:8px;background:var(--ink);color:#fff;font-size:.875rem;line-height:1.35;text-align:left}
#tip strong{display:block;font-family:var(--black);font-weight:400;color:var(--sun)}
.logout{margin-top:22px}
`;

const SCRIPT = `
const tip=document.getElementById("tip");
function show(mark,x,y){
  tip.firstChild.textContent=mark.dataset.tip;
  tip.lastChild.textContent=mark.dataset.name;
  tip.hidden=false;
  tip.style.left=Math.max(8,Math.min(x+12,innerWidth-tip.offsetWidth-8))+"px";
  tip.style.top=Math.max(8,y-tip.offsetHeight-12)+"px";
}
for(const mark of document.querySelectorAll("[data-tip]")){
  mark.onpointermove=event=>show(mark,event.clientX,event.clientY);
  mark.onfocus=()=>{ const box=mark.getBoundingClientRect(); show(mark,box.left,box.top) };
  mark.onpointerleave=mark.onblur=()=>{ tip.hidden=true };
}
`;
