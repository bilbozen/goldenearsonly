// Accueil : choix du morceau, puis chargement jusqu'à ce que la première manche soit prête.
import { $, show } from "./page.js";
import { openTrack, closeTrack } from "./audio.js";
import { newGame, quitGame } from "./game.js";

const form = document.querySelector("form"), file = $("file"), btn = $("start");
const picked = () => form.querySelector("[name=server_file]:checked");
const HINT = $("hint").textContent;
let loading = null; // change à chaque chargement : un chargement abandonné ne lance pas la partie

const fail = text => $("error").textContent = text;
function showFile(){
  const f = file.files[0];
  $("drop").classList.toggle("filled", !!f);
  $("name").textContent = f ? f.name : "Choose a file";
  $("hint").textContent = f ? `${(f.size / 1048576).toFixed(1)} MB. Pick another file` : HINT;
}
function problem(){
  const f = file.files[0];
  if(!f) return picked() ? "" : "Choose your track or pick one of ours to start.";
  return /\.(wav|flac|aiff?)$/i.test(f.name) ? "" : "This format isn't supported. Pick a WAV, FLAC or AIFF file.";
}
file.onchange = () => { showFile(); if(file.files.length && picked()) picked().checked = false; fail(file.files.length ? problem() : "") };
form.querySelectorAll("[name=server_file]").forEach(r => r.onchange = () => { file.value = ""; showFile(); fail("") });
["dragenter", "dragover"].forEach(n => $("drop").addEventListener(n, () => $("drop").classList.add("over")));
["dragleave", "drop"].forEach(n => $("drop").addEventListener(n, () => $("drop").classList.remove("over")));

function ready(){
  loading = null; btn.disabled = false; btn.classList.remove("sending", "checking");
  btn.querySelector(".waves")?.remove();
  $("label").textContent = "Start the test"; $("sending").hidden = true;
}
// deux ondes identiques superposées : la grise en fond, la jaune découpée selon l'avancement
function showWave(){
  const bars = Array.from({ length: 36 }, (_, i) => `<i style="--i:${i};--h:${Math.round(30 + 45 * Math.abs(Math.sin(i * .9)) + 25 * Math.abs(Math.sin(i * 2.3)))}%"></i>`).join("");
  btn.insertAdjacentHTML("afterbegin", `<span class="waves" aria-hidden="true"><span class="wave">${bars}</span><span class="wave done">${bars}</span></span>`);
  btn.classList.add("sending"); $("sending").hidden = false; progress(0);
}
function progress(done){
  btn.style.setProperty("--done", done + "%"); $("sending").setAttribute("aria-valuenow", done);
  $("label").textContent = done + "%";
  btn.classList.toggle("checking", done >= 100);
}
form.onsubmit = async e => {
  e.preventDefault();
  if(loading) return;
  const text = problem(); fail(text);
  if(text) return;
  const mine = loading = {}, own = file.files[0], sample = own ? null : picked().value;
  btn.disabled = true; showWave();
  try{
    const first = await openTrack(own || sample, done => { if(loading === mine) progress(done) });
    if(loading !== mine) return;
    // une étape dans l'historique : la flèche retour ramène ici au lieu de quitter le site
    history.pushState(null, "", "/#game");
    ready(); newGame(sample, first);
  }catch(error){
    if(loading !== mine) return;
    closeTrack(); ready();
    fail(error.message === "unreadable" ? "This file can't be read as audio. Try another one."
      : own ? "This file couldn't be prepared. Try another one."
      : "The track didn't load. Check your network and try again.");
  }
};
addEventListener("popstate", () => { quitGame(); closeTrack(); ready(); history.replaceState(null, "", "/"); show("home") });
// page rechargée pendant une partie : elle n'existait que dans l'onglet
if(location.hash) history.replaceState(null, "", "/");
// état remis à jour si on revient avec la flèche retour
addEventListener("pageshow", () => { if(!loading) ready(); showFile() });
