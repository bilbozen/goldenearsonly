// Copie unique des anciens résultats de Neon vers D1. À supprimer une fois la copie vérifiée.
// James lance QUERY dans Neon et colle ici le résultat : aucune adresse ni mot de passe de base ne circule.
import { QUALITIES, ROUNDS, run } from "../../server/db.js";
import { loggedIn } from "../../server/login.js";
import { layout, statsPage } from "../../server/stats-page.js";

const QUERY = `SELECT json_build_object(
  'games', (SELECT coalesce(json_agg(json_build_array(id, track, extract(epoch FROM started_at)::bigint)), '[]') FROM games),
  'answers', (SELECT coalesce(json_agg(json_build_array(game_id, round, picked, extract(epoch FROM answered_at)::bigint)), '[]') FROM answers)
)::text AS copie;`;

const form = (message = "", status = 200) => layout(`
  <p class="lead">Copier les résultats de Neon</p>
  ${message}
  <section class="panel">
    <h2>1. Dans Neon</h2>
    <p class="note">Ouvre SQL Editor, colle cette requête et lance-la. Puis copie tout le résultat, une seule case qui commence par {"games".</p>
    <textarea id="query" rows="6" readonly>${QUERY}</textarea>
    <button type="button" onclick="navigator.clipboard.writeText(document.getElementById('query').value);this.textContent='Copié'">Copier la requête</button>
  </section>
  <form class="panel" method="post" action="/stats/import">
    <h2><label for="data">2. Ici</label></h2>
    <p class="note">Colle le résultat. Tu peux recommencer sans risque : rien n'est compté deux fois.</p>
    <textarea id="data" name="data" rows="6" required></textarea>
    <button class="primary raised">Copier dans Cloudflare</button>
  </form>
  <style>textarea{width:100%;margin:12px 0;padding:10px;border:var(--line);border-radius:var(--radius);font:.8rem/1.4 monospace}</style>`, { status });

const failed = (text, status) => form(`<p class="error" role="alert">${text}</p>`, status);

async function guard({ request, env }){
  if(!env.STATS_PASSWORD) return statsPage("no_password");
  if(!await loggedIn(request, env.STATS_PASSWORD)) return Response.redirect(new URL("/stats", request.url), 303);
  if(!env.DB) return statsPage("no_database");
}

// Accepte la case copiée telle quelle, ou un export CSV où les guillemets sont doublés.
function parse(text){
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  const { games, answers } = JSON.parse(json.startsWith('{""') ? json.replaceAll('""', '"') : json);
  const id = value => typeof value === "string" && /^[\w-]{1,40}$/.test(value), date = value => Number.isInteger(value) && value > 0;
  if(!games.every(([key, track, at]) => id(key) && (track === null || typeof track === "string") && date(at))
    || !answers.every(([key, round, picked, at]) => id(key) && round >= 1 && round <= ROUNDS && QUALITIES.includes(picked) && date(at))) throw new Error("format");
  return { games, answers };
}

export const onRequestGet = async context => await guard(context) ?? form();

export async function onRequestPost(context){
  const refused = await guard(context);
  if(refused) return refused;
  let data;
  try{ data = parse(String((await context.request.formData()).get("data"))) }
  catch{ return failed("Ce texte est incomplet ou ne vient pas de la requête. Rien n'a été copié : recopie la case entière.", 400) }
  const { games, answers } = data, db = context.env.DB;
  const insert = (table, rows, columns) => Array.from({ length: Math.ceil(rows.length / 1000) }, (_, i) =>
    [`INSERT OR IGNORE INTO ${table} SELECT ${columns} FROM json_each(?)`, JSON.stringify(rows.slice(i * 1000, i * 1000 + 1000))]);
  const field = n => Array.from({ length: n }, (_, i) => `value ->> ${i}`).join(", ");
  try{
    const results = await run(db, ...insert("games", games, field(3)), ...insert("answers", answers, field(4)),
      ["SELECT count(*) AS n FROM games WHERE id IN (SELECT value ->> 0 FROM json_each(?))", JSON.stringify(games)],
      ["SELECT count(*) AS n FROM answers a JOIN json_each(?) j ON a.game_id = j.value ->> 0 AND a.round = j.value ->> 1", JSON.stringify(answers)]);
    const [found, kept] = results.slice(-2).map(result => result.results[0].n);
    const complete = found === games.length && kept === answers.length;
    return form(`<p class="rules" role="status"><strong>${complete ? "Copie complète." : "Copie incomplète."}</strong>
    Dans Cloudflare : ${found} parties sur ${games.length} et ${kept} réponses sur ${answers.length}. <a href="/stats" style="color:inherit">Voir les statistiques</a></p>`);
  }catch(error){
    console.error("import:", error.message);
    return failed("La base n'a pas répondu. Rien n'a été copié : réessaie dans une minute.", 503);
  }
}
