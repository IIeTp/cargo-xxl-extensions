import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const coreSource = ['dewu-storage','dewu-orders','dewu-core'].map(file=>fs.readFileSync(fileURLToPath(new URL('../firefox/'+file+'.js', import.meta.url)), 'utf8')).join('\n');
const plain = (value) => JSON.parse(JSON.stringify(value));

function makeResponse(status, payload, ok = status >= 200 && status < 300, headers = {}) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const normalized = {};
  for (const [key, value] of Object.entries(headers)) normalized[key.toLowerCase()] = value;
  const response = {
    status,
    ok,
    headers: { get: (name) => (Object.prototype.hasOwnProperty.call(normalized, String(name).toLowerCase()) ? normalized[String(name).toLowerCase()] : null) },
    text: async () => text,
  };
  response.__body = text;
  return response;
}

function loadCore(fetchImpl, store = new Map()) {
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
    'Content-Type', 'SK', 'User-Agent', 'X-Auth-Token', 'appId', 'cookieToken', 'dhwapp', 'dps',
    'duchannel', 'dudeviceBrand', 'dudeviceTrait', 'duloginToken', 'duplatform', 'duv',
    'edk', 'emu', 'humeChannel', 'isProxy', 'isRoot', 'shumeiid', 'timestamp',
  ].sort());
  assert.equal(captured.options.headers.dhwapp, 'dewu');
  assert.equal(captured.options.headers.appId, 'duapp');
  assert.equal(captured.options.headers.duplatform, 'android');
  assert.equal(captured.options.headers.duv, '6.7.0');
  assert.equal(captured.options.headers.duloginToken, '');
  assert.equal(captured.options.headers.cookieToken, '');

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

  // Password ciphertext is lowercase hex + _1 of the manually padded phone (no auto padding).
  assert.match(body.userName, /^[0-9a-f]+_1$/);
  const rawCipher = Buffer.from(body.userName.slice(0, -2), 'hex');
  assert.equal(rawCipher.length, 16);
  const decipher = crypto.createDecipheriv('aes-128-ecb', Buffer.from('mobile0123456789', 'ascii'), null);
  decipher.setAutoPadding(false);
  const decrypted = Buffer.concat([decipher.update(rawCipher), decipher.final()]);
  assert.equal(decrypted.subarray(0, 11).toString('utf8'), '13800138000');
  for (let i = 11; i < 16; i++) assert.equal(decrypted[i], 5);

  assert.equal(await api.session().then((s) => s.token), 'token-123');
  assert.deepEqual(plain(store.get('dewuLogin')), {token:'token-123',user:{userId:'u1'}});
});

test('a fresh context restores only the minimal Dewu account and logout persists', async () => {
  const first = loadCore(async () => makeResponse(200, {
    status:200, data:{loginInfo:{loginToken:'test-session'},userInfo:{userId:24,profile:'excluded',phone:'excluded'}}
  }));
  await first.api.loginWithCode({phone:'00000000000',code:'000000'});
  const next = loadCore(undefined, first.store);
  assert.deepEqual(plain(await next.api.session()), {token:'test-session',user:{userId:24}});
  assert.equal(first.store.size, 1);
  assert.ok(!JSON.stringify([...first.store]).includes('excluded'));
  await next.api.logout();
  assert.equal(await loadCore(undefined, first.store).api.session(), null);
});

test('only explicit expiry on order calls clears the matching account', async () => {
  const retained = {token:'synthetic',user:{userId:24}};
  for (const [status, payload, expire] of [
    [401, '', true], [200,{status:401},true], [200,{code:'401'},true],
    [200,{code:'SESSION_EXPIRED'},true], [200,{status:403,msg:'登录已过期，请重新登录'},true],
    [403,{status:403,msg:'登录已失效'},true], [403,{status:403,msg:'Forbidden'},false], [429,{status:429},false],
    [503,{code:401},false], [200,{status:485,msg:'需要验证'},false], [0,{},false]
  ]) {
    for (const method of ['fetchOrders','fetchDetail','fetchTrace']) {
      const {api,store}=loadCore(async()=>{
        if (!status) throw Error('offline');
        return makeResponse(status,payload);
      });
      store.set('dewuLogin',retained);
      await assert.rejects(api[method]('fixture'),error=>!!error.sessionExpired===expire);
      assert.equal(!!await api.session(),!expire,method+' HTTP '+status);
    }
  }
});

test('a stale response cannot remove a newer login',async()=>{
  const {api,store}=loadCore(async()=>{
    store.set('dewuLogin',{token:'replacement',user:null});
    return makeResponse(401,{});
  });
  store.set('dewuLogin',{token:'previous',user:null});
  await assert.rejects(api.fetchOrders({}),err=>!err.sessionExpired);
  assert.equal((await api.session()).token,'replacement');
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
  store.set('dewuLogin', { token: 'token-xyz', user: { userId: 'u1' } });

  const orders = await api.fetchOrders({ lastId: 'prev', communityLastId: 'comm', pageSize: 20 });
  assert.equal(calls[0].url, 'https://app.dewu.com' + fixtures[0].url);
  assert.equal(calls[0].options.headers.duloginToken, 'token-xyz');
  assert.equal(calls[0].options.headers.cookieToken, 'token-xyz');
  const ordersBody = JSON.parse(calls[0].options.body);
  assert.equal(ordersBody.type, '4');
  assert.equal(ordersBody.lastId, 'prev');
  assert.equal(ordersBody.communityLastId, 'comm');
  assert.equal(ordersBody.pageSize, 20);
  assert.equal(ordersBody.viewVersion, 'V2');
  assert.deepEqual(ordersBody.abTest, []);
  assert.deepEqual(ordersBody.extInfo, {});
  assert.equal(Object.prototype.hasOwnProperty.call(ordersBody, 'filterOption'), false);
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

test('sanwa crypto matches synthetic fixtures and roundtrips', async () => {
  const { api } = loadCore(async () => { throw new Error('offline'); });
  const sw = api.sanwa;
  const state = '11111111-2222-4333-8444-555555555555';
  const key16 = Uint8Array.from({ length: 16 }, (_, i) => i);
  const encrypted = sw.achillesEncrypt('hello synthetic', { state36: state, key16, block16: false });
  assert.equal(encrypted.state36, state);
  assert.equal(encrypted.metaText, 'param\x1f' + state + '\x1eversion\x1f1\x1eplatform\x1fandroid\x1eec\x1f1');
  assert.equal(encrypted.meta64, 'cGFyYW0fMTExMTExMTEtMjIyMi00MzMzLTg0NDQtNTU1NTU1NTU1NTU1HnZlcnNpb24fMR5wbGF0Zm9ybR9hbmRyb2lkHmVjHzE=');
  assert.equal(encrypted.hash, '1F831A9B2F3D1CF7644F34F0A4F1F8E4');
  assert.equal(
    Buffer.from(encrypted.bytes).toString('hex'),
    '31463833314139423246334431434637363434463334463041344631463845342e63474679595730664d5445784d5445784d5445744d6a49794d6930304d7a4d7a4c5467304e4451744e5455314e5455314e5455314e545531486e5a6c636e4e70623234664d523577624746305a6d397962523968626d527962326c6b486d566a487a453d2e9ebdb444943d31c46e756a66706c6506000102030405060708090a0b0c0d0e0f'
  );
  const decrypted = sw.achillesDecrypt(encrypted.bytes, { mode: 'trailer' });
  assert.equal(decrypted.text, 'hello synthetic');
  assert.equal(decrypted.state36, state);
  assert.deepEqual(Array.from(decrypted.key16), Array.from(key16));
  const tampered = Buffer.from(encrypted.bytes);
  tampered[0] = tampered[0] === 0x30 ? 0x31 : 0x30;
  assert.throws(() => sw.achillesDecrypt(new Uint8Array(tampered), { mode: 'trailer' }), /hash mismatch/);

  const response = sw.encodeResponse('{"ok":true}', { state36: state });
  assert.equal(response.data, '34EWiEciwdnVa7PycXhi8qEIwuP4A7Y63bOV3hJD4HAfsWqdCGr2Du3n_6ogxHMIXQ==');
  assert.equal(Buffer.from(response.bytes).toString('hex'), 'df8116884722c1d9d56bb3f2717862f2a108c2e3f803b63addb395de1243e0701fb16a9d086af60eede7ffaa20c473085d');
  const plainResponse = sw.heraclesDecrypt(response.bytes);
  assert.equal(plainResponse.text, '{"ok":true}');
  assert.equal(plainResponse.state36, state);
  assert.throws(() => sw.heraclesDecrypt(new Uint8Array([0, 1, 2])), /invalid Sanwa response/);
  const wrongMarker = Buffer.from(response.bytes);
  wrongMarker[32] = 0x1e;
  assert.throws(() => sw.heraclesDecrypt(new Uint8Array(wrongMarker)), /invalid Sanwa response/);

  const ivEncrypted = sw.achillesEncrypt('iv key path', { state36: state, key16: null, block16: false });
  assert.equal(sw.achillesDecrypt(ivEncrypted.bytes, { mode: 'iv' }).text, 'iv key path');

  const phoneCipher = sw.encryptPhone('00000000000');
  assert.match(phoneCipher, /^[0-9a-f]+_1$/);
  assert.equal(phoneCipher.length, 34);
});

test('sendCaptcha signs the achilles form and posts with sks header', async () => {
  let captured;
  const { api } = loadCore(async (url, options) => {
    captured = { url, options };
    return makeResponse(200, { code: 200, data: 'opaque-response', status: 200 });
  });
  const result = await api.sendCaptcha({ phone: '00000000000', countryCode: 86 });
  assert.equal(result.ok, true);
  assert.equal(result.status, 200);
  assert.equal(result.raw.code, 200);
  assert.equal(captured.options.method, 'POST');
  assert.equal(captured.options.headers.sks, '1,adwx');
  assert.equal(captured.options.headers['Content-Type'], 'application/x-www-form-urlencoded; charset=utf-8');
  const url = new URL(captured.url);
  assert.equal(url.origin + url.pathname, 'https://app.dewu.com/api/v1/app/user/ice/user/sendCaptcha');
  assert.deepEqual([...url.searchParams.keys()], ['newSign']);
  const newSign = url.searchParams.get('newSign');
  assert.match(newSign, /^[0-9a-f]{32}$/);

  const ts = captured.options.headers.timestamp;
  const paddedPhone = Buffer.concat([Buffer.from('00000000000', 'ascii'), Buffer.from([5, 5, 5, 5, 5])]);
  const mobile = aesEncryptNode(paddedPhone, Buffer.from('mobile0123456789', 'ascii'), false).toString('hex') + '_1';
  const uuid = '3f6d7a2c9b8e4f10a1b2c3d4e5f60718';
  const newSignMap = {
    msgType: '0', typeId: '1', riskTypeId: '1', mobile, countryCode: '86', cipherParam: 'mobile',
    uuid, platform: 'android', v: '6.7.0', loginToken: '', timestamp: String(ts),
  };
  assert.equal(newSign, expectedNewSign(newSignMap, '', uuid));

  const signMap = {
    typeId: '1', riskTypeId: '1', mobile, countryCode: '86', cipherParam: 'mobile',
    uuid, platform: 'android', v: '6.7.0', loginToken: '',
  };
  const signSource = Object.keys(signMap).sort().map((key) => key + signMap[key]).join('') + '3542e676b4c80983f6131cdfe577ac9b';
  const expectedSign = md5HexNode(Buffer.from(signSource, 'utf8'));

  const body = captured.options.body;
  assert.ok(body.startsWith('data='));
  const encoded = body.slice(5);
  assert.match(encoded, /^[A-Za-z0-9_-]+=*$/);
  const envelope = Buffer.from(encoded, 'base64url');
  const parsedEnvelope = api.sanwa.achillesDecrypt(new Uint8Array(envelope), { mode: 'trailer' });
  const expectedForm = 'msgType=0&typeId=1&riskTypeId=1&mobile=' + mobile +
    '&countryCode=86&cipherParam=mobile&sign=' + expectedSign;
  assert.equal(parsedEnvelope.text, expectedForm);
  assert.equal(parsedEnvelope.metaText, 'param\x1f' + parsedEnvelope.state36 + '\x1eversion\x1f1\x1eplatform\x1fandroid\x1eec\x1f1');
  const key32 = Buffer.from(Array.from(api.sanwa.deriveKey32(parsedEnvelope.state36)));
  const hash = crypto.createHash('md5').update(Buffer.concat([parsedEnvelope.cipherblob, key32])).digest('hex').toUpperCase();
  assert.equal(envelope.subarray(0, 32).toString('ascii'), hash);
});

test('sendCaptcha throws structured errors on non-200', async () => {
  const { api } = loadCore(async () => makeResponse(400, { code: 400, msg: 'bad sign', status: 400 }, false));
  await assert.rejects(api.sendCaptcha({ phone: '00000000000', countryCode: 86 }), (error) => {
    assert.equal(error.status, 400);
    assert.equal(error.code, 400);
    assert.equal(error.msg, 'bad sign');
    assert.equal(error.raw.code, 400);
    return true;
  });
});

test('loginWithCode signs code login and parses 485 captcha error', async () => {
  let captured;
  const { api } = loadCore(async (url, options) => {
    captured = { url, options };
    return makeResponse(485, {
      code: 485,
      msg: '请校验验证码',
      data: { resultCode: 485, sessionId: 'synthetic-session', type: 2 },
      status: 485,
    }, false);
  });
  await assert.rejects(api.loginWithCode({ phone: '00000000000', code: '000000', countryCode: 86 }), (error) => {
    assert.equal(error.status, 485);
    assert.equal(error.code, 485);
    assert.equal(error.msg, '请校验验证码');
    assert.deepEqual(plain(error.captcha), { sessionId: 'synthetic-session', type: 2 });
    assert.equal(error.raw.status, 485);
    return true;
  });
  assert.equal(captured.url, 'https://app.dewu.com/api/v1/app/user_core/users/unionLogin');
  assert.equal(captured.options.method, 'POST');
  const body = JSON.parse(captured.options.body);
  assert.equal(body.code, '000000');
  assert.equal(body.type, 'code');
  assert.equal(body.countryCode, 86);
  assert.equal(body.cipherParam, 'userName');
  assert.match(body.userName, /^[0-9a-f]+_1$/);
  assert.equal(body.newSign, expectedNewSign(body, '', '3f6d7a2c9b8e4f10a1b2c3d4e5f60718'));
});

test('loginWithCode decrypts Sanwa response and persists session', async () => {
  const { api, store } = loadCore(async () => {
    const payload = {
      domain: 'user-interfaces',
      code: 200,
      msg: 'success',
      status: 200,
      data: {
        userInfo: { userId: 42, userName: 'tester' },
        loginInfo: { loginToken: 'synthetic-token' },
        next: 0,
        isRegister: 0,
        hitGray: false,
      },
    };
    const encoded = api.sanwa.encodeResponse(JSON.stringify(payload), { state36: '11111111-2222-4333-8444-555555555555' });
    return makeResponse(200, { code: 200, status: 200, data: encoded.data }, true, { sks: '1,0,0' });
  });
  const result = await api.loginWithCode({ phone: '00000000000', code: '123456', countryCode: 86 });
  assert.equal(result.token, 'synthetic-token');
  assert.equal(result.user.userId, 42);
  assert.equal(result.user.userName, 'tester');
  assert.equal(result.raw.msg, 'success');
  assert.equal(result.raw.status, 200);
  assert.equal(typeof result.rawWire.data, 'string');
  assert.equal(await api.session().then((s) => s.token), 'synthetic-token');
  assert.equal(store.get('dewuLogin').token, 'synthetic-token');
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

  store.set('dewuLogin', { token: 'old', user: { userId: 'u1' } });
  await api.logout();
  assert.equal(await api.session(), null);
  assert.equal(store.has('dewuLogin'), false);
});
