// Parle au worker qui prépare les manches (worker.js).
let worker, calls, count = 0;

export function closeTrack(){
  worker?.terminate(); // libère aussi la mémoire du morceau précédent
  worker = null;
}
function ask(message, onProgress){
  const id = ++count;
  return new Promise((resolve, reject) => {
    calls.set(id, { resolve, reject, onProgress });
    worker.postMessage({ ...message, id });
  });
}

// Demande une manche : { wav, 320k, 128k, 64k }, chacune en [gauche, droite].
export const makeRound = onProgress => ask({ round: true }, onProgress);

// Ouvre un fichier du joueur, ou un morceau du site par son nom, et prépare sa première manche.
export async function openTrack(track, onProgress){
  closeTrack();
  const waiting = calls = new Map();
  worker = new Worker("/static/js/worker.js");
  worker.onmessage = ({ data: { id, progress, clips, error } }) => {
    const call = waiting.get(id);
    if(progress !== undefined) return call.onProgress?.(progress);
    waiting.delete(id);
    error ? call.reject(new Error(error)) : call.resolve(clips);
  };
  // worker introuvable, ou arrêté par le navigateur
  worker.onerror = () => { for(const call of waiting.values()) call.reject(new Error("worker")); waiting.clear() };
  // un morceau du site se télécharge puis se découpe d'un coup ; un fichier s'ouvre d'un coup puis se calcule
  if(typeof track === "string"){
    await ask({ sample: track }, onProgress);
    return makeRound();
  }
  await ask({ open: track });
  return makeRound(onProgress);
}
