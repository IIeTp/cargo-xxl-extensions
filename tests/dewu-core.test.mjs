import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const coreSource = fs.readFileSync(fileURLToPath(new URL('../firefox/dewu-core.js', import.meta.url)), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));

function makeResponse(status, payload, ok = status >= 200 && status < 300) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const response = { status, ok, text: async () => text };
  response.__body = text;
  return response;
}

function loadCore(fetchImpl) {
  const store = new Map();
  const area = {
    get: async (key) => (store.has(key) ? { [key]: store.get(key) } : {}),
    set: async (values) => { for (const [key, value] of Object.entries(values)) store.set(key, value); },
    remove: async (key) => { store.delete(key); },
  };
  const context = {
    console,
    TextEncoder,
    TextDecoder,
    Date,
    fetch: fetchImpl,
    browser: { storage: { local: area } },
  };
  vm.createContext(context);
  vm.runInContext(coreSource, context);
  return { api: context.CargoDewu, store, context };
}

function aesEncryptNode(plain, key, pkcs7 = true) {
  const cipher = crypto.createCipheriv('aes-128-ecb', key, null);
  cipher.setAutoPadding(pkcs7);
  return Buffer.concat([cipher.update(plain), cipher.final()]);
}
function aesDecryptNode(cipherBytes, key) {
  const decipher = crypto.createDecipheriv('aes-128-ecb', key, null);
  return Buffer.concat([decipher.update(cipherBytes), decipher.final()]);
}
function md5HexNode(value) {
  return crypto.createHash('md5').update(value).digest('hex');
}
function sha1HexNode(value) {
  return crypto.createHash('sha1').update(value).digest('hex');
}

function expectedNewSign(body, token, uuid) {
  const map = { ...body };
  delete map.newSign;
  map.uuid = uuid;
  map.platform = 'android';
  map.v = '6.7.0';
  map.loginToken = token;
  const source = Object.keys(map).sort().map((key) => {
    const value = map[key];
    if (Array.isArray(value)) return key + value.join(',');
    if (value && typeof value === 'object') return key + JSON.stringify(value);
    return key + String(value);
  }).join('');
  const encrypted = aesEncryptNode(Buffer.from(source, 'utf8'), Buffer.from('d245a0ba8d678a61', 'ascii'));
  return md5HexNode(Buffer.from(encrypted.toString('base64'), 'ascii'));
}

test('login encrypts phone, signs body, persists session and builds headers', async () => {
  let captured;
  const response = makeResponse(200, {
    status: 200,
    data: { loginInfo: { loginToken: 'token-123' }, userInfo: { userId: 'u1', nickname: 'Dewu' } },
  });
  const { api, store } = loadCore(async (url, options) => {
    captured = { url, options };
    return response;
  });
  const result = await api.login({ phone: '13800138000', password: 'secret', countryCode: '86' });
  assert.equal(result.token, 'token-123');
  assert.deepEqual(plain(result.user), { userId: 'u1', nickname: 'Dewu' });
  assert.equal(captured.url, 'https://app.dewu.com/api/v1/app/user_core/users/unionLogin');
  assert.equal(captured.options.method, 'POST');
  assert.deepEqual(Object.keys(captured.options.headers).sort(), [
    'Content-Type', 'SK', 'User-Agent', 'X-Auth-Token', 'appId', 'dhwapp', 'dps',
    'duchannel', 'dudeviceBrand', 'dudeviceTrait', 'duloginToken', 'duplatform', 'duv',
    'edk', 'emu', 'humeChannel', 'isProxy', 'isRoot', 'shumeiid', 'timestamp',
  ].sort());
  assert.equal(captured.options.headers.dhwapp, 'dewu');
  assert.equal(captured.options.headers.appId, 'duapp');
  assert.equal(captured.options.headers.duplatform, 'android');
  assert.equal(captured.options.headers.duv, '6.7.0');
  assert.equal(captured.options.headers.duloginToken, '');

  const body = JSON.parse(captured.options.body);
  assert.equal(body.password, 'secret');
  assert.equal(body.type, 'pwd');
  assert.equal(body.cipherParam, 'userName');
  assert.equal(body.countryCode, 86);
  assert.equal(body.platform, 'android');
  assert.equal(body.v, '6.7.0');
  assert.equal(body.loginToken, '');
  assert.match(body.timestamp, /^\d+$/);
  assert.ok(body.newSign);
  assert.ok(body.userName.endsWith('_1'));
  assert.equal(body.newSign, expectedNewSign(body, '', '3f6d7a2c9b8e4f10a1b2c3d4e5f60718'));
  assert.equal(captured.options.headers.timestamp, body.timestamp);

  // Password ciphertext must decrypt to the phone padded with PKCS#7-compatible blocks.
  const rawCipher = Buffer.from(body.userName.slice(0, -2), 'base64');
  assert.equal(rawCipher.length, 16);
  const decrypted = aesDecryptNode(rawCipher, Buffer.from('mobile0123456789', 'ascii'));
  assert.equal(decrypted.toString('utf8'), '13800138000');

  assert.equal(await api.session().then((s) => s.token), 'token-123');
  assert.equal(plain(store.get('dewuSession')).token, 'token-123');
});

test('HTTP 485 and nested captcha payloads produce structured errors', async () => {
  const captchaData = JSON.stringify({ type: 2, sessionId: 'session-485' });
  const { api } = loadCore(async () => makeResponse(485, { status: 485, msg: '需要验证', data: captchaData }, false));
  await assert.rejects(api.login({ phone: '13800138000', password: 'bad', countryCode: '86' }), (error) => {
    assert.equal(error.status, 485);
    assert.equal(error.code, 485);
    assert.equal(error.msg, '需要验证');
    assert.deepEqual(plain(error.captcha), { sessionId: 'session-485', type: 2 });
    assert.equal(error.raw.status, 485);
    return true;
  });

  assert.deepEqual(plain(api.parseCaptchaError({ data: JSON.stringify({ type: 2, sessionId: 's1' }) })), { sessionId: 's1', type: 2 });
  assert.deepEqual(plain(api.parseCaptchaError({ data: { type: '2', sessionId: 's2' } })), { sessionId: 's2', type: 2 });
  assert.equal(api.parseCaptchaError({ data: { type: 1, sessionId: 's3' } }), null);
  assert.equal(api.parseCaptchaError(null), null);
  assert.equal(api.parseCaptchaError('not json'), null);
});

test('orders, detail and trace sign requests and preserve response/raw', async () => {
  const calls = [];
  const fixtures = [
    { url: '/api/v1/app/biz-aggregate/order/buyerOrderList/agg', payload: { status: 200, data: { orderList: [], lastId: 'l2', communityLastId: 'c2' } } },
    { url: '/api/v1/app/order-biz/buyerAppOrderQuery/queryDetail', payload: { status: 200, data: { basicOrderInfo: { subOrderNo: 'SUB-1' } } } },
    { url: '/api/v1/app/order-interface/trade/order/logistic/detail', payload: { status: 200, data: { logisticInfo: { waybillNo: 'T1' } } } },
  ];
  const responses = [];
  const { api, store } = loadCore(async (url, options) => {
    calls.push({ url, options });
    const index = calls.length - 1;
    const response = makeResponse(200, fixtures[index].payload);
    responses.push(response);
    return response;
  });
  store.set('dewuSession', { token: 'token-xyz', user: { userId: 'u1' } });

  const orders = await api.fetchOrders({ lastId: 'prev', communityLastId: 'comm', pageSize: 20 });
  assert.equal(calls[0].url, 'https://app.dewu.com' + fixtures[0].url);
  assert.equal(calls[0].options.headers.duloginToken, 'token-xyz');
  const ordersBody = JSON.parse(calls[0].options.body);
  assert.equal(ordersBody.type, '4');
  assert.equal(ordersBody.lastId, 'prev');
  assert.equal(ordersBody.communityLastId, 'comm');
  assert.equal(ordersBody.pageSize, 20);
  assert.equal(ordersBody.viewVersion, 'V2');
  assert.deepEqual(ordersBody.abTest, []);
  assert.deepEqual(ordersBody.extInfo, {});
  assert.equal(ordersBody.loginToken, 'token-xyz');
  assert.equal(ordersBody.newSign, expectedNewSign(ordersBody, 'token-xyz', '3f6d7a2c9b8e4f10a1b2c3d4e5f60718'));
  assert.deepEqual(plain(orders.data), fixtures[0].payload.data);
  assert.deepEqual(plain(orders.raw), fixtures[0].payload);
  assert.equal(orders.response, responses[0]);

  const detail = await api.fetchDetail('SUB-1');
  assert.equal(calls[1].url, 'https://app.dewu.com' + fixtures[1].url);
  const detailBody = JSON.parse(calls[1].options.body);
  assert.equal(detailBody.subOrderNo, 'SUB-1');
  assert.equal(detailBody.viewVersion, 'V2');
  assert.equal(detailBody.clientView, 'V2');
  assert.deepEqual(plain(detailBody.extInfo), {
    huanjia: '1',
    '550zhedie': '1',
    '564xuyuan': '0',
    '579_canyin_coupon': '2',
    preloadScene: '',
  });
  assert.ok(detailBody.newSign);
  assert.deepEqual(plain(detail.data), fixtures[1].payload.data);
  assert.deepEqual(plain(detail.raw), fixtures[1].payload);
  assert.equal(detail.response, responses[1]);

  const trace = await api.fetchTrace('SUB-1');
  assert.equal(calls[2].url, 'https://app.dewu.com' + fixtures[2].url);
  const traceBody = JSON.parse(calls[2].options.body);
  assert.equal(traceBody.subOrderNo, 'SUB-1');
  assert.deepEqual(plain(traceBody.extInfo), { '564xuyuan': '0', zhuom593: '1' });
  assert.ok(traceBody.newSign);
  assert.deepEqual(plain(trace.data), fixtures[2].payload.data);
  assert.deepEqual(plain(trace.raw), fixtures[2].payload);
  assert.equal(trace.response, responses[2]);
});

function reverseRotateByte(byte, shift, direction) {
  if (direction === 'ror') return ((byte >>> shift) | (byte << (8 - shift))) & 0xff;
  return ((byte << shift) | (byte >>> (8 - shift))) & 0xff;
}

// Inverse of the decoder (cphappy) for encoding a fixture. Direction at i is
// determined by the encoded byte at i+r, which is already known when walking
// backwards.
function encodeBgImage(plainText) {
  const input = new Uint8Array(Buffer.from(plainText, 'utf8'));
  const len = input.length;
  const r = (len % 77) + 1;
  const shift = (r % 6) + 1;
  const threshold = Math.min(Math.floor(len / (r + 1)) + r, len);
  const out = input.slice();
  for (let i = threshold - 1; i >= 0; i--) {
    const t = i + r < len ? out[i + r] : 0;
    const direction = (t & 1) === 0 ? 'rol' : 'ror';
    out[i] = reverseRotateByte(input[i], shift, direction);
  }
  return Buffer.from(out);
}

test('captcha start decrypts bgImage, serialize AES payload, verify computes cps', async () => {
  const plainImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=';
  const encodedImage = encodeBgImage(plainImage);
  const backend = [];
  let requests = [];
  const { api } = loadCore(async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith('/captcha/app_call')) {
      const callIndex = backend.length;
      backend.push('call');
      if (callIndex === 0) {
        return makeResponse(200, { code: 1, msg: 'ok', data: JSON.stringify({ bgImage: encodedImage.toString('base64url'), sw: '1' }) });
      }
      return makeResponse(200, { code: 1, msg: ' refreshed ', data: JSON.stringify({ bgImage: encodedImage.toString('base64url'), sw: '1' }) });
    }
    if (url.endsWith('/captcha/app_verify')) {
      backend.push('verify');
      return makeResponse(200, { code: 1, msg: 'verified', data: '' });
    }
    throw new Error('unexpected URL ' + url);
  });

  const started = await api.captchaStart('session-1', 'zh');
  assert.equal(requests[0].url, 'https://app.dewu.com/api/app/risk-stone-captcha/captcha/app_call');
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.headers.bcv, '1.3.6.261202');
  assert.equal(requests[0].options.headers.bcn, 'dewu');
  assert.equal(requests[0].options.headers.platform, 'android');
  assert.equal(requests[0].options.headers['Content-Type'], 'application/json');
  const startEnvelope = JSON.parse(requests[0].options.body);
  assert.deepEqual(Object.keys(startEnvelope), ['data']);
  const startPlain = JSON.parse(aesDecryptNode(Buffer.from(startEnvelope.data, 'base64url'), Buffer.from('809cae1737e0e2099f64e7267daae9d4', 'hex')).toString('utf8'));
  assert.equal(startPlain.type, '0');
  assert.equal(startPlain.sessionID, 'session-1');
  assert.equal(startPlain.lang, 'zh');
  assert.equal(startPlain.bcn, 'dewu');
  assert.equal(startPlain.platform, 'android');
  assert.equal(startPlain.bcv, '1.3.6.261202');
  assert.equal(started.data.lang, 'zh');
  assert.equal(started.data.data.sw, '1');
  assert.equal(started.data.data.bgImage, plainImage);
  assert.equal(started.raw.code, 1);

  const verified = await api.captchaVerify('session-1', 'zh', JSON.stringify({ sld: 'scroll-payload', sw: '1' }));
  assert.equal(requests[1].url, 'https://app.dewu.com/api/app/risk-stone-captcha/captcha/app_verify');
  const verifyEnvelope = JSON.parse(requests[1].options.body);
  const verifyPlain = JSON.parse(aesDecryptNode(Buffer.from(verifyEnvelope.data, 'base64url'), Buffer.from('809cae1737e0e2099f64e7267daae9d4', 'hex')).toString('utf8'));
  assert.equal(verifyPlain.bcn, 'dewu');
  assert.equal(verifyPlain.sessionID, 'session-1');
  assert.equal(verifyPlain.lang, 'zh');
  assert.equal(verifyPlain.sld, 'scroll-payload');
  assert.equal(verifyPlain.sw, '1');
  assert.ok(verifyPlain.dts);
  assert.ok(verifyPlain.cps);

  // Independent cps reconstruction:
  // MD5(sld) is AES-ECB/PKCS5 encrypted with the cps key, URL-safe base64 encoded,
  // appended with "&<flagA>&<flagB>", SHA-1 hex, then flagB hex and literal "1".
  const sortedParts = [
    md5HexNode('scroll-payload'),
    verifyPlain.a,
    verifyPlain.dss,
    verifyPlain.dtu,
    String(verifyPlain.dts),
  ].sort();
  const cpsSigned = sortedParts.join('&');
  const cpsCipher = aesEncryptNode(Buffer.from(cpsSigned, 'utf8'), Buffer.from([110, 16, 84, 82, 54, 76, 52, 11, 80, 71, 118, 98, 22, 69, 68, 65]));
  const cpsB64 = cpsCipher.toString('base64url').padEnd(Math.ceil(cpsCipher.toString('base64url').length / 4) * 4, '=');
  const cpsInput = cpsB64 + '&1&1';
  assert.equal(verifyPlain.cps, sha1HexNode(Buffer.from(cpsInput, 'utf8')) + '11');
  assert.equal(verified.data.lang, 'zh');
  assert.equal(verified.raw.code, 1);

  const refreshed = await api.captchaRefresh('session-1', 'en', JSON.stringify({ sld: 'refreshed-scroll' }));
  assert.equal(requests[2].url, 'https://app.dewu.com/api/app/risk-stone-captcha/captcha/app_call');
  const refreshEnvelope = JSON.parse(requests[2].options.body);
  const refreshPlain = JSON.parse(aesDecryptNode(Buffer.from(refreshEnvelope.data, 'base64url'), Buffer.from('809cae1737e0e2099f64e7267daae9d4', 'hex')).toString('utf8'));
  assert.equal(refreshPlain.type, '1');
  assert.equal(refreshPlain.sessionID, 'session-1');
  assert.equal(refreshPlain.lang, 'en');
  assert.equal(refreshPlain.sld, 'refreshed-scroll');
  assert.equal(refreshed.data.data.bgImage, plainImage);
});

test('captcha failure, network failure and logout behave', async () => {
  const { api, store } = loadCore(async () => makeResponse(200, { code: 1003, msg: 'bad captcha state', data: '' }));
  await assert.rejects(api.captchaStart('session-x', 'zh'), (error) => {
    assert.equal(error.code, 1003);
    assert.equal(error.msg, 'bad captcha state');
    assert.equal(error.raw.code, 1003);
    return true;
  });

  const network = loadCore(async () => { throw new Error('offline'); });
  await assert.rejects(network.api.fetchOrders({}), (error) => {
    assert.equal(error.status, 0);
    assert.equal(error.code, 0);
    assert.match(error.msg, /offline/);
    return true;
  });

  store.set('dewuSession', { token: 'old', user: { userId: 'u1' } });
  await api.logout();
  assert.equal(await api.session(), null);
  assert.equal(store.has('dewuSession'), false);
});
