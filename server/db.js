// Base D1 : parties et réponses. À relier au projet Cloudflare Pages sous le nom DB.
// Les tables se créent toutes seules à la première utilisation.

export const ROUNDS = 5;
export const QUALITIES = ["wav", "320k", "128k", "64k"];

const SCHEMA = [
  // track : morceau proposé par le site, vide si le joueur a pris le sien ; dates en secondes depuis 1970
  `CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, track TEXT, started_at INTEGER NOT NULL) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS answers (
    game_id TEXT NOT NULL, round INTEGER NOT NULL, picked TEXT NOT NULL, answered_at INTEGER NOT NULL,
    PRIMARY KEY (game_id, round)
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS totals (id INTEGER PRIMARY KEY, correct INTEGER NOT NULL, answers INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS wrong_passwords (at INTEGER NOT NULL)`,
  `INSERT OR IGNORE INTO totals VALUES (1, 0, 0)`,
  // la moyenne des joueurs est tenue à jour ici : recompter toutes les réponses à chaque partie épuiserait l'offre gratuite
  `CREATE TRIGGER IF NOT EXISTS count_answer AFTER INSERT ON answers BEGIN
    UPDATE totals SET correct = correct + (NEW.picked = 'wav'), answers = answers + 1 WHERE id = 1;
  END`
];

// Exécute des requêtes d'un bloc : tout passe, ou rien.
export async function run(db, ...queries){
  const batch = () => db.batch(queries.map(([sql, ...values]) => db.prepare(sql).bind(...values)));
  try{ return await batch() }
  catch(error){
    if(!/no such table/.test(error.message)) throw error;
    await db.batch(SCHEMA.map(sql => db.prepare(sql)));
    return batch();
  }
}

const now = () => Math.floor(Date.now() / 1000);

// Enregistre toutes les réponses reçues. OR IGNORE : celles déjà connues ne comptent pas deux fois.
export async function saveGame(db, { id, track, picks }){
  const results = await run(db,
    ["INSERT OR IGNORE INTO games VALUES (?, ?, ?)", id, track, now()],
    ...picks.map((picked, i) => ["INSERT OR IGNORE INTO answers VALUES (?, ?, ?, ?)", id, i + 1, picked, now()]),
    ["SELECT correct AS total_score, answers AS total_rounds FROM totals"]);
  return results.at(-1).results[0];
}

// Chiffres de la page de statistiques. Les jours sont ceux de Paris, y compris les jours sans réponse.
export async function readStats(db){
  const paris = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }); // AAAA-MM-JJ
  const today = Date.parse(paris.format(new Date()));
  const days = new Map(Array.from({ length: 30 }, (_, i) => [new Date(today - (29 - i) * 864e5).toISOString().slice(0, 10), 0]));
  const [summary, qualities, tracks, hours] = (await run(db,
    [`SELECT (SELECT count(*) FROM games) AS games,
      (SELECT count(*) FROM answers WHERE round = ?) AS finished, answers, correct FROM totals`, ROUNDS],
    ["SELECT picked, count(*) AS answers FROM answers GROUP BY picked"],
    [`SELECT g.track, count(*) AS answers, sum(a.picked = 'wav') AS correct
      FROM answers a JOIN games g ON g.id = a.game_id GROUP BY g.track ORDER BY answers DESC, g.track`],
    // SQLite ne connaît pas l'heure de Paris : regroupé par heure ici, puis par jour plus bas
    ["SELECT answered_at / 3600 AS hour, count(*) AS answers FROM answers WHERE answered_at >= ? GROUP BY hour", now() - 31 * 86400]
  )).map(result => result.results);
  for(const { hour, answers } of hours){
    const day = paris.format(new Date(hour * 36e5));
    if(days.has(day)) days.set(day, days.get(day) + answers);
  }
  return {
    ...summary[0], tracks,
    qualities: Object.fromEntries(qualities.map(row => [row.picked, row.answers])),
    days: [...days].map(([day, answers]) => ({ day, answers }))
  };
}
