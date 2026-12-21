/* Rede, parte 2: canal seguro ponta a ponta sobre qualquer transporte que entregue mensagens inteiras
   (Nearby ou canal de dados WebRTC). O transporte é considerado hostil: quem estiver no meio pode ler,
   trocar, repetir, reordenar, cortar ou injetar mensagens. Nada disso pode virar jogada aceita.

   Pareamento (versão 1), I = quem entra (convidado), R = quem recebe (anfitrião):
     M1  I->R  [01 V] commitI                 commitI = SHA256("pac-mp/1 commit" || eI || nI)
     M2  R->I  [02 V] eR nR                   chave pública efêmera P-256 (65 bytes) e nonce de 32 bytes
     M3  I->R  [03 V] eI nI                   R confere o compromisso de M1
     M4  R->I  [04 V] HMAC(kc, "R" || th)     prova de que R chegou às mesmas chaves
     M5  I->R  [05 V] HMAC(kc, "I" || th)     idem para I
   th  = SHA256("pac-mp/1" || flagPsk || len(ctx) || ctx || M1 || M2 || M3)
         ctx = contexto que os dois lados já conhecem (no convite: id do convite || SHA256(eR); no Nearby: vazio)
   ikm = ECDH(eI, eR) || psk (32 bytes; zeros quando não há convite)
   HKDF-SHA256(ikm, sal = th) -> chave I->R, chave R->I, kc (confirmação), 8 bytes para os emojis.

   Por que o compromisso em M1: os emojis têm só 24 bits. Sem compromisso, quem está no meio escolheria
   a própria chave depois de ver a de I e tentaria milhões de vezes até os emojis baterem. Com ele, cada
   tentativa de interceptação acerta com chance 1 em 16 milhões e, se errar, os jogadores veem emojis diferentes.

   Convite (WebRTC): R gera eR e o psk antes, e o convite leva psk + SHA256(eR). I recusa qualquer outra eR.
   Dados: [10 V] AES-256-GCM, nonce = contador de 64 bits por direção (implícito), AAD = [10 V].
   Qualquer falha encerra o canal de vez, sem dizer ao outro lado o motivo. */
(function (root) {
  'use strict';
  const C = root.PacNetCore || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { NetError, fail, concat, utf8, equalBytes, randomBytes } = C;
  const subtle = () => {
    const s = root.crypto && root.crypto.subtle;
    if (!s) throw new NetError('unsupported', 'WebCrypto indisponível');
    return s;
  };

  const VERSION = 1;
  const LABEL = 'pac-mp/1';
  const T = { M1: 1, M2: 2, M3: 3, M4: 4, M5: 5, DATA: 0x10 };
  const PUB = 65, NONCE = 32, HASH = 32, TAG = 32;
  const LEN = { 1: 2 + HASH, 2: 2 + PUB + NONCE, 3: 2 + PUB + NONCE, 4: 2 + TAG, 5: 2 + TAG };
  const MAX_FRAME = 2048;          // nenhum quadro legítimo passa disso
  const MAX_PLAIN = 1024;          // nem nenhuma mensagem do jogo
  const MAX_COUNTER = 2 ** 32;     // nunca chega lá numa partida; impede reuso de nonce por estouro

  async function sha256(...parts) { return new Uint8Array(await subtle().digest('SHA-256', concat(...parts))); }
  async function newKeyPair() {
    const kp = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    const pub = new Uint8Array(await subtle().exportKey('raw', kp.publicKey));
    if (pub.length !== PUB || pub[0] !== 4) fail('crypto', 'chave pública gerada com formato inesperado');
    return { priv: kp.privateKey, pub };
  }
  /** Importa a chave do outro lado. WebCrypto recusa pontos fora da curva; aqui recusamos também formato comprimido. */
  async function importPeer(raw) {
    if (raw.length !== PUB || raw[0] !== 4) fail('crypto', 'chave pública inválida');
    try { return await subtle().importKey('raw', raw, { name: 'ECDH', namedCurve: 'P-256' }, false, []); }
    catch (e) { throw new NetError('crypto', 'chave pública fora da curva'); }
  }
  async function hkdf(ikm, salt, info, bytes) {
    const k = await subtle().importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
    return new Uint8Array(await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: utf8(info) }, k, bytes * 8));
  }
  async function hmacKey(k) { return subtle().importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']); }
  async function aesKey(k, use) { return subtle().importKey('raw', k, { name: 'AES-GCM' }, false, [use]); }
  function nonceFor(counter) {
    const iv = new Uint8Array(12), dv = new DataView(iv.buffer);
    dv.setUint32(4, Math.floor(counter / 2 ** 32)); dv.setUint32(8, counter >>> 0);
    return iv;
  }
  /** Os 24 primeiros bits viram 4 índices de 6 bits na lista de emojis. */
  function sasFrom(bytes) {
    const v = (bytes[0] << 16) | (bytes[1] << 8) | bytes[2];
    return [(v >> 18) & 63, (v >> 12) & 63, (v >> 6) & 63, v & 63];
  }
  const head = (type) => new Uint8Array([type, VERSION]);

  /** Verifica tipo, versão e tamanho exato de uma mensagem do pareamento. */
  function expect(frame, type) {
    if (!C.isBytes(frame)) fail('protocol', 'quadro não é binário');
    if (frame.length < 2) fail('protocol', 'quadro curto');
    if (frame[1] !== VERSION) fail('version', 'versão de protocolo diferente');
    if (frame[0] !== type) fail('protocol', 'mensagem fora de ordem');
    if (frame.length !== LEN[type]) fail('protocol', 'tamanho errado');
    return frame;
  }

  /**
   * Pareamento de um lado. Uso: `out = await hs.start()` (I) e depois `out = await hs.recv(frame)` até `hs.done`.
   * opts: role 'I' | 'R'; psk (Uint8Array 32) ou null; expectR (SHA256 da chave de R, só I, vindo do convite);
   *       keyPair (só R, a chave gerada junto com o convite); context (até 128 bytes, amarrado ao transcript).
   * psk e context são COPIADOS aqui: o chamador pode (e deve) apagar os dele logo depois.
   */
  class Handshake {
    constructor(opts) {
      if (!opts || (opts.role !== 'I' && opts.role !== 'R')) fail('protocol', 'papel inválido');
      if (opts.psk != null && !(C.isBytes(opts.psk) && opts.psk.length === 32)) fail('protocol', 'psk inválido');
      if (opts.expectR != null && (opts.role !== 'I' || !(C.isBytes(opts.expectR) && opts.expectR.length === HASH))) fail('protocol', 'expectR inválido');
      if (opts.keyPair != null && opts.role !== 'R') fail('protocol', 'keyPair só para R');
      if (opts.context != null && !(C.isBytes(opts.context) && opts.context.length <= 128)) fail('protocol', 'context inválido');
      if (opts.psk != null && opts.psk.every(b => b === 0)) fail('protocol', 'psk zerado');
      // cópias próprias: apagar o original no chamador não pode afetar o pareamento
      // new Uint8Array(x) copia de verdade (Buffer.slice do Node devolveria uma vista do mesmo buffer)
      this.role = opts.role; this.psk = opts.psk ? new Uint8Array(opts.psk) : null; this.expectR = opts.expectR ? new Uint8Array(opts.expectR) : null; this.kp = opts.keyPair || null;
      this.ctx = opts.context ? new Uint8Array(opts.context) : new Uint8Array(0);
      this.step = 0; this.done = false; this.dead = false; this.result = null;
    }
    _die(e) { this.dead = true; this.kp = null; if (this.psk) this.psk.fill(0); this.psk = null; throw e instanceof NetError ? e : new NetError('crypto', String(e && e.message || e)); }

    async start() {
      if (this.role !== 'I' || this.step !== 0 || this.dead) fail('protocol', 'start fora de hora');
      this.step = 1;
      try {
        this.kp = await newKeyPair(); this.n = randomBytes(NONCE);
        const commit = await sha256(utf8(LABEL + ' commit'), this.kp.pub, this.n);
        this.m1 = concat(head(T.M1), commit);
        return this.m1;
      } catch (e) { this._die(e); }
    }

    async recv(frame) {
      if (this.dead) fail('closed', 'pareamento encerrado');
      if (this.done) fail('protocol', 'mensagem de pareamento depois do fim');
      if (this.busy) this._die(new NetError('protocol', 'mensagem de pareamento sobreposta'));
      this.busy = true;
      try {
        return this.role === 'R' ? await this._recvR(frame) : await this._recvI(frame);
      } catch (e) { this._die(e); }
      finally { this.busy = false; }
    }

    async _recvR(frame) {
      if (this.step === 0) {            // M1 -> responde M2
        this.m1 = expect(frame, T.M1); this.commit = frame.slice(2);
        if (!this.kp) this.kp = await newKeyPair();
        this.n = randomBytes(NONCE);
        this.m2 = concat(head(T.M2), this.kp.pub, this.n);
        this.step = 1; return this.m2;
      }
      if (this.step === 1) {            // M3 -> confere compromisso, deriva, responde M4
        this.m3 = expect(frame, T.M3);
        const eI = frame.slice(2, 2 + PUB), nI = frame.slice(2 + PUB);
        const want = await sha256(utf8(LABEL + ' commit'), eI, nI);
        if (!equalBytes(want, this.commit)) fail('crypto', 'compromisso não confere');
        await this._derive(eI);
        const tag = new Uint8Array(await subtle().sign('HMAC', this.kc, concat(utf8('R'), this.th)));
        this.step = 2; return concat(head(T.M4), tag);
      }
      if (this.step === 2) {            // M5 -> fim
        expect(frame, T.M5);
        const ok = await subtle().verify('HMAC', this.kc, frame.slice(2), concat(utf8('I'), this.th));
        if (!ok) fail('crypto', 'confirmação de I falhou');
        this._finish(); return null;
      }
      fail('protocol', 'estado inválido');
    }

    async _recvI(frame) {
      if (this.step === 1) {            // M2 -> manda M3
        this.m2 = expect(frame, T.M2);
        const eR = frame.slice(2, 2 + PUB);
        if (this.expectR && !equalBytes(await sha256(eR), this.expectR)) fail('crypto', 'chave do anfitrião não é a do convite');
        this.m3 = concat(head(T.M3), this.kp.pub, this.n);
        await this._derive(eR);
        this.step = 2; return this.m3;
      }
      if (this.step === 2) {            // M4 -> confere, manda M5
        expect(frame, T.M4);
        const ok = await subtle().verify('HMAC', this.kc, frame.slice(2), concat(utf8('R'), this.th));
        if (!ok) fail('crypto', 'confirmação de R falhou');
        const tag = new Uint8Array(await subtle().sign('HMAC', this.kc, concat(utf8('I'), this.th)));
        this._finish(); return concat(head(T.M5), tag);
      }
      fail('protocol', this.step === 0 ? 'chame start() antes' : 'estado inválido');
    }

    async _derive(peerPubRaw) {
      const peer = await importPeer(peerPubRaw);
      const dh = new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: peer }, this.kp.priv, 256));
      this.th = await sha256(utf8(LABEL), new Uint8Array([this.psk ? 1 : 0, this.ctx.length]), this.ctx, this.m1, this.m2, this.m3);
      const ikm = concat(dh, this.psk || new Uint8Array(32));
      const okm = await hkdf(ikm, this.th, LABEL + ' keys', 104);
      dh.fill(0); ikm.fill(0);
      const kI2R = okm.slice(0, 32), kR2I = okm.slice(32, 64), kc = okm.slice(64, 96), sas = okm.slice(96, 104);
      const mine = this.role === 'I' ? kI2R : kR2I, theirs = this.role === 'I' ? kR2I : kI2R;
      this.kc = await hmacKey(kc);
      this.pending = { send: await aesKey(mine, 'encrypt'), recv: await aesKey(theirs, 'decrypt'), sas: sasFrom(sas) };
      okm.fill(0); kI2R.fill(0); kR2I.fill(0); kc.fill(0);
    }

    _finish() {
      this.result = { send: this.pending.send, recv: this.pending.recv, sas: this.pending.sas, th: this.th };
      if (this.psk) this.psk.fill(0);
      this.pending = null; this.kc = null; this.kp = null; this.psk = null; this.done = true;
    }
  }

  /** Canal de dados depois do pareamento. Serializa cifra e decifra para manter a ordem dos contadores. */
  class Channel {
    constructor(result) {
      if (!result || !result.send || !result.recv) fail('protocol', 'canal sem chaves');
      this.k = { send: result.send, recv: result.recv };
      this.sc = 0; this.rc = 0; this.dead = false;
      this.qs = C.serial(); this.qr = C.serial();
    }
    close() { this.dead = true; this.k = null; }
    /** Cifra um objeto JSON e devolve o quadro pronto para o transporte (em ordem). */
    seal(obj) {
      if (this.dead) return Promise.reject(new NetError('closed', 'canal fechado'));
      let plain;
      try { plain = utf8(JSON.stringify(obj)); } catch (e) { return Promise.reject(new NetError('protocol', 'mensagem não serializável')); }
      if (plain.length > MAX_PLAIN) return Promise.reject(new NetError('protocol', 'mensagem grande demais'));
      if (this.sc >= MAX_COUNTER) { this.close(); return Promise.reject(new NetError('crypto', 'contador esgotado')); }
      const n = this.sc++;
      return this.qs(async () => {
        if (this.dead) throw new NetError('closed', 'canal fechado');
        const ad = head(T.DATA);
        const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: nonceFor(n), additionalData: ad, tagLength: 128 }, this.k.send, plain));
        return concat(ad, ct);
      });
    }
    /** Decifra um quadro recebido. Falha = canal morto (o chamador encerra a sessão). */
    open(frame) {
      return this.qr(async () => {
        if (this.dead) throw new NetError('closed', 'canal fechado');
        try {
          if (!C.isBytes(frame) || frame.length > MAX_FRAME) fail('protocol', 'quadro grande demais');
          if (frame.length < 2 + 16) fail('protocol', 'quadro curto');
          if (frame[1] !== VERSION) fail('version', 'versão diferente');
          if (frame[0] !== T.DATA) fail('protocol', 'tipo de quadro inesperado');
          if (this.rc >= MAX_COUNTER) fail('crypto', 'contador esgotado');
          let plain;
          try { plain = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: nonceFor(this.rc), additionalData: frame.slice(0, 2), tagLength: 128 }, this.k.recv, frame.slice(2))); }
          catch (e) { throw new NetError('crypto', 'autenticação falhou'); }
          this.rc++;
          return C.parseJson(plain, MAX_PLAIN);
        } catch (e) { this.close(); throw e; }
      });
    }
  }

  root.PacNetSecure = Object.freeze({ Handshake, Channel, newKeyPair, sha256, VERSION, MAX_FRAME, MAX_PLAIN, T, LEN });
  if (typeof module !== 'undefined') module.exports = root.PacNetSecure;
})(typeof window !== 'undefined' ? window : globalThis);
