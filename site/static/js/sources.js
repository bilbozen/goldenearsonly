// Lit un extrait d'un fichier WAV, AIFF ou FLAC sans charger le fichier entier en mémoire.
// openAudio(blob) donne { rate, frames, read(first, count) }, read donne [gauche, droite] en Float32Array.

const readBytes = async (blob, start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer());
const text4 = (view, at) => String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at, 4));
const unreadable = () => new Error("unreadable");

async function openAudio(blob){
  const head = await readBytes(blob, 0, 12);
  if(head.length < 12) throw unreadable();
  const view = new DataView(head.buffer), id = text4(view, 0), type = text4(view, 8);
  let source;
  if((id === "RIFF" || id === "RF64" || id === "BW64") && type === "WAVE") source = await openWav(blob);
  else if(id === "FORM" && (type === "AIFF" || type === "AIFC")) source = await openAiff(blob, type === "AIFC");
  else source = await openFlac(blob);
  // 8 à 384 kHz : au-delà, c'est un en-tête abîmé
  if(!(source.frames > 0) || !(source.rate >= 8000 && source.rate <= 384000)) throw unreadable();
  return source;
}

// Parcourt les blocs d'un fichier RIFF ou AIFF sans lire leur contenu.
async function* chunks(blob, little){
  for(let at = 12; at + 8 <= blob.size;){
    const view = new DataView((await readBytes(blob, at, at + 8)).buffer);
    const size = view.getUint32(4, little);
    yield { id: text4(view, 0), start: at + 8, size };
    at += 8 + size + size % 2;
  }
}

async function openWav(blob){
  let format, bigSize;
  for await(const { id, start, size } of chunks(blob, true)){
    if(id === "ds64"){
      const view = new DataView((await readBytes(blob, start, start + 16)).buffer);
      bigSize = Number(view.getBigUint64(8, true));
    }else if(id === "fmt "){
      const view = new DataView((await readBytes(blob, start, start + Math.min(size, 40))).buffer);
      let tag = view.getUint16(0, true);
      if(tag === 0xFFFE && view.byteLength >= 26) tag = view.getUint16(24, true);
      if(tag !== 1 && tag !== 3) throw unreadable(); // seuls le PCM entier et flottant sont lus
      format = { float: tag === 3, channels: view.getUint16(2, true), rate: view.getUint32(4, true), block: view.getUint16(12, true) };
    }else if(id === "data"){
      if(!format) throw unreadable();
      // taille absente ou inconnue : le son va jusqu'à la fin du fichier
      const length = size === 0xFFFFFFFF ? bigSize || Infinity : size || Infinity;
      return openPcm(blob, { ...format, start, length, little: true, unsigned8: true });
    }
  }
  throw unreadable();
}

async function openAiff(blob, compressed){
  let format, sound;
  for await(const { id, start, size } of chunks(blob, false)){
    if(id === "COMM"){
      const view = new DataView((await readBytes(blob, start, start + Math.min(size, 22))).buffer);
      const channels = view.getUint16(0), bytes = Math.ceil(view.getUint16(6) / 8);
      // fréquence écrite en flottant 80 bits
      const rate = view.getUint32(10) * 2 ** ((view.getUint16(8) & 0x7FFF) - 16383 - 31);
      const codec = compressed ? text4(view, 18).toLowerCase() : "none";
      if(!["none", "twos", "sowt", "fl32", "fl64", "in24", "in32"].includes(codec)) throw unreadable();
      format = { channels, rate, block: channels * bytes, float: codec.startsWith("fl"), little: codec === "sowt" };
    }else if(id === "SSND"){
      const offset = new DataView((await readBytes(blob, start, start + 4)).buffer).getUint32(0);
      sound = { start: start + 8 + offset, length: size - 8 - offset };
    }
    if(format && sound) return openPcm(blob, { ...format, ...sound });
  }
  throw unreadable();
}

function openPcm(blob, { start, length, channels, rate, block, float, little = false, unsigned8 = false }){
  const bytes = block / channels;
  if(!(float ? [4, 8] : [1, 2, 3, 4]).includes(bytes)) throw unreadable();
  const get = float
    ? bytes === 4 ? (v, at) => v.getFloat32(at, little) : (v, at) => v.getFloat64(at, little)
    : bytes === 1 ? unsigned8 ? (v, at) => (v.getUint8(at) - 128) / 128 : (v, at) => v.getInt8(at) / 128
    : bytes === 2 ? (v, at) => v.getInt16(at, little) / 0x8000
    : bytes === 3 ? little
      ? (v, at) => (v.getInt8(at + 2) * 65536 + v.getUint16(at, true)) / 0x800000
      : (v, at) => (v.getInt8(at) * 65536 + v.getUint16(at + 1)) / 0x800000
    : (v, at) => v.getInt32(at, little) / 0x80000000;
  return {
    rate, frames: Math.floor(Math.min(length, blob.size - start) / block),
    async read(first, count){
      const data = await readBytes(blob, start + first * block, start + (first + count) * block);
      const view = new DataView(data.buffer), right = channels > 1 ? bytes : 0;
      const out = [new Float32Array(count), new Float32Array(count)];
      for(let i = 0, at = 0; i < count && at + block <= data.length; i++, at += block){
        out[0][i] = get(view, at);
        out[1][i] = get(view, at + right);
      }
      return out;
    }
  };
}

// ---- FLAC : https://www.rfc-editor.org/rfc/rfc9639 ----

const CRC16 = Uint16Array.from({ length: 256 }, (_, i) => {
  let c = i << 8;
  for(let k = 0; k < 8; k++) c = c & 0x8000 ? c << 1 ^ 0x8005 : c << 1;
  return c;
});
const FIXED = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]];
const SIZES = [0, 192, 576, 1152, 2304, 4608, 0, 0, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768];
const CHUNK = 1 << 18;

class Bits {
  constructor(data, at){ this.data = data; this.pos = at * 8; this.end = data.length * 8 }
  // 32 bits à partir de la position ; les derniers (pos % 8) sont à zéro
  word(){
    const d = this.data, i = this.pos >>> 3;
    return (d[i] << 24 | d[i + 1] << 16 | d[i + 2] << 8 | d[i + 3]) << (this.pos & 7);
  }
  get(n){
    if(n > 24) return this.get(n - 24) * 0x1000000 + this.get(24);
    if(!n) return 0;
    const value = this.word() >>> 32 - n;
    this.pos += n;
    if(this.pos > this.end) throw new RangeError("end");
    return value;
  }
  signed(n){ const v = this.get(n); return v >= 2 ** (n - 1) ? v - 2 ** n : v }
  unary(){
    for(let zeros = 0;;){
      const w = this.word(), valid = 32 - (this.pos & 7);
      if(this.pos >= this.end) throw new RangeError("end");
      if(w){ const n = Math.clz32(w); this.pos += n + 1; return zeros + n }
      zeros += valid; this.pos += valid;
    }
  }
}

function residual(bits, out, order, size){
  const wide = bits.get(2), parts = 2 ** bits.get(4), param = wide ? 5 : 4;
  if(wide > 1 || size % parts || size / parts < order) throw unreadable();
  for(let part = 0, i = order; part < parts; part++){
    const end = size / parts * (part + 1), k = bits.get(param);
    if(k === 2 ** param - 1){
      const n = bits.get(5);
      while(i < end) out[i++] = n ? bits.signed(n) : 0;
    }else while(i < end){
      const v = bits.unary() * 2 ** k + bits.get(k);
      out[i++] = v % 2 ? -(v + 1) / 2 : v / 2;
    }
  }
}

function subframe(bits, size, depth){
  if(bits.get(1)) throw unreadable();
  const type = bits.get(6), wasted = bits.get(1) ? bits.unary() + 1 : 0;
  const out = new Float64Array(size); // entiers exacts jusqu'à 2^53
  depth -= wasted;
  if(depth < 1) throw unreadable();
  if(type === 0) out.fill(bits.signed(depth));
  else if(type === 1) for(let i = 0; i < size; i++) out[i] = bits.signed(depth);
  else {
    const fixed = type >= 8 && type <= 12, order = fixed ? type - 8 : type - 31;
    if(!fixed && type < 32 || order > size) throw unreadable();
    for(let i = 0; i < order; i++) out[i] = bits.signed(depth);
    let coefs = FIXED[order], scale = 1;
    if(!fixed){
      const precision = bits.get(4) + 1, shift = bits.signed(5);
      if(precision === 16 || shift < 0) throw unreadable();
      scale = 2 ** shift;
      coefs = Array.from({ length: order }, () => bits.signed(precision));
    }
    residual(bits, out, order, size);
    for(let i = order; i < size; i++){
      let sum = 0;
      for(let j = 0; j < order; j++) sum += coefs[j] * out[i - 1 - j];
      out[i] += Math.floor(sum / scale);
    }
  }
  if(wasted) for(let i = 0; i < size; i++) out[i] *= 2 ** wasted;
  return out;
}

// Décode la trame qui commence à `at`. RangeError si les données s'arrêtent avant sa fin.
function flacFrame(data, at, info){
  const bits = new Bits(data, at);
  if(bits.get(15) !== 0x7FFC) throw unreadable();
  const variable = bits.get(1), sizeCode = bits.get(4), rateCode = bits.get(4), layout = bits.get(4), depthCode = bits.get(3);
  if(!sizeCode || rateCode === 15 || layout > 10 || depthCode === 3 || bits.get(1)) throw unreadable();
  // numéro codé comme en UTF-8
  let number = bits.get(8), extra = Math.max(0, Math.clz32(~(number << 24)) - 1);
  if(number >= 0x80 && !extra) throw unreadable();
  if(extra) number &= 0x3F >> extra;
  while(extra--){
    const byte = bits.get(8);
    if(byte >> 6 !== 2) throw unreadable();
    number = number * 64 + (byte & 0x3F);
  }
  const size = sizeCode === 6 ? bits.get(8) + 1 : sizeCode === 7 ? bits.get(16) + 1 : SIZES[sizeCode];
  if(rateCode >= 12) bits.get(rateCode === 12 ? 8 : 16);
  bits.get(8); // CRC de l'en-tête : celui de la trame entière suffit
  const depth = [info.depth, 8, 12, 0, 16, 20, 24, 32][depthCode], channels = layout < 8 ? layout + 1 : 2;
  if(channels !== info.channels || depth !== info.depth) throw unreadable();
  const pcm = [];
  for(let c = 0; c < channels; c++){
    const side = layout === 8 && c === 1 || layout === 9 && c === 0 || layout === 10 && c === 1;
    pcm.push(subframe(bits, size, depth + side));
  }
  bits.pos = Math.ceil(bits.pos / 8) * 8;
  const end = bits.pos / 8, expected = bits.get(16);
  let crc = 0;
  for(let i = at; i < end; i++) crc = (crc << 8 ^ CRC16[crc >> 8 ^ data[i]]) & 0xFFFF;
  if(crc !== expected) throw unreadable();
  const [a, b = a] = pcm;
  if(layout >= 8) for(let i = 0; i < size; i++){
    if(layout === 8) b[i] = a[i] - b[i];
    else if(layout === 9) a[i] += b[i];
    else { const right = a[i] - Math.floor(b[i] / 2); a[i] = right + b[i]; b[i] = right }
  }
  return { first: variable ? number : number * info.block, size, left: a, right: b, end: end + 2 };
}

async function openFlac(blob){
  let at = 0;
  const tag = await readBytes(blob, 0, 10);
  // certains logiciels ajoutent une étiquette ID3 avant le FLAC
  if(tag[0] === 0x49 && tag[1] === 0x44 && tag[2] === 0x33) at = 10 + (tag[6] << 21 | tag[7] << 14 | tag[8] << 7 | tag[9]);
  const mark = await readBytes(blob, at, at + 4);
  if(String.fromCharCode(...mark) !== "fLaC") throw unreadable();
  at += 4;
  let info;
  for(let last = false; !last;){
    const head = await readBytes(blob, at, at + 4);
    if(head.length < 4) throw unreadable();
    const size = head[1] << 16 | head[2] << 8 | head[3];
    last = head[0] >= 128;
    if((head[0] & 127) === 0){
      const bits = new Bits(await readBytes(blob, at + 4, at + 22), 0);
      bits.get(16);
      const block = bits.get(16);
      bits.get(48);
      info = { block, rate: bits.get(20), channels: bits.get(3) + 1, depth: bits.get(5) + 1, frames: bits.get(36) };
    }
    at += 4 + size;
  }
  if(!info) throw unreadable();
  const audio = at;

  // Trames qui se suivent à partir d'un octet quelconque du fichier.
  async function* framesFrom(offset){
    let start = offset, data = await readBytes(blob, start, start + CHUNK), i = 0;
    while(start + i < blob.size){
      const whole = start + data.length >= blob.size;
      let frame = null;
      // une trame commence par 0xFFF8 ou 0xFFF9
      for(; i < data.length - 1; i++){
        if(data[i] !== 0xFF || data[i + 1] >> 1 !== 0x7C) continue;
        try{ frame = flacFrame(data, i, info); break }
        catch(error){
          if(!(error instanceof RangeError) || whole) continue;
          if(i > 0 || data.length < 8 * CHUNK) break; // trame coupée : lire la suite
        }
      }
      if(frame){
        yield { ...frame, start: start + i };
        i = frame.end;
        continue;
      }
      if(whole) return;
      const length = i === 0 ? data.length * 2 : CHUNK;
      start += i; i = 0;
      data = await readBytes(blob, start, start + length);
    }
  }
  async function firstFrame(offset){ for await(const frame of framesFrom(offset)) return frame }

  if(!info.frames) // durée non écrite dans le fichier : elle se lit sur la dernière trame
    for await(const frame of framesFrom(Math.max(audio, blob.size - 4 * CHUNK))) info.frames = frame.first + frame.size;

  return {
    rate: info.rate, frames: info.frames,
    async read(first, count){
      const out = [new Float32Array(count), new Float32Array(count)], scale = 2 ** (info.depth - 1);
      // recherche par dichotomie de l'endroit du fichier où commence l'extrait
      let low = audio, high = blob.size;
      while(high - low > CHUNK){
        const middle = Math.floor((low + high) / 2), frame = await firstFrame(middle);
        if(frame && frame.first <= first) low = frame.start; else high = middle;
      }
      for await(const { first: position, size, left, right } of framesFrom(low)){
        const shift = position - first;
        if(shift >= count) break;
        for(let i = Math.max(0, -shift); i < size && shift + i < count; i++){
          out[0][shift + i] = left[i] / scale;
          out[1][shift + i] = right[i] / scale;
        }
      }
      return out;
    }
  };
}
