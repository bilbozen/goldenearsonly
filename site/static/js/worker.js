// Prépare les manches sur l'appareil du joueur, hors du fil principal pour que la page reste fluide.
// Reçoit { open } (un fichier) ou { sample } (un morceau du site), puis { round: numéro }.
// le décodeur exige que Worker existe, même sans s'en servir : il manque ici sur les iPhone d'avant iOS 15.5
self.Worker ??= class {};
importScripts("sources.js", "vendor/WasmMediaEncoder.min.js", "vendor/mpg123-decoder.min.js");

const RATE = 44100, SECONDS = 12;
const BITRATES = [320, 128, 64];
// LAME baisse le volume à 95 % aux petits débits : on le remet au niveau du WAV pour un test équitable.
const GAIN = { 320: 1, 128: 1 / 0.95, 64: 1 / 0.95 };
// Retard ajouté par l'encodage (576) et le décodage (529) MP3 : sans correction, les versions seraient décalées.
const DELAY = 1105;

const { MPEGDecoder } = self["mpg123-decoder"];
let encoder;
const lame = () => encoder ??= WasmMediaEncoder.createEncoder("audio/mpeg", new URL("vendor/lame.wasm", self.location).href);

async function encodeMp3(pcm, bitrate){
  const mp3 = await lame();
  mp3.configure({ sampleRate: RATE, channels: 2, bitrate, outputSampleRate: RATE });
  // copies : la mémoire rendue par LAME est réutilisée à l'appel suivant
  const start = mp3.encode(pcm).slice(), end = mp3.finalize().slice();
  const data = new Uint8Array(start.length + end.length);
  data.set(start); data.set(end, start.length);
  return data;
}

async function decodeMp3(data, bitrate, length){
  const decoder = new MPEGDecoder({ enableGapless: false });
  await decoder.ready;
  const { channelData } = decoder.decode(data);
  decoder.free();
  return channelData.map(channel => {
    const out = new Float32Array(length), gain = GAIN[bitrate];
    out.set(channel.subarray(DELAY, DELAY + length));
    // comme un fichier 16 bits : ce qui dépasse le maximum est écrêté
    for(let i = 0; i < length; i++) out[i] = Math.max(-1, Math.min(1, out[i] * gain));
    return out;
  });
}

const gcd = (a, b) => b ? gcd(b, a % b) : a;
function bessel(x){
  let sum = 1;
  for(let k = 1, term = 1; term > sum * 1e-12; k++) sum += term *= (x / (2 * k)) ** 2;
  return sum;
}

// Extrait ramené à 44,1 kHz par un filtre sinus cardinal (fenêtre de Kaiser, repliement sous -90 dB).
// Le rééchantillonnage des navigateurs est trop grossier pour un test d'écoute.
async function readClip(source, first, length){
  if(source.rate === RATE) return source.read(first, length);
  const common = gcd(source.rate, RATE), up = RATE / common, down = source.rate / common;
  const ratio = Math.max(1, source.rate / RATE), half = Math.ceil(48 * ratio);
  const cutoff = Math.min(source.rate, RATE) * 0.48 / source.rate, taps = 2 * half;
  const filters = new Float32Array(up * taps);
  for(let phase = 0; phase < up; phase++) for(let k = 0; k < taps; k++){
    const x = k - half + 1 - phase / up, w = x / half, angle = 2 * Math.PI * cutoff * x;
    if(Math.abs(w) < 1) filters[phase * taps + k] = 2 * cutoff * (x ? Math.sin(angle) / angle : 1) * bessel(9 * Math.sqrt(1 - w * w)) / bessel(9);
  }
  // un peu de son avant et après l'extrait, pour que le filtre ne parte pas du silence
  const from = Math.max(0, first - half), to = Math.min(source.frames, first + Math.ceil(length * down / up) + half);
  const pcm = await source.read(from, to - from);
  return pcm.map(channel => {
    const input = new Float32Array(channel.length + 2 * taps);
    input.set(channel, taps);
    const out = new Float32Array(length), origin = first - from + taps - half + 1;
    for(let n = 0; n < length; n++){
      const at = origin + Math.floor(n * down / up), row = n * down % up * taps;
      let sum = 0;
      for(let k = 0; k < taps; k++) sum += input[at + k] * filters[row + k];
      out[n] = sum;
    }
    return out;
  });
}

let versions; // versions(position de 0 à 1) donne { wav, 320k, 128k, 64k }
let progress; // progress(0 à 100) tient la page au courant de la demande en cours

async function openFile(file){
  const source = await openAudio(file);
  lame().catch(() => {}); // chargé dès l'ouverture ; un échec ressort à la première manche
  const length = Math.min(SECONDS * RATE, Math.floor(source.frames * RATE / source.rate));
  if(!length) throw unreadable();
  versions = async position => {
    const wav = await readClip(source, Math.floor(position * Math.max(0, source.frames - SECONDS * source.rate)), length);
    const clips = { wav };
    for(const [i, bitrate] of BITRATES.entries()){
      clips[bitrate + "k"] = await decodeMp3(await encodeMp3(wav, bitrate), bitrate, length);
      progress(Math.round(100 * (i + 1) / BITRATES.length));
    }
    return clips;
  };
}

// Morceau du site : déjà encodé, tout se télécharge une seule fois puis chaque manche se découpe.
async function openSample(name){
  const paths = ["sample_audio/" + name, ...BITRATES.map(bitrate => `sample_mp3/${name.replace(/\.wav$/, "")}/${bitrate}k.mp3`)];
  const responses = await Promise.all(paths.map(path => fetch(new URL("../" + path.split("/").map(encodeURIComponent).join("/"), self.location))));
  if(responses.some(response => !response.ok)) throw new Error("network");
  // sans taille annoncée par l'hébergeur, l'avancement se compte en fichiers terminés
  const sizes = responses.map(response => Number(response.headers.get("Content-Length")));
  const expected = sizes.every(Boolean) ? sizes.reduce((sum, size) => sum + size) : 0;
  let received = 0, finished = 0;
  const [wav, ...mp3s] = await Promise.all(responses.map(async response => {
    const reader = response.body.getReader(), parts = [];
    for(let part; !(part = await reader.read()).done;){
      parts.push(part.value);
      received += part.value.length;
      if(expected) progress(Math.min(99, Math.round(100 * received / expected)));
    }
    if(!expected) progress(Math.min(99, Math.round(100 * ++finished / responses.length)));
    return new Blob(parts);
  }));
  const source = await openAudio(wav), total = Math.floor(source.frames * RATE / source.rate);
  const full = { wav: await readClip(source, 0, total) };
  for(const [i, bitrate] of BITRATES.entries())
    full[bitrate + "k"] = await decodeMp3(new Uint8Array(await mp3s[i].arrayBuffer()), bitrate, total);
  const length = Math.min(SECONDS * RATE, total);
  versions = async position => {
    const first = Math.floor(position * (total - length));
    return Object.fromEntries(Object.entries(full).map(([q, pcm]) => [q, pcm.map(channel => channel.slice(first, first + length))]));
  };
}

// Une demande à la fois, dans l'ordre d'arrivée.
let queue = Promise.resolve();
onmessage = ({ data }) => {
  queue = queue.then(async () => {
    progress = value => postMessage({ id: data.id, progress: value });
    try{
      if(data.open) await openFile(data.open);
      else if(data.sample) await openSample(data.sample);
      else {
        const clips = await versions(Math.random());
        return postMessage({ id: data.id, clips }, Object.values(clips).flat().map(channel => channel.buffer));
      }
      postMessage({ id: data.id });
    }catch(error){
      console.error(error);
      postMessage({ id: data.id, error: error.message });
    }
  });
};
