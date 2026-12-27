/* Peças comuns das salas e dos correios. Tudo que passa por aqui chega cifrado: o Worker só guarda e entrega. */
export const ID = /^[A-Za-z0-9_-]{22}$/;      // 16 bytes em base64url
export const KEY = /^[A-Za-z0-9_-]{43}$/;     // 32 bytes em base64url
export const b64 = b => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const sha256 = async text => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
