// Page de résultats, image à partager, et envoi des réponses au serveur de statistiques.
import { $, formatQ, icon, show } from "./page.js";

// Adresse écrite sur l'image de score et dans le message partagé.
const SITE = "goldenearsonly.fr";
// Seul lien avec Render : quelques octets par réponse. Le jeu marche aussi sans.
const API = ["localhost", "127.0.0.1"].includes(location.hostname) ? "" : "https://goldenearsonly.onrender.com";

let latest = null; // dernier envoi, avec la moyenne des joueurs en réponse

// Envoie toute la partie à chaque fois : une réponse perdue en route repart avec la suivante.
export function report(game){
  // texte simple : le navigateur n'a pas à demander d'abord la permission au serveur
  latest = fetch(API + "/api/answers", { method: "POST", keepalive: true, body: JSON.stringify(game) })
    .then(response => response.ok ? response.json() : null).catch(() => null);
}

const dareFor = (score, total) => score === total ? "Can you match that?" : "Do you have a better ear?";
const color = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// image 4:5, lisible dans une conversation comme dans une story
async function drawCard(picks, score, rank){
  const total = picks.length, logo = new Image(); logo.src = "/static/alink-share.webp";
  await Promise.all([logo.decode(), document.fonts.load("40px HaasBlack"), document.fonts.load("40px Haas")]);
  const canvas = document.createElement("canvas"), c = canvas.getContext("2d");
  canvas.width = 1080; canvas.height = 1350;
  const ink = color("--ink"), sun = color("--sun");
  const box = (x, y, w, h, r, fill, line) => { c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = fill; c.fill(); if(line){ c.lineWidth = line; c.strokeStyle = ink; c.stroke() } };
  const write = (words, y, size, fill = ink, width = 860) => {
    c.font = `${size}px HaasBlack`;
    const w = c.measureText(words).width;
    if(w > width) c.font = `${size * width / w}px HaasBlack`;
    c.fillStyle = fill; c.fillText(words, 534, y);
  };
  c.textAlign = "center";
  c.fillStyle = color("--blue"); c.fillRect(0, 0, 1080, 1350);
  box(74, 74, 960, 1230, 56, ink);
  box(54, 54, 960, 1230, 56, sun, 10);
  write("Audiophile or Impostor?", 172, 72);
  write(`${score}/${total}`, 500, 340);
  write(rank, 600, 84);
  // une pastille par round, comme pendant la partie
  picks.forEach((pick, i) => {
    const x = 534 + (i - (total - 1) / 2) * 104, good = pick === "wav";
    c.beginPath(); c.arc(x, 690, 40, 0, 7); c.fillStyle = color(good ? "--good" : "--bad"); c.fill();
    c.lineWidth = 7; c.strokeStyle = ink; c.stroke();
    c.beginPath();
    if(good){ c.moveTo(x - 17, 691); c.lineTo(x - 5, 704); c.lineTo(x + 18, 677) }
    else { c.moveTo(x - 13, 677); c.lineTo(x + 13, 703); c.moveTo(x + 13, 677); c.lineTo(x - 13, 703) }
    c.lineWidth = 9; c.strokeStyle = "#fff"; c.stroke();
  });
  const h = 300, w = h * logo.width / logo.height;
  c.drawImage(logo, 534 - w / 2, 756, w, h);
  write(dareFor(score, total), 1130, 64);
  box(104, 1160, 860, 96, 24, ink);
  write(SITE, 1228, 56, sun);
  return new Promise(done => canvas.toBlob(done, "image/png"));
}

export function showResults(picks){
  const total = picks.length, score = picks.filter(pick => pick === "wav").length;
  const rank = score >= 4 ? "Audiophile" : score >= 2 ? "Suspicious" : "Impostor";
  $("score").textContent = `${score}/${total}`;
  $("rank").textContent = rank;
  $("comment").textContent = score >= 4 ? "You really do hear the difference." : score >= 2 ? "Not bad, but some of that could be luck." : "Guessing at random does about as well.";
  $("rate").textContent = Math.round(100 * score / total) + "%";
  $("rounds").innerHTML = picks.map((pick, i) => {
    const ok = pick === "wav";
    return `<li class="${ok ? "ok" : "ko"}"><span>Round ${i + 1}</span><span class="tag">${icon(ok, 18)}${ok ? "Found the WAV" : "Picked " + formatQ(pick)}</span></li>`;
  }).join("");
  $("card").alt = `Score card: ${score} out of ${total}`;
  // la moyenne n'apparaît que si le serveur répond
  latest?.then(data => {
    if(!data?.total_rounds) return;
    $("average").textContent = Math.round(100 * data.total_score / data.total_rounds) + "%";
    $("players").hidden = false;
  });
  show("results");

  const text = `I got ${score}/${total} on "Audiophile or Impostor?" ${dareFor(score, total)} https://${SITE}`;
  // dessinée d'avance : le menu de partage doit s'ouvrir juste après le clic
  let file = null;
  const drawing = drawCard(picks, score, rank).then(blob => { file = new File([blob], "golden-ears-score.png", { type: "image/png" }) }).catch(error => console.error(error));
  async function copy(){
    try{ await navigator.clipboard.writeText(text); return true }catch{ return false }
  }
  $("share").onclick = async () => {
    if(!file) await drawing;
    const phone = matchMedia("(pointer:coarse)").matches;
    const data = file && navigator.canShare?.({ files: [file] }) ? { files: [file], text } : { text };
    if(phone && navigator.share){
      try{ return await navigator.share(data) }
      catch(error){ if(error.name === "AbortError") return }
    }
    // ordinateur, ou navigateur sans menu de partage : image affichée et téléchargée, message copié
    const copied = await copy();
    if(file){
      const url = $("card").src || URL.createObjectURL(file);
      $("card").src = url; $("card").hidden = false;
      if(!phone) Object.assign(document.createElement("a"), { href: url, download: file.name }).click();
    }
    $("shared").textContent = [file && (phone ? "Press and hold the image to save it." : "Image downloaded."), copied ? "Message and link copied." : text].filter(Boolean).join(" ");
  };
}
