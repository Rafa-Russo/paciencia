/* Rede, parte 1: utilitários sem estado. Roda no navegador (WebView) e no Node (testes).
   Regra geral do multiplayer: tudo que chega de fora é hostil até passar por um validador daqui.
   Nenhuma função aqui engole erro: ou devolve um valor válido, ou lança NetError. */
(function (root) {
  'use strict';

  /** Erro do multiplayer. `code` diz o que a interface deve mostrar; a mensagem é só para log. */
  class NetError extends Error {
    constructor(code, message) { super(message || code); this.name = 'NetError'; this.code = code; }
  }
  // códigos usados pelo resto do código (a interface traduz para texto)
  const CODES = Object.freeze(['protocol', 'crypto', 'transport', 'timeout', 'cheat', 'desync', 'full', 'closed', 'version', 'user', 'peer-left', 'unsupported']);
  const fail = (code, msg) => { throw new NetError(code, msg); };

  /* ---------- bytes ---------- */
  const isBytes = b => b instanceof Uint8Array;
  function concat(...parts) {
    let n = 0;
    for (const p of parts) { if (!isBytes(p)) fail('protocol', 'concat: não é Uint8Array'); n += p.length; }
    const out = new Uint8Array(n); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8', { fatal: true });   // UTF-8 inválido lança em vez de virar "�"
  const utf8 = s => enc.encode(s);
  function fromUtf8(b) {
    try { return dec.decode(b); } catch (e) { throw new NetError('protocol', 'UTF-8 inválido'); }
  }
  /** Comparação sem atalho (tempo não depende de onde os bytes diferem). */
  function equalBytes(a, b) {
    if (!isBytes(a) || !isBytes(b) || a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
    return d === 0;
  }
  function randomBytes(n) {
    if (!Number.isInteger(n) || n <= 0 || n > 65536) fail('protocol', 'randomBytes: tamanho inválido');
    const b = new Uint8Array(n); root.crypto.getRandomValues(b); return b;
  }

  /* ---------- base64url estrito (sem padding, só o alfabeto URL) ---------- */
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const B64REV = new Int16Array(128).fill(-1);
  for (let i = 0; i < 64; i++) B64REV[B64.charCodeAt(i)] = i;
  function b64u(bytes) {
    if (!isBytes(bytes)) fail('protocol', 'b64u: não é Uint8Array');
    let s = '', i = 0;
    for (; i + 2 < bytes.length; i += 3) {
      const v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      s += B64[v >> 18] + B64[(v >> 12) & 63] + B64[(v >> 6) & 63] + B64[v & 63];
    }
    const r = bytes.length - i;
    if (r === 1) { const v = bytes[i] << 16; s += B64[v >> 18] + B64[(v >> 12) & 63]; }
    else if (r === 2) { const v = (bytes[i] << 16) | (bytes[i + 1] << 8); s += B64[v >> 18] + B64[(v >> 12) & 63] + B64[(v >> 6) & 63]; }
    return s;
  }
  /** Decodifica base64url. Rejeita caracteres fora do alfabeto, tamanho impossível e bits sobrando (forma não canônica). */
  function unb64u(s, maxBytes) {
    if (typeof s !== 'string') fail('protocol', 'base64: não é texto');
    if (s.length % 4 === 1) fail('protocol', 'base64: tamanho inválido');
    const n = Math.floor(s.length * 3 / 4);
    if (maxBytes !== undefined && n > maxBytes) fail('protocol', 'base64: grande demais');
    const out = new Uint8Array(n); let o = 0, acc = 0, bits = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i), v = c < 128 ? B64REV[c] : -1;
      if (v < 0) fail('protocol', 'base64: caractere inválido');
      acc = (acc << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; out[o++] = (acc >> bits) & 255; }
      acc &= (1 << bits) - 1;
    }
    if (acc !== 0) fail('protocol', 'base64: forma não canônica');
    return out;
  }

  /* ---------- validação de mensagens ----------
     Um esquema é uma função (valor) -> valor limpo, que lança NetError('protocol').
     obj() exige exatamente as chaves declaradas: sem chave extra, sem chave faltando, sem protótipo estranho. */
  const V = {
    int(min, max) {
      return (v) => (Number.isInteger(v) && v >= min && v <= max) ? v : fail('protocol', `inteiro fora de [${min},${max}]`);
    },
    bool() { return (v) => (v === true || v === false) ? v : fail('protocol', 'não é booleano'); },
    oneOf(...vals) { return (v) => vals.includes(v) ? v : fail('protocol', 'valor não permitido'); },
    /** Texto curto: limite em pontos de código, sem caracteres de controle nem de direção (bidi). */
    str(maxLen, re) {
      return (v) => {
        if (typeof v !== 'string') fail('protocol', 'não é texto');
        if ([...v].length > maxLen) fail('protocol', 'texto longo demais');
        if (/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/.test(v)) fail('protocol', 'caractere de controle');
        if (re && !re.test(v)) fail('protocol', 'formato inválido');
        return v;
      };
    },
    /** Bytes em base64url com tamanho exato. Devolve Uint8Array. */
    bytes(len) {
      return (v) => {
        if (typeof v !== 'string' || v.length !== Math.ceil(len * 4 / 3)) fail('protocol', 'bytes: tamanho');
        const b = unb64u(v, len);
        return b.length === len ? b : fail('protocol', 'bytes: tamanho');
      };
    },
    /** Bytes em base64url com tamanho variável, até `max`, múltiplo de `unit`. */
    blob(max, unit) {
      return (v) => { const b = unb64u(v, max); return b.length && b.length % (unit || 1) === 0 ? b : fail('protocol', 'bytes: tamanho'); };
    },
    list(item, max) {
      return (v) => (Array.isArray(v) && v.length <= max ? Array.from(v, item) : fail('protocol', 'lista inválida'));
    },
    obj(shape) {
      const keys = Object.keys(shape);
      return (v) => {
        if (v === null || typeof v !== 'object' || Array.isArray(v) || Object.getPrototypeOf(v) !== Object.prototype) fail('protocol', 'não é objeto simples');
        const own = Object.keys(v);
        if (own.length !== keys.length) fail('protocol', 'chaves a mais ou a menos');
        const out = {};
        for (const k of keys) {
          if (!Object.prototype.hasOwnProperty.call(v, k)) fail('protocol', 'falta a chave ' + k);
          out[k] = shape[k](v[k]);
        }
        return out;
      };
    },
  };

  /** Lê JSON de bytes com limite de tamanho, devolvendo um objeto simples. */
  function parseJson(bytes, max) {
    if (!isBytes(bytes) || bytes.length > max) fail('protocol', 'JSON grande demais');
    let v;
    try { v = JSON.parse(fromUtf8(bytes)); } catch (e) { if (e instanceof NetError) throw e; throw new NetError('protocol', 'JSON inválido'); }
    if (v === null || typeof v !== 'object' || Array.isArray(v)) fail('protocol', 'JSON não é objeto');
    return v;
  }

  /** Tabela de mensagens: { tipo: esquema(obj) }. `t` é sempre a chave do tipo. */
  function registry(schemas) {
    const table = new Map();
    for (const [t, shape] of Object.entries(schemas)) table.set(t, V.obj(Object.assign({ t: V.oneOf(t) }, shape)));
    return {
      has: t => table.has(t),
      check(v) {
        const t = v && typeof v === 'object' ? v.t : undefined;
        if (typeof t !== 'string' || !table.has(t)) fail('protocol', 'tipo de mensagem desconhecido');
        return table.get(t)(v);
      },
      types: () => [...table.keys()],
    };
  }

  /* ---------- limite de taxa (balde de fichas, relógio injetável) ---------- */
  function bucket(perSec, burst, now) {
    let tokens = burst, last = now();
    return {
      take() {
        const t = now(); tokens = Math.min(burst, tokens + (t - last) * perSec / 1000); last = t;
        if (tokens < 1) return false;
        tokens -= 1; return true;
      },
    };
  }

  /* ---------- fila serial: garante ordem em operações assíncronas (cifrar/decifrar) ---------- */
  function serial() {
    let tail = Promise.resolve();
    return fn => { const p = tail.then(fn); tail = p.catch(() => {}); return p; };
  }

  /* ---------- emojis da confirmação: 64 desenhos bem diferentes entre si ---------- */
  const EMOJI = ['🍎', '🍌', '🍇', '🍉', '🍋', '🍒', '🥕', '🌽', '🍄', '🌵', '🌻', '🌲', '🍀', '🌙', '⭐', '🔥',
    '💧', '⚡', '❄️', '🌈', '☂️', '⚓', '🚀', '🚲', '🚗', '⛵', '✈️', '🏠', '🔑', '🔔', '🎈', '🎁',
    '🎸', '🎺', '🥁', '🎲', '🧩', '⚽', '🏀', '🎯', '📷', '💡', '📚', '✏️', '✂️', '📌', '🧲', '🔭',
    '🐶', '🐱', '🐭', '🐰', '🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐮', '🐷', '🐸', '🐵', '🐧', '🐙'];

  root.PacNetCore = Object.freeze({ NetError, CODES, fail, concat, utf8, fromUtf8, equalBytes, randomBytes, b64u, unb64u, V, parseJson, registry, bucket, serial, EMOJI, isBytes });
  if (typeof module !== 'undefined') module.exports = root.PacNetCore;
})(typeof window !== 'undefined' ? window : globalThis);
