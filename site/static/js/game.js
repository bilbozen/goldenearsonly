// La partie : écoute des quatre versions, réponse, manche suivante.
import { $, formatQ, icon, show } from "./page.js";
import { makeRound } from "./audio.js";
import { report, showResults } from "./results.js";

const TOTAL=5, L="ABCD", MIN_LISTEN=5; // secondes à écouter par lettre avant de répondre
let gain, amp, ctx, bufs=[], src, sel=0, playing=false, t0=0, pos=0, answered=false, busy=true, active=false;
// versions : qualité de chaque lettre ; picks : qualités choisies ; next : manche suivante, en préparation
// heard : secondes d'écoute de chaque lettre ; missing : lettres pas encore assez écoutées
let heard=[0,0,0,0], missing=L;
let game, versions=[], picks=[], verdictText="", next=null;
// iPhone : sans ce réglage, le mode silencieux coupe le son du jeu (iOS 16.4 et plus)
if(navigator.audioSession) navigator.audioSession.type="playback";

// Les quatre cases sont là dès le chargement, inactives, pour garder leur place.
function buildPads(ready){
  $("pads").innerHTML="";
  [...L].forEach((l,i)=>{const b=document.createElement("button"); b.className="raised"; b.innerHTML=`<span>${l}</span><i class="heard"></i>`; b.disabled=!ready; b.onclick=()=>select(i); $("pads").append(b)});
}
const now=()=>playing?(ctx.currentTime-t0)%bufs[sel].duration:pos;
const listened=i=>heard[i]+(playing&&sel===i?ctx.currentTime-t0-pos:0);
const label=(el,text,key)=>el.innerHTML=`${text} <span class="keys">(${key})</span>`;
function playIcon(){
  const text=playing?"Pause":"Play";
  $("play").setAttribute("aria-label",text); $("play").title=text+" (space)";
  $("play").querySelector("path").setAttribute("d",playing?"M6 4h4v16H6zM14 4h4v16h-4z":"M7 4v16l13-8z");
}
// encadré au-dessus des lettres : ce qu'on entend, puis quoi faire
const help=(strong,text)=>$("help").firstElementChild.innerHTML=`<strong>${strong}</strong> ${text}`;
const EACH="One clip, four qualities.";
const RULE=`Hear each letter for ${MIN_LISTEN} seconds to unlock your answer.`;
try{ $("vol").value=localStorage.getItem("vol")??0.8 }catch(e){ $("vol").value=0.8 }
$("vol").oninput=()=>{ if(gain) gain.gain.value=$("vol").value; try{localStorage.setItem("vol",$("vol").value)}catch(e){} };
function updatePads(){
  [...$("pads").children].forEach((b,j)=>{
    const isCurrent=sel===j;
    b.classList.toggle("on",isCurrent);
    b.setAttribute("aria-pressed",String(isCurrent));
  });
  if(answered){
    $("msg").textContent=verdictText;
    help(`Now playing ${L[sel]}: ${formatQ(versions[sel])}.`,"Tap the other letters to hear the difference.");
  }
}
// La réponse se débloque quand chaque lettre a été écoutée MIN_LISTEN secondes,
// en une ou plusieurs fois : on peut passer d'une lettre à l'autre sans rien perdre.
function updateGo(){
  $("go").disabled=missing!=="";
  if(missing) $("go").textContent=`Listen to ${[...missing].join(", ")} first`;
  else label($("go"),`Lock in ${L[sel]} as the WAV`,"enter");
}
function trackListening(){
  if(busy||answered) return;
  const needed=Math.min(MIN_LISTEN,bufs[0].duration), pads=[...$("pads").children];
  pads.forEach((b,i)=>b.style.setProperty("--heard",Math.min(1,listened(i)/needed)));
  const left=[...L].filter((_,i)=>listened(i)<needed).join("");
  if(left===missing) return;
  missing=left; updateGo();
  pads.forEach((b,i)=>{ if(!left.includes(L[i])) b.setAttribute("aria-label",`${L[i]}, heard`) });
  if(!left) help("You've heard all four.","Keep comparing, or lock in the one you think is the WAV.");
}
// fondu de 15 ms : pas de "clic" au changement de version
function stop(){
  if(playing){heard[sel]=listened(sel); pos=now(); amp.gain.setTargetAtTime(0,ctx.currentTime,0.004); src.stop(ctx.currentTime+0.02); playing=false}
  playIcon();
}
function start(){
  ctx.resume(); src=ctx.createBufferSource(); src.buffer=bufs[sel]; src.loop=true;
  if(!gain){gain=ctx.createGain(); gain.gain.value=$("vol").value; gain.connect(ctx.destination)}
  amp=ctx.createGain(); amp.gain.setValueAtTime(0,ctx.currentTime); amp.gain.linearRampToValueAtTime(1,ctx.currentTime+0.015);
  src.connect(amp).connect(gain);
  src.start(0,pos); t0=ctx.currentTime-pos; playing=true; playIcon();
}
// iOS coupe le son quand on quitte la page : au retour, le bouton doit réafficher « Play »
addEventListener("visibilitychange",()=>{ if(!document.hidden&&playing&&ctx.state!=="running") stop() });
function select(i){
  if(busy) return;
  stop(); sel=i; start();
  updatePads();
  if(answered) return;
  help(`You're hearing version ${L[i]}.`,missing?RULE:"Every other letter plays the same clip in a different quality.");
  updateGo();
}
function draw(){
  if(!active) return;
  trackListening();
  const c=$("wave").getContext("2d"), b=bufs[0];
  c.clearRect(0,0,600,70);
  if(b){
    const d=b.getChannelData(0), step=Math.floor(d.length/150), p=now()/b.duration;
    for(let x=0;x<150;x++){
      let m=0; for(let k=x*step;k<(x+1)*step;k+=64) m=Math.max(m,Math.abs(d[k]));
      c.fillStyle=x/150<p?"#4a76ab":"#1e1e1c"; c.fillRect(x*4,35-m*34,3,Math.max(2,m*68));
    }
  }
  $("time").textContent=b?`0:${String(Math.floor(now())).padStart(2,"0")} / 0:${String(Math.round(b.duration)).padStart(2,"0")}`:"0:00";
  const second=String(Math.floor(now()));
  if(b&&$("wave").getAttribute("aria-valuenow")!==second) $("wave").setAttribute("aria-valuenow",second);
  requestAnimationFrame(draw);
}
function dots(){
  $("dots").innerHTML=Array.from({length:TOTAL},(_,i)=>{
    const known=i<picks.length, ok=picks[i]==="wav", current=!answered&&i===picks.length;
    const state=known?(ok?"found":"missed"):current?"current":"to play";
    return `<li class="${known?(ok?"good":"bad"):current?"now":""}" role="img" aria-label="Round ${i+1}: ${state}">${known?icon(ok):i+1}</li>`;
  }).join("");
}
// Mélange les quatre versions ; le son ne quitte pas l'appareil.
function shuffle(clips){
  const list=Object.entries(clips);
  for(let i=list.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [list[i],list[j]]=[list[j],list[i]] }
  return list;
}
// Une manche en préparation. L'avancement n'est affiché que si le joueur l'attend.
function prepare(){
  const job={value:0,visible:false};
  job.show=()=>{ if(job.visible) $("bar").value=job.value };
  job.promise=makeRound(value=>{ job.value=value; job.show() });
  job.promise.catch(()=>{}); // l'erreur est traitée quand le joueur arrive à cette manche
  return job;
}
function interrupted(){
  stop(); busy=true;
  $("bar").hidden=$("go").hidden=$("pads").hidden=$("help").hidden=document.querySelector(".player").hidden=document.querySelector(".scrub").hidden=true;
  $("title").textContent="Game interrupted"; $("msg").textContent="Start again with a new track."; $("again").hidden=false;
}
async function load(ready){
  busy=true; stop(); pos=0; bufs=[]; answered=false; verdictText=""; heard=[0,0,0,0]; missing=L;
  help(EACH,RULE); buildPads(false); dots();
  $("play").disabled=true; updateGo(); $("go").classList.remove("next");
  const mine=game;
  try{
    if(!ready){
      const job=next; next=null;
      $("title").textContent="Loading…"; $("msg").textContent="Preparing your track.";
      job.visible=true; job.show(); $("bar").hidden=false;
      ready=await job.promise.catch(()=>makeRound()); // un seul nouvel essai
    }
    if(game!==mine) return;
    const list=shuffle(ready);
    ctx=ctx||new AudioContext({sampleRate:44100});
    versions=list.map(([quality])=>quality);
    bufs=list.map(([,channels])=>{
      const buffer=ctx.createBuffer(2,channels[0].length,44100);
      channels.forEach((channel,i)=>buffer.copyToChannel(channel,i));
      return buffer;
    });
    $("bar").hidden=true; buildPads(true);
    $("title").textContent=`Round ${picks.length+1} of ${TOTAL}`;
    $("msg").textContent="Which letter is the WAV?";
    $("play").disabled=false; busy=false; dots();
    // pendant l'écoute, prépare la manche suivante, et elle seule : chacune prend 17 Mo de mémoire
    if(picks.length+1<TOTAL) next=prepare();
  }catch(error){ console.error(error); if(game===mine) interrupted() }
}
function answer(){
  if(busy) return;
  if(answered) return picks.length<TOTAL?load():finish();
  if($("go").disabled) return;
  const chosen=sel, pick=versions[chosen], correct=pick==="wav";
  answered=true; picks.push(pick); report({...game,picks}); dots();
  verdictText=correct?"You found the WAV.":`You picked ${formatQ(pick)}. The WAV was ${L[versions.indexOf("wav")]}.`;
  [...$("pads").children].forEach((b,i)=>{
    const q=versions[i];
    b.innerHTML=`${q==="wav"?icon(true):i===chosen?icon(false):""}<span>${L[i]}</span><small>${formatQ(q)}</small>`;
    b.removeAttribute("aria-label");
    b.className="raised revealed "+(q==="wav"?"good":i===chosen?"bad":"");
  });
  $("title").textContent=correct?"Golden ears":"Impostor!";
  updatePads();
  label($("go"),picks.length<TOTAL?"Next round":"See my results","enter");
  $("go").insertAdjacentHTML("beforeend",' <span aria-hidden="true">→</span>');
  $("go").classList.add("next");
}
function finish(){ quitGame(); showResults(picks) }

// `sample` : nom du morceau du site, ou null pour celui du joueur, dont rien n'est envoyé
export function newGame(sample,first){
  const id=Array.from(crypto.getRandomValues(new Uint8Array(12)),byte=>byte.toString(16).padStart(2,"0")).join("");
  game={id,track:sample}; picks=[]; next=null; active=true;
  report({...game,picks}); show("game"); draw(); load(first);
}
export function quitGame(){
  stop(); active=false; busy=true; game=null; bufs=[]; next=null;
}
$("go").onclick=answer;
$("play").onclick=()=>{ if(!busy) playing?stop():start() };
function seek(to){ if(busy) return; const was=playing, d=bufs[0].duration; stop(); pos=(to%d+d)%d; if(was) start() }
$("wave").onclick=e=>{ if(!busy) seek(e.offsetX/e.target.clientWidth*bufs[0].duration) };
$("wave").onkeydown=e=>{
  const by={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1}[e.key];
  if(by&&!busy){ e.preventDefault(); seek(now()+by) }
};
addEventListener("keydown",e=>{
  if(!active||e.repeat||e.ctrlKey||e.metaKey) return;
  // Entrée et espace gardent leur rôle normal sur « New track »
  if((e.key==="Enter"||e.key===" ")&&e.target.closest?.("#again")) return;
  // Entrée sur une case atteinte au clavier la choisit ; une seconde fois, elle valide
  const pad=[...$("pads").children].indexOf(e.target);
  if(e.key==="Enter"&&pad>=0&&!e.target.classList.contains("on")){ e.preventDefault(); select(pad); return }
  const i="abcd".indexOf(e.key.toLowerCase()), n="1234".indexOf(e.key), k=i>=0?i:n;
  if(k>=0&&bufs.length) select(k);
  else if(e.key===" "){e.preventDefault(); $("play").click()}
  else if(e.key==="Enter"){e.preventDefault(); $("go").click()}
});
