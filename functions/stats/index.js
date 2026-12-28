// Page de statistiques privée, protégée par la variable STATS_PASSWORD.
import { readStats, run } from "../../server/db.js";
import { loggedIn, login, samePassword } from "../../server/login.js";
import { statsPage } from "../../server/stats-page.js";

export async function onRequestGet({ request, env }){
  if(!env.STATS_PASSWORD) return statsPage("no_password");
  if(!await loggedIn(request, env.STATS_PASSWORD)) return statsPage("login");
  if(!env.DB) return statsPage("no_database");
  let data;
  try{ data = await readStats(env.DB) }
  catch(error){ console.error("stats:", error.message); return statsPage("database_error", { status: 503 }) }
  return data.answers ? statsPage("ready", { data }) : statsPage("empty");
}

export async function onRequestPost({ request, env }){
  if(!env.STATS_PASSWORD) return statsPage("no_password");
  const since = Math.floor(Date.now() / 1000) - 600;
  if(env.DB) try{
    const [{ results: [{ tries }] }] = await run(env.DB, ["SELECT count(*) AS tries FROM wrong_passwords WHERE at > ?", since]);
    if(tries >= 20) return statsPage("login", { status: 429, error: "Trop d'essais ratés. Réessaie dans 10 minutes." });
  }catch(error){ console.error("stats:", error.message) }
  let password;
  try{ password = (await request.formData()).get("password") }catch{}
  if(!await samePassword(String(password ?? "").trim(), env.STATS_PASSWORD)){
    if(env.DB) await run(env.DB, ["DELETE FROM wrong_passwords WHERE at <= ?", since],
      ["INSERT INTO wrong_passwords VALUES (?)", since + 600]).catch(error => console.error("stats:", error.message));
    return statsPage("login", { status: 401, error: "Ce n'est pas le bon mot de passe." });
  }
  return login(request, env.STATS_PASSWORD);
}
