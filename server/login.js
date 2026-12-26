// Connexion à /stats : un cookie signé avec le mot de passe. Changer le mot de passe déconnecte tout le monde.
const DAYS = 30;
const encoder = new TextEncoder();

async function sign(text, password){
  const key = await crypto.subtle.importKey("raw", encoder.encode(password.trim()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(text)));
}
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");

// Compare des signatures plutôt que les textes : la durée ne révèle rien sur le mot de passe.
async function same(a, b, password){
  return crypto.subtle.timingSafeEqual(await sign(a, password), await sign(b, password));
}
export const samePassword = (given, password) => same(given, password.trim(), password);

export async function loggedIn(request, password){
  const [, expires, signature] = /(?:^|; )stats=(\d+)\.([0-9a-f]{64})(?:;|$)/.exec(request.headers.get("Cookie") ?? "") ?? [];
  return Number(expires) > Date.now() && same(signature, hex(await sign("stats " + expires, password)), password);
}

function back(request, cookie, age){
  return new Response(null, { status: 303, headers: {
    Location: new URL("/stats", request.url).href,
    "Set-Cookie": `stats=${cookie}; Path=/stats; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`
  } });
}
export async function login(request, password){
  const expires = Date.now() + DAYS * 864e5;
  return back(request, expires + "." + hex(await sign("stats " + expires, password)), DAYS * 86400);
}
export const logout = request => back(request, "", 0);
