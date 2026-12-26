// Reçoit une partie : { id, track, picks }, avec toutes les réponses données jusqu'ici, et rend la moyenne des joueurs.
import { QUALITIES, ROUNDS, saveGame } from "../../server/db.js";

const refuse = status => new Response(null, { status });

async function isSample(track, { request, env }){
  const url = new URL("/static/sample_audio/" + encodeURIComponent(track), request.url);
  const response = await env.ASSETS.fetch(url, { method: "HEAD" });
  // pour une adresse inconnue, Cloudflare rend la page d'accueil
  return response.ok && response.headers.get("Content-Type")?.startsWith("audio/");
}

export async function onRequestPost(context){
  const { request, env } = context;
  // réponses venues d'un autre site, ou bien trop longues
  if((request.headers.get("Origin") ?? new URL(request.url).origin) !== new URL(request.url).origin) return refuse(403);
  if(Number(request.headers.get("Content-Length")) > 10000) return refuse(413);
  let game;
  try{ game = await request.json() }catch{ return refuse(400) }
  const { id, track, picks } = game ?? {};
  const valid = typeof id === "string" && /^[0-9a-f]{24}$/.test(id)
    && Array.isArray(picks) && picks.length <= ROUNDS && picks.every(pick => QUALITIES.includes(pick))
    && (track === null || typeof track === "string" && await isSample(track, context));
  if(!valid) return refuse(400);
  if(!env.DB) return refuse(503); // base pas encore reliée : le jeu marche sans
  try{ return Response.json(await saveGame(env.DB, { id, track, picks })) }
  catch(error){ console.error("answers:", error.message); return refuse(503) }
}
