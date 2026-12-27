'use strict';
(function (global) {
  const APP_BASE = 'https://app.dewu.com';
  const STORAGE_KEY = 'dewuSession';
  const APP_VERSION = '6.7.0';
  const ANDROID_VERSION = '13';
  const CLOUD_PIX_VERSION = '1.3.6.261202';
  const SIGN_KEY = 'd245a0ba8d678a61';
  const LOGIN_KEY = 'mobile0123456789';
  const CLOUDPIX_KEY = new Uint8Array([
    0x80, 0x9c, 0xae, 0x17, 0x37, 0xe0, 0xe2, 0x09,
    0x9f, 0x64, 0xe7, 0x26, 0x7d, 0xaa, 0xe9, 0xd4,
  ]);
  const CPS_KEY = new Uint8Array([
    0x6e, 0x10, 0x54, 0x52, 0x36, 0x4c, 0x34, 0x0b,
    0x50, 0x47, 0x76, 0x62, 0x16, 0x45, 0x44, 0x41,
  ]);
  const DEVICE_UUID = '3f6d7a2c9b8e4f10a1b2c3d4e5f60718';
  const DEVICE_IMEI = '00000000000000000000000000000000';
  const DEVICE_OAID = '';
  const DEVICE_CHANNEL = 'official';
  const DEVICE_BRAND = 'web';
  const DEVICE_TRAIT = 'web';
  const USER_AGENT = 'duapp/' + APP_VERSION + '(android;' + ANDROID_VERSION + ')';
  const EMPTY = '';

  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8');

  function utf8(value) {
    return encoder.encode(String(value == null ? '' : value));
  }
  function fromUtf8(bytes) {
    return decoder.decode(bytes);
  }
  function concatBytes() {
    let total = 0;
    for (let i = 0; i < arguments.length; i++) total += arguments[i].length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (let i = 0; i < arguments.length; i++) {
      out.set(arguments[i], offset);
      offset += arguments[i].length;
    }
    return out;
  }
  function bytesToHex(bytes, upper) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) {
      const h = (bytes[i] & 0xff).toString(16);
      s += h.length < 2 ? '0' + h : h;
    }
    return upper ? s.toUpperCase() : s;
  }
  function hexToBytes(hex) {
    const s = String(hex);
    const out = new Uint8Array(s.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
    return out;
  }
  function rotl32(x, n) {
    return ((x << n) | (x >>> (32 - n))) >>> 0;
  }
  function rotl8(x, n) {
    return ((x << n) | (x >>> (8 - n))) & 0xff;
  }
  function xtime(x) {
    return (((x << 1) ^ ((x & 0x80) ? 0x1b : 0)) & 0xff);
  }
  function gmul(a, b) {
    let p = 0;
    for (let i = 0; i < 8; i++) {
      if (b & 1) p ^= a;
      const hi = a & 0x80;
      a = (a << 1) & 0xff;
      if (hi) a ^= 0x1b;
      b >>>= 1;
    }
    return p;
  }

  const SBOX = (function () {
    const box = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      let inv = 0;
      if (i !== 0) {
        for (let j = 1; j < 256; j++) {
          if (gmul(i, j) === 1) {
            inv = j;
            break;
          }
        }
      }
      let y = inv ^ rotl8(inv, 1) ^ rotl8(inv, 2) ^ rotl8(inv, 3) ^ rotl8(inv, 4) ^ 0x63;
      box[i] = y & 0xff;
    }
    return box;
  })();

  function expandAesKey(key) {
    const w = new Uint8Array(176);
    for (let i = 0; i < 16; i++) w[i] = key[i] & 0xff;
    let rcon = 1;
    for (let i = 16; i < 176; i += 4) {
      let t0 = w[i - 4], t1 = w[i - 3], t2 = w[i - 2], t3 = w[i - 1];
      if (i % 16 === 0) {
        const tmp = t0;
        t0 = SBOX[t1] ^ rcon;
        t1 = SBOX[t2];
        t2 = SBOX[t3];
        t3 = SBOX[tmp];
        rcon = xtime(rcon);
      }
      w[i] = w[i - 16] ^ t0;
      w[i + 1] = w[i - 15] ^ t1;
      w[i + 2] = w[i - 14] ^ t2;
      w[i + 3] = w[i - 13] ^ t3;
    }
    return w;
  }

  function aesEncryptBlock(input, blockOffset, roundKeys, output, outOffset) {
    const s = new Uint8Array(16);
    for (let i = 0; i < 16; i++) s[i] = input[blockOffset + i] ^ roundKeys[i];
    for (let round = 1; round <= 10; round++) {
      for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]];
      const tmp = s.slice();
      for (let r = 1; r < 4; r++) {
        for (let c = 0; c < 4; c++) s[r + 4 * c] = tmp[r + 4 * ((c + r) & 3)];
      }
      if (round !== 10) {
        for (let c = 0; c < 4; c++) {
          const p = 4 * c;
          const a0 = s[p], a1 = s[p + 1], a2 = s[p + 2], a3 = s[p + 3];
          const t = a0 ^ a1 ^ a2 ^ a3;
          s[p] = a0 ^ t ^ xtime(a0 ^ a1);
          s[p + 1] = a1 ^ t ^ xtime(a1 ^ a2);
          s[p + 2] = a2 ^ t ^ xtime(a2 ^ a3);
          s[p + 3] = a3 ^ t ^ xtime(a3 ^ a0);
        }
      }
      const k = round * 16;
      for (let i = 0; i < 16; i++) s[i] ^= roundKeys[k + i];
    }
    for (let i = 0; i < 16; i++) output[outOffset + i] = s[i];
  }

  function aesEcbEncrypt(data, key, pkcs7) {
    if (!key || key.length !== 16) throw new Error('AES-128 key must be 16 bytes');
    let input = data;
    if (pkcs7) {
      const padLen = 16 - (data.length % 16);
      input = new Uint8Array(data.length + padLen);
      input.set(data, 0);
      input.fill(padLen, data.length);
    } else if (data.length % 16 !== 0) {
      throw new Error('AES ECB NoPadding input must be a multiple of 16 bytes');
    }
    const keys = expandAesKey(key);
    const out = new Uint8Array(input.length);
    for (let off = 0; off < input.length; off += 16) aesEncryptBlock(input, off, keys, out, off);
    return out;
  }

  function pkcs7Decrypt(data, key) {
    // Unused by the wire flow, kept small for testability of captcha fixtures.
    if (data.length === 0 || data.length % 16 !== 0) throw new Error('bad AES block length');
    const inv = new Uint8Array(256);
    for (let i = 0; i < 256; i++) inv[SBOX[i]] = i;
    const keys = expandAesKey(key);
    const out = new Uint8Array(data.length);
    const mul9 = new Uint8Array(256), mul11 = new Uint8Array(256), mul13 = new Uint8Array(256), mul14 = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      mul9[i] = gmul(i, 9); mul11[i] = gmul(i, 11); mul13[i] = gmul(i, 13); mul14[i] = gmul(i, 14);
    }
    for (let off = 0; off < data.length; off += 16) {
      const s = new Uint8Array(16);
      for (let i = 0; i < 16; i++) s[i] = data[off + i] ^ keys[160 + i];
      for (let round = 9; round >= 1; round--) {
        // InvShiftRows
        const tmp = s.slice();
        for (let r = 1; r < 4; r++) for (let c = 0; c < 4; c++) s[r + 4 * ((c + r) & 3)] = tmp[r + 4 * c];
        // InvSubBytes
        for (let i = 0; i < 16; i++) s[i] = inv[s[i]];
        // AddRoundKey
        const k = round * 16;
        for (let i = 0; i < 16; i++) s[i] ^= keys[k + i];
        // InvMixColumns
        for (let c = 0; c < 4; c++) {
          const p = 4 * c;
          const a0 = s[p], a1 = s[p + 1], a2 = s[p + 2], a3 = s[p + 3];
          s[p] = mul14[a0] ^ mul11[a1] ^ mul13[a2] ^ mul9[a3];
          s[p + 1] = mul9[a0] ^ mul14[a1] ^ mul11[a2] ^ mul13[a3];
          s[p + 2] = mul13[a0] ^ mul9[a1] ^ mul14[a2] ^ mul11[a3];
          s[p + 3] = mul11[a0] ^ mul13[a1] ^ mul9[a2] ^ mul14[a3];
        }
      }
      // final round
      const tmp = s.slice();
      for (let r = 1; r < 4; r++) for (let c = 0; c < 4; c++) s[r + 4 * ((c + r) & 3)] = tmp[r + 4 * c];
      for (let i = 0; i < 16; i++) s[i] = inv[s[i]] ^ keys[i];
      out.set(s, off);
    }
    const pad = out[out.length - 1];
    if (pad < 1 || pad > 16) throw new Error('bad PKCS7 padding');
    for (let i = out.length - pad; i < out.length; i++) if (out[i] !== pad) throw new Error('bad PKCS7 padding');
    return out.subarray(0, out.length - pad);
  }

  const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function base64Encode(bytes, urlSafe) {
    const alphabet = urlSafe ? BASE64URL_ALPHABET : BASE64_ALPHABET;
    let out = '';
    let i = 0;
    while (i < bytes.length) {
      const b0 = bytes[i++];
      const b1 = i < bytes.length ? bytes[i++] : NaN;
      const b2 = i < bytes.length ? bytes[i++] : NaN;
      out += alphabet[b0 >>> 2];
      out += alphabet[((b0 & 3) << 4) | (isNaN(b1) ? 0 : b1 >>> 4)];
      out += isNaN(b1) ? '=' : alphabet[((b1 & 15) << 2) | (isNaN(b2) ? 0 : b2 >>> 6)];
      out += isNaN(b2) ? '=' : alphabet[b2 & 63];
    }
    return out;
  }
  function base64Decode(str) {
    let s = String(str == null ? '' : str).trim();
    const comma = s.indexOf(',');
    if (s.slice(0, 5).toLowerCase() === 'data:' && comma >= 0) s = s.slice(comma + 1);
    s = s.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4 !== 0) s += '=';
    const lookup = new Int16Array(128).fill(-1);
    for (let i = 0; i < BASE64_ALPHABET.length; i++) lookup[BASE64_ALPHABET.charCodeAt(i)] = i;
    const out = [];
    for (let i = 0; i < s.length; i += 4) {
      const c0 = s.charAt(i), c1 = s.charAt(i + 1), c2 = s.charAt(i + 2), c3 = s.charAt(i + 3);
      const v0 = c0 === '=' ? 0 : lookup[c0.charCodeAt(0)];
      const v1 = c1 === '=' ? 0 : lookup[c1.charCodeAt(0)];
      const v2 = c2 === '=' ? 0 : lookup[c2.charCodeAt(0)];
      const v3 = c3 === '=' ? 0 : lookup[c3.charCodeAt(0)];
      if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) throw new Error('invalid base64');
      out.push(((v0 << 2) | (v1 >>> 4)) & 0xff);
      if (c2 !== '=') out.push(((v1 << 4) | (v2 >>> 2)) & 0xff);
      if (c3 !== '=') out.push(((v2 << 6) | v3) & 0xff);
    }
    return new Uint8Array(out);
  }

  const MD5_SHIFTS = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const MD5_K = (function () {
    const k = new Uint32Array(64);
    for (let i = 0; i < 64; i++) k[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
    return k;
  })();
  function md5Bytes(input) {
    const bitLen = input.length * 8;
    const padded = new Uint8Array((((input.length + 8) >>> 6) + 1) << 6);
    padded.set(input, 0);
    padded[input.length] = 0x80;
    const low = bitLen >>> 0;
    const high = Math.floor(bitLen / 4294967296) >>> 0;
    const lenOff = padded.length - 8;
    padded[lenOff] = low & 0xff;
    padded[lenOff + 1] = (low >>> 8) & 0xff;
    padded[lenOff + 2] = (low >>> 16) & 0xff;
    padded[lenOff + 3] = (low >>> 24) & 0xff;
    padded[lenOff + 4] = high & 0xff;
    padded[lenOff + 5] = (high >>> 8) & 0xff;
    padded[lenOff + 6] = (high >>> 16) & 0xff;
    padded[lenOff + 7] = (high >>> 24) & 0xff;
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    const M = new Uint32Array(16);
    for (let off = 0; off < padded.length; off += 64) {
      for (let i = 0; i < 16; i++) {
        const p = off + i * 4;
        M[i] = (padded[p] | (padded[p + 1] << 8) | (padded[p + 2] << 16) | (padded[p + 3] << 24)) >>> 0;
      }
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
        else { F = C ^ (B | ~D); g = (7 * i) & 15; }
        F = (F + A + MD5_K[i] + M[g]) >>> 0;
        const tmp = D;
        D = C;
        C = B;
        B = (B + rotl32(F, MD5_SHIFTS[i])) >>> 0;
        A = tmp;
      }
      a0 = (a0 + A) >>> 0;
      b0 = (b0 + B) >>> 0;
      c0 = (c0 + C) >>> 0;
      d0 = (d0 + D) >>> 0;
    }
    const out = new Uint8Array(16);
    const vals = [a0, b0, c0, d0];
    for (let i = 0; i < 4; i++) {
      const v = vals[i];
      out[i * 4] = v & 0xff;
      out[i * 4 + 1] = (v >>> 8) & 0xff;
      out[i * 4 + 2] = (v >>> 16) & 0xff;
      out[i * 4 + 3] = (v >>> 24) & 0xff;
    }
    return out;
  }
  function md5Hex(value) {
    return bytesToHex(md5Bytes(utf8(value)));
  }

  function sha1Bytes(input) {
    const bitLen = input.length * 8;
    const padded = new Uint8Array((((input.length + 8) >>> 6) + 1) << 6);
    padded.set(input, 0);
    padded[input.length] = 0x80;
    const lenOff = padded.length - 8;
    const high = Math.floor(bitLen / 4294967296) >>> 0;
    let low = bitLen >>> 0;
    padded[lenOff] = (high >>> 24) & 0xff;
    padded[lenOff + 1] = (high >>> 16) & 0xff;
    padded[lenOff + 2] = (high >>> 8) & 0xff;
    padded[lenOff + 3] = high & 0xff;
    padded[lenOff + 4] = (low >>> 24) & 0xff;
    padded[lenOff + 5] = (low >>> 16) & 0xff;
    padded[lenOff + 6] = (low >>> 8) & 0xff;
    padded[lenOff + 7] = low & 0xff;
    let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
    const w = new Uint32Array(80);
    for (let off = 0; off < padded.length; off += 64) {
      for (let i = 0; i < 16; i++) {
        const p = off + i * 4;
        w[i] = ((padded[p] << 24) | (padded[p + 1] << 16) | (padded[p + 2] << 8) | padded[p + 3]) >>> 0;
      }
      for (let i = 16; i < 80; i++) w[i] = rotl32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
      let a = h0, b = h1, c = h2, d = h3, e = h4;
      for (let i = 0; i < 80; i++) {
        let f, k;
        if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
        else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
        else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
        else { f = b ^ c ^ d; k = 0xca62c1d6; }
        const tmp = (rotl32(a, 5) + f + e + k + w[i]) >>> 0;
        e = d; d = c; c = rotl32(b, 30); b = a; a = tmp;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
    }
    const out = new Uint8Array(20);
    const hs = [h0, h1, h2, h3, h4];
    for (let i = 0; i < 5; i++) {
      out[i * 4] = (hs[i] >>> 24) & 0xff;
      out[i * 4 + 1] = (hs[i] >>> 16) & 0xff;
      out[i * 4 + 2] = (hs[i] >>> 8) & 0xff;
      out[i * 4 + 3] = hs[i] & 0xff;
    }
    return out;
  }
  function sha1Hex(value) { return bytesToHex(sha1Bytes(utf8(value))); }

  function encryptLoginPhone(phone) {
    const value = phone == null ? '' : String(phone);
    if (!value) return '_1';
    const pad = 16 - (value.length % 16);
    let padded = value;
    for (let i = 0; i < pad; i++) padded += String.fromCharCode(pad);
    const bytes = utf8(padded);
    if (bytes.length % 16 !== 0) return '_1';
    try {
      return base64Encode(aesEcbEncrypt(bytes, utf8(LOGIN_KEY), false), false) + '_1';
    } catch (_) {
      return '_1';
    }
  }

  function duHelperDoWork(source) {
    const encrypted = aesEcbEncrypt(utf8(source), utf8(SIGN_KEY), true);
    return base64Encode(encrypted, false);
  }

  function cphappy(bytes, sessionId) {
    const sid = String(sessionId == null ? '' : sessionId);
    if (sid !== captchaState.cphappySession) {
      captchaState.cphappySession = sid;
      captchaState.cphappyFlagA = 1;
    }
    const len = bytes.length;
    const out = bytes.slice();
    const r = (len % 77) + 1;
    const shift = (r % 6) + 1;
    const threshold = Math.floor(len / (r + 1)) + r;
    const limit = Math.min(threshold, len);
    for (let i = 0; i < limit; i++) {
      const t = (i + r < len) ? bytes[i + r] : 0;
      const x = bytes[i];
      if ((t & 1) === 0) {
        out[i] = ((x >>> shift) | (x << (8 - shift))) & 0xff;
      } else {
        out[i] = ((x << shift) | (x >>> (8 - shift))) & 0xff;
      }
    }
    return out;
  }

  function cpshappy(bytes, sessionId) {
    const sid = String(sessionId == null ? '' : sessionId);
    if (sid !== captchaState.cpshappySession) {
      captchaState.cpshappySession = sid;
      captchaState.cpshappyFlagB = 1;
    }
    let input = '';
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0) break;
      input += String.fromCharCode(bytes[i]);
    }
    const built = input + '&' + captchaState.cphappyFlagA.toString(16) + '&' + captchaState.cpshappyFlagB.toString(16);
    const digest = bytesToHex(sha1Bytes(utf8(built)));
    return digest + captchaState.cpshappyFlagB.toString(16) + '1';
  }

  const memoryStorage = new Map();
  function storageArea() {
    if (global && global.browser && global.browser.storage && global.browser.storage.local) return global.browser.storage.local;
    if (global && global.chrome && global.chrome.storage && global.chrome.storage.local) return global.chrome.storage.local;
    return null;
  }
  async function storageGet(key) {
    const area = storageArea();
    if (area && typeof area.get === 'function') {
      const result = await area.get(key);
      return result && Object.prototype.hasOwnProperty.call(result, key) ? result[key] : undefined;
    }
    try {
      if (global && global.localStorage) {
        const raw = global.localStorage.getItem(key);
        return raw == null ? undefined : JSON.parse(raw);
      }
    } catch (_) {}
    return memoryStorage.get(key);
  }
  async function storageSet(key, value) {
    const area = storageArea();
    if (area && typeof area.set === 'function') {
      await area.set({ [key]: value });
      return;
    }
    try {
      if (global && global.localStorage) {
        global.localStorage.setItem(key, JSON.stringify(value));
        return;
      }
    } catch (_) {}
    memoryStorage.set(key, value);
  }
  async function storageRemove(key) {
    const area = storageArea();
    if (area && typeof area.remove === 'function') {
      await area.remove(key);
      return;
    }
    try {
      if (global && global.localStorage) {
        global.localStorage.removeItem(key);
        return;
      }
    } catch (_) {}
    memoryStorage.delete(key);
  }

  const memory = {
    token: '',
    user: null,
    challengeSw: '',
    challengeCount: 0,
    challengeTimestamp: 0,
    cphappySession: '',
    cphappyFlagA: 0,
    cpshappySession: '',
    cpshappyFlagB: 0,
    captchaSk: '',
    captchaLtoken: '',
    captchaUserId: '',
    captchaIaid: '',
    captchaWebp: '0',
  };
  const captchaState = memory;

  async function readStoredSession() {
    try {
      const value = await storageGet(STORAGE_KEY);
      if (!value || typeof value !== 'object') return null;
      if (typeof value.token !== 'string' || !value.token) return null;
      return { user: value.user == null ? null : value.user, token: value.token };
    } catch (_) {
      return null;
    }
  }
  async function currentToken() {
    const stored = await readStoredSession();
    if (stored && stored.token) {
      memory.token = stored.token;
      memory.user = stored.user;
      memory.captchaLtoken = stored.token;
      return stored.token;
    }
    return '';
  }

  function makeEdk(duimei, uuid, oaid) {
    const source = 'duimei=' + (duimei || '') + '&duuuid=' + (uuid || '') + '&oaid=' + (oaid || '');
    const bytes = utf8(source);
    for (let i = 0; i < bytes.length; i++) bytes[i] = bytes[i] ^ 8;
    return bytesToHex(bytes, true);
  }

  function buildHeaders(token, now) {
    const tok = token || '';
    return {
      'duplatform': 'android',
      'appId': 'duapp',
      'dhwapp': 'dewu',
      'duchannel': DEVICE_CHANNEL,
      'humeChannel': EMPTY,
      'duv': APP_VERSION,
      'duloginToken': tok,
      'dudeviceTrait': DEVICE_TRAIT,
      'dudeviceBrand': DEVICE_BRAND,
      'timestamp': String(now),
      'shumeiid': EMPTY,
      'User-Agent': USER_AGENT,
      'X-Auth-Token': EMPTY,
      'isRoot': '0',
      'emu': '0',
      'isProxy': '0',
      'SK': EMPTY,
      'edk': makeEdk(DEVICE_IMEI, DEVICE_UUID, DEVICE_OAID),
      'dps': '1',
    };
  }

  function serializeSignValue(value) {
    if (value === undefined || value === null) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
    if (Array.isArray(value)) return value.map(serializeSignValue).join(',');
    if (value && Object.prototype.toString.call(value) === '[object Uint8Array]') return Array.prototype.join.call(value, ',');
    try {
      return JSON.stringify(value);
    } catch (_) {
      return String(value);
    }
  }

  function signParams(params, token, now) {
    const map = new Map();
    if (params && typeof params === 'object') {
      for (const key of Object.keys(params)) {
        const value = params[key];
        if (value !== undefined && value !== null) map.set(key, value);
      }
    }
    const tok = token == null ? '' : String(token);
    map.delete('newSign');
    map.set('uuid', DEVICE_UUID);
    map.set('platform', 'android');
    map.set('v', APP_VERSION);
    map.set('loginToken', tok);
    map.set('timestamp', String(now));
    const keys = Array.from(map.keys()).sort();
    let source = '';
    for (const key of keys) source += key + serializeSignValue(map.get(key));
    const transformed = duHelperDoWork(source);
    const newSign = md5Hex(transformed);
    map.delete('uuid');
    map.set('newSign', newSign);
    const body = {};
    for (const key of Array.from(map.keys()).sort()) body[key] = map.get(key);
    return body;
  }

  function makeError(status, code, msg, raw, captcha) {
    const error = new Error(msg || ('Dewu request failed' + (code ? ': ' + code : '')));
    error.status = status;
    error.code = code;
    error.msg = msg || error.message;
    error.captcha = captcha || null;
    error.raw = raw === undefined ? null : raw;
    return error;
  }

  function parseCaptchaError(value) {
    const seen = new Set();
    function visit(input, depth) {
      if (input == null || depth > 8) return null;
      if (typeof input === 'string') {
        const s = input.trim();
        if (!s) return null;
        if ((s.charAt(0) === '{' && s.charAt(s.length - 1) === '}') || (s.charAt(0) === '[' && s.charAt(s.length - 1) === ']')) {
          try {
            return visit(JSON.parse(s), depth + 1);
          } catch (_) {
            return null;
          }
        }
        return null;
      }
      if (typeof input !== 'object') return null;
      if (seen.has(input)) return null;
      seen.add(input);
      if (Object.prototype.hasOwnProperty.call(input, 'type') && (input.type === 2 || input.type === '2') && input.sessionId != null && String(input.sessionId) !== '') {
        return { sessionId: String(input.sessionId), type: 2 };
      }
      if (input.captcha && typeof input.captcha === 'object') {
        const found = visit(input.captcha, depth + 1);
        if (found) return found;
      }
      for (const key of ['data', 'error', 'response', 'result', 'body', 'cause']) {
        if (Object.prototype.hasOwnProperty.call(input, key)) {
          const found = visit(input[key], depth + 1);
          if (found) return found;
        }
      }
      return null;
    }
    return visit(value, 0);
  }

  async function readFetchResponse(res) {
    let text = '';
    let raw = null;
    if (res && typeof res.text === 'function') {
      text = await res.text();
      if (text) {
        try { raw = JSON.parse(text); } catch (_) { raw = text; }
      }
    } else if (res && typeof res.json === 'function') {
      raw = await res.json();
      try { text = typeof raw === 'string' ? raw : JSON.stringify(raw); } catch (_) { text = ''; }
    } else if (typeof res === 'string') {
      text = res;
      try { raw = JSON.parse(text); } catch (_) { raw = text; }
    } else if (res != null) {
      raw = res;
    }
    return { text: text || '', raw };
  }

  function responseIsHttpOk(res) {
    if (!res) return false;
    if (typeof res.ok === 'boolean') return res.ok;
    const status = Number(res.status);
    return !Number.isFinite(status) || (status >= 200 && status < 300);
  }

  function responseStatus(res, raw) {
    const http = res && Number.isFinite(Number(res.status)) ? Number(res.status) : undefined;
    let business;
    if (raw && typeof raw === 'object') {
      if (raw.status !== undefined && raw.status !== null) business = Number(raw.status);
      else if (raw.code !== undefined && raw.code !== null) business = Number(raw.code);
    }
    const status = http !== undefined && http !== 200 ? http : (business !== undefined && Number.isFinite(business) ? business : (http !== undefined ? http : 0));
    const code = business !== undefined && Number.isFinite(business) ? business : status;
    return { status, code };
  }

  function errorFromResponse(res, raw, text, fallbackMsg) {
    const st = responseStatus(res, raw);
    const msg = (raw && typeof raw === 'object' && (raw.msg || raw.message || raw.error)) || text || fallbackMsg || 'Dewu request failed';
    const captcha = parseCaptchaError(raw) || parseCaptchaError(text);
    return makeError(st.status, st.code, String(msg), raw == null ? text || null : raw, captcha);
  }

  async function postSigned(path, params, options) {
    const opts = options || {};
    const token = opts.token !== undefined ? opts.token : await currentToken();
    const now = Date.now();
    const body = signParams(params, token, now);
    const headers = buildHeaders(token, now);
    headers['Content-Type'] = 'application/json; charset=utf-8';
    if (opts.headers) Object.assign(headers, opts.headers);
    let res;
    try {
      res = await global.fetch(APP_BASE + path, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
    } catch (cause) {
      throw makeError(0, 0, cause && cause.message ? cause.message : 'Network error', null, null);
    }
    const parsed = await readFetchResponse(res);
    const raw = parsed.raw;
    const httpOk = responseIsHttpOk(res);
    const businessBad = raw && typeof raw === 'object' && raw.status !== undefined && Number(raw.status) !== 200;
    if (!httpOk || businessBad) throw errorFromResponse(res, raw, parsed.text, 'Dewu request failed');
    const data = raw && typeof raw === 'object' && Object.prototype.hasOwnProperty.call(raw, 'data') ? raw.data : undefined;
    return { data, response: res, raw, body };
  }

  function cloneObject(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    try { return JSON.parse(JSON.stringify(value)); } catch (_) { return Object.assign({}, value); }
  }
  function parseObjectInput(value) {
    if (value && typeof value === 'object' && !Array.isArray(value)) return cloneObject(value);
    if (typeof value === 'string' && value.trim()) {
      try {
        const parsed = JSON.parse(value);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return cloneObject(parsed);
      } catch (_) {}
    }
    return {};
  }

  async function captchaCommonState() {
    const tok = await currentToken();
    if (tok) memory.captchaLtoken = tok;
    let stored = null;
    try { stored = await readStoredSession(); } catch (_) {}
    if (stored && stored.user && typeof stored.user === 'object') {
      const uid = stored.user.userId || stored.user.id || stored.user.userid || '';
      if (uid) memory.captchaUserId = String(uid);
    }
  }

  function captchaHeaders() {
    return {
      'Content-Type': 'application/json',
      'bcv': CLOUD_PIX_VERSION,
      'bcn': 'dewu',
      'sk': memory.captchaSk || '',
      'ltoken': memory.captchaLtoken || '',
      'platform': 'android',
    };
  }

  function addCaptchaCommonFields(obj, sessionId, lang) {
    obj.bcn = 'dewu';
    obj.sessionID = String(sessionId == null ? '' : sessionId);
    obj.lang = String(lang == null || lang === '' ? 'zh' : lang);
    obj.sk = memory.captchaSk || '';
    obj.ltoken = memory.captchaLtoken || '';
    obj.platform = 'android';
    obj.userid = memory.captchaUserId || '';
    obj.iaid = memory.captchaIaid || '';
    obj.bcv = CLOUD_PIX_VERSION;
    obj.webp = memory.captchaWebp || '0';
    return obj;
  }

  function encryptCaptchaBody(obj) {
    const json = JSON.stringify(obj);
    try {
      const encrypted = aesEcbEncrypt(utf8(json), CLOUDPIX_KEY, true);
      const b64 = base64Encode(encrypted, true);
      return JSON.stringify({ data: b64 });
    } catch (_) {
      return json;
    }
  }

  function decodeBgImage(image, sessionId) {
    if (typeof image !== 'string' || !image) return image;
    if (image.slice(0, 5).toLowerCase() === 'data:') {
      // Android 542 accepts a data: URL directly (does not rotate it).
      return image;
    }
    try {
      const bytes = base64Decode(image);
      const rotated = cphappy(bytes, sessionId);
      const decoded = fromUtf8(rotated);
      if (decoded && decoded.indexOf('\uFFFD') === -1) return decoded;
    } catch (_) {}
    return image;
  }

  function parseChallengePayload(rawData, sessionId) {
    if (rawData == null) return null;
    let obj = rawData;
    if (typeof rawData === 'string') {
      const s = rawData.trim();
      if (!s || s === 'null') return null;
      try { obj = JSON.parse(s); } catch (_) { return null; }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    const challenge = cloneObject(obj);
    if (typeof challenge.bgImage === 'string' && challenge.bgImage) {
      challenge.bgImage = decodeBgImage(challenge.bgImage, sessionId);
      memory.challengeCount += 1;
      memory.challengeTimestamp = Date.now();
    }
    if (challenge.sw !== undefined && challenge.sw !== null) memory.challengeSw = String(challenge.sw);
    return challenge;
  }

  function captchaResultObject(raw, sessionId, lang, challenge) {
    const out = raw && typeof raw === 'object' && !Array.isArray(raw) ? cloneObject(raw) : {};
    out.lang = String(lang == null || lang === '' ? 'zh' : lang);
    if (challenge) out.data = challenge;
    return out;
  }

  async function postCaptcha(path, payload, sessionId) {
    await captchaCommonState();
    const headers = captchaHeaders();
    const body = encryptCaptchaBody(payload);
    const url = APP_BASE + path;
    let res;
    try {
      res = await global.fetch(url, { method: 'POST', headers, body });
    } catch (cause) {
      throw makeError(0, 0, cause && cause.message ? cause.message : 'Network error', null, null);
    }
    const parsed = await readFetchResponse(res);
    const raw = parsed.raw;
    const httpOk = responseIsHttpOk(res);
    if (!httpOk) throw errorFromResponse(res, raw, parsed.text, 'Dewu captcha request failed');
    if (!raw || typeof raw !== 'object') throw makeError(200, 0, 'Invalid captcha response', raw, null);
    if (Number(raw.code) !== 1) {
      const err = errorFromResponse(res, raw, parsed.text, 'Dewu captcha request failed');
      err.status = Number(raw.code);
      err.code = Number(raw.code);
      throw err;
    }
    return { raw, res, sessionId };
  }

  async function login(credentials) {
    const input = credentials || {};
    const phone = input.phone == null ? '' : String(input.phone);
    const password = input.password == null ? '' : String(input.password);
    const rawCountry = input.countryCode == null || input.countryCode === '' ? 86 : input.countryCode;
    let countryCode = Number.parseInt(String(rawCountry), 10);
    if (!Number.isFinite(countryCode)) countryCode = 86;
    const params = {
      userName: encryptLoginPhone(phone),
      password: password,
      type: 'pwd',
      countryCode: countryCode,
      cipherParam: 'userName',
    };
    const result = await postSigned('/api/v1/app/user_core/users/unionLogin', params, { token: '' });
    const raw = result.raw;
    const data = raw && typeof raw === 'object' ? raw.data : null;
    const loginInfo = data && typeof data === 'object' ? data.loginInfo : null;
    const token = (loginInfo && loginInfo.loginToken) || (data && (data.loginToken || data.accessToken)) || (raw && raw.loginToken) || '';
    const user = (data && typeof data === 'object' && data.userInfo) ? data.userInfo : (data || null);
    await storageSet(STORAGE_KEY, { user: user, token: token });
    memory.token = token;
    memory.user = user;
    if (token) memory.captchaLtoken = token;
    return { user: user, token: token, raw: raw };
  }

  async function session() {
    return await readStoredSession();
  }

  async function logout() {
    memory.token = '';
    memory.user = null;
    memory.captchaLtoken = '';
    memory.captchaUserId = '';
    await storageRemove(STORAGE_KEY);
  }

  async function fetchOrders(options) {
    const input = options || {};
    const pageSize = input.pageSize === undefined ? 20 : Number(input.pageSize);
    const params = {
      type: '4',
      lastId: input.lastId == null ? '' : String(input.lastId),
      communityLastId: input.communityLastId == null ? '' : String(input.communityLastId),
      pageSize: Number.isFinite(pageSize) ? pageSize : 20,
      abTest: [],
      viewVersion: 'V2',
      extInfo: {},
      filterOption: 0,
    };
    const result = await postSigned('/api/v1/app/biz-aggregate/order/buyerOrderList/agg', params);
    return { data: result.data, response: result.response, raw: result.raw };
  }

  async function fetchDetail(subOrderNo) {
    const params = {
      subOrderNo: subOrderNo == null ? '' : String(subOrderNo),
      viewVersion: 'V2',
      clientView: 'V2',
      extInfo: {
        huanjia: '1',
        '550zhedie': '1',
        '564xuyuan': '0',
        '579_canyin_coupon': '2',
        preloadScene: '',
      },
    };
    const result = await postSigned('/api/v1/app/order-biz/buyerAppOrderQuery/queryDetail', params);
    return { data: result.data, response: result.response, raw: result.raw };
  }

  async function fetchTrace(subOrderNo) {
    const params = {
      subOrderNo: subOrderNo == null ? '' : String(subOrderNo),
      extInfo: { '564xuyuan': '0', zhuom593: '1' },
    };
    const result = await postSigned('/api/v1/app/order-interface/trade/order/logistic/detail', params);
    return { data: result.data, response: result.response, raw: result.raw };
  }

  async function captchaStart(sessionId, lang) {
    const language = lang == null || lang === '' ? 'zh' : String(lang);
    const sid = String(sessionId == null ? '' : sessionId);
    const payload = {
      a: '0',
      dss: '1080,2400,3',
      dtu: DEVICE_CHANNEL,
      type: '0',
    };
    addCaptchaCommonFields(payload, sid, language);
    const posted = await postCaptcha('/api/app/risk-stone-captcha/captcha/app_call', payload, sid);
    const raw = posted.raw;
    const challenge = parseChallengePayload(raw.data, sid);
    return { data: captchaResultObject(raw, sid, language, challenge), raw: raw };
  }

  async function captchaRefresh(sessionId, lang, arg) {
    const language = lang == null || lang === '' ? 'zh' : String(lang);
    const sid = String(sessionId == null ? '' : sessionId);
    const payload = parseObjectInput(arg);
    payload.a = payload.a == null || payload.a === '' ? '0' : payload.a;
    payload.dss = payload.dss == null || payload.dss === '' ? '1080,2400,3' : payload.dss;
    payload.dtu = payload.dtu == null || payload.dtu === '' ? DEVICE_CHANNEL : payload.dtu;
    payload.type = '1';
    addCaptchaCommonFields(payload, sid, language);
    const posted = await postCaptcha('/api/app/risk-stone-captcha/captcha/app_call', payload, sid);
    const raw = posted.raw;
    const challenge = parseChallengePayload(raw.data, sid);
    return { data: captchaResultObject(raw, sid, language, challenge), raw: raw };
  }

  async function captchaVerify(sessionId, lang, arg) {
    const language = lang == null || lang === '' ? 'zh' : String(lang);
    const sid = String(sessionId == null ? '' : sessionId);
    const payload = parseObjectInput(arg);
    payload.a = payload.a == null || payload.a === '' ? '0' : payload.a;
    payload.dss = payload.dss == null || payload.dss === '' ? '1080,2400,3' : payload.dss;
    payload.dtu = payload.dtu == null || payload.dtu === '' ? DEVICE_CHANNEL : payload.dtu;
    if (payload.bssm == null) payload.bssm = '';
    if (payload.mf == null) payload.mf = '';
    if (payload.sld == null) payload.sld = '';
    if (payload.dme == null) payload.dme = 'Web';
    if (payload.nabi == null) payload.nabi = '';
    if (payload.dhw == null) payload.dhw = 'Web';
    if (payload.dsb == null) payload.dsb = '';
    if (payload.dbra == null) payload.dbra = 'Web';
    if (payload.dgyro == null) payload.dgyro = '';
    payload.bcv = CLOUD_PIX_VERSION;
    if (payload.c == null) payload.c = '';
    const sw = payload.sw !== undefined && payload.sw !== null ? String(payload.sw) : memory.challengeSw;
    if (sw === '1') {
      payload.dct = memory.challengeCount || payload.dct || 0;
      payload.dts = memory.challengeTimestamp || payload.dts || Date.now();
      const sld = payload.sld == null ? '' : String(payload.sld);
      const signParts = [
        md5Hex(sld),
        String(payload.a),
        String(payload.dss),
        String(payload.dtu),
        String(payload.dts),
      ].sort();
      const signString = signParts.join('&');
      const signedBytes = aesEcbEncrypt(utf8(signString), CPS_KEY, true);
      const encodedSignedBytes = utf8(base64Encode(signedBytes, true));
      const cps = cpshappy(encodedSignedBytes, sid);
      if (cps) payload.cps = cps;
    }
    addCaptchaCommonFields(payload, sid, language);
    const posted = await postCaptcha('/api/app/risk-stone-captcha/captcha/app_verify', payload, sid);
    const raw = posted.raw;
    const challenge = parseChallengePayload(raw.data, sid);
    return { data: captchaResultObject(raw, sid, language, challenge), raw: raw };
  }

  const api = {
    login: login,
    session: session,
    logout: logout,
    fetchOrders: fetchOrders,
    fetchDetail: fetchDetail,
    fetchTrace: fetchTrace,
    parseCaptchaError: parseCaptchaError,
    captchaStart: captchaStart,
    captchaVerify: captchaVerify,
    captchaRefresh: captchaRefresh,
  };

  global.CargoDewu = api;
})(typeof window !== 'undefined' ? window : globalThis);
