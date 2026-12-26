// Admin vault. Pages are encrypted to a public key, so adding one needs no password.
// The matching private key is stored encrypted under the admin password.
// Runs in the browser and in Node 20+.
const S = globalThis.crypto.subtle, rnd = n => crypto.getRandomValues(new Uint8Array(n)), te = new TextEncoder();
const ITER = 1000000, RSA = {name: 'RSA-OAEP', hash: 'SHA-256'};
export const b64 = b => { b = new Uint8Array(b); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const un = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function kek(pw, salt, iter) {
  const k = await S.importKey('raw', te.encode(pw.normalize('NFKC').trim()), 'PBKDF2', false, ['deriveKey']);
  return S.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter}, k, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}
async function wrap(pkcs8, pub, pw) {
  const salt = rnd(16), iv = rnd(12);
  const priv = await S.encrypt({name: 'AES-GCM', iv}, await kek(pw, salt, ITER), pkcs8);
  const v = {v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), priv: b64(priv), pub};
  await unlock(v, pw); // prove it opens before handing it over
  return v;
}
const unwrap = async (v, pw) => S.decrypt({name: 'AES-GCM', iv: un(v.iv)}, await kek(pw, un(v.salt), v.iter), un(v.priv));

export async function createVault(pw) {
  const k = await S.generateKey({...RSA, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1])}, true, ['encrypt', 'decrypt']);
  return wrap(await S.exportKey('pkcs8', k.privateKey), b64(await S.exportKey('spki', k.publicKey)), pw);
}
export const changePassword = async (v, oldPw, newPw) => wrap(await unwrap(v, oldPw), v.pub, newPw);
export const unlock = async (v, pw) => S.importKey('pkcs8', await unwrap(v, pw), RSA, false, ['decrypt']);

export async function seal(pub, id, meta, body) {
  const k = await S.generateKey({name: 'AES-GCM', length: 256}, true, ['encrypt']);
  const p = await S.importKey('spki', un(pub), RSA, false, ['encrypt']);
  const mi = rnd(12), bi = rnd(12), enc = (iv, tag, d) => S.encrypt({name: 'AES-GCM', iv, additionalData: te.encode(id + tag)}, k, d);
  return {
    head: {v: 1, key: b64(await S.encrypt(RSA, p, await S.exportKey('raw', k))), mi: b64(mi), meta: b64(await enc(mi, ':meta', te.encode(JSON.stringify(meta)))), bi: b64(bi)},
    body: new Uint8Array(await enc(bi, ':body', body)),
  };
}
async function open(priv, h, id, iv, tag, d) {
  const k = await S.importKey('raw', await S.decrypt(RSA, priv, un(h.key)), 'AES-GCM', false, ['decrypt']);
  return S.decrypt({name: 'AES-GCM', iv: un(iv), additionalData: te.encode(id + tag)}, k, d);
}
export const openMeta = async (priv, h, id) => JSON.parse(new TextDecoder().decode(await open(priv, h, id, h.mi, ':meta', un(h.meta))));
export const openBody = (priv, h, id, buf) => open(priv, h, id, h.bi, ':body', buf);
