'use strict';
// scripts/lib/fakeElectron.cjs
// 설치본(electron/)의 감사 코드를 Electron 없이 Node에서 돌리기 위한 가짜 `electron` 모듈 — 단위 테스트
// (electron/__tests__/)와 Tier-3 실서버 확인(scripts/tier3/emr-audit-smoke.mjs)이 함께 쓴다. 시험용이다.
//
// - app.getPath('userData') → 넘긴 폴더("PC" 하나 = Windows 사용자 프로필 하나)
// - safeStorage → DPAPI 대신 시험용 접두사(암호화가 아니다)
// - net.request → 넘긴 send 함수로 보내고 Electron과 같은 이벤트(response·data·end·error)를 낸다
// - loadShellModule() → 지정한 폴더의 모듈 캐시를 비우고(= 앱 재시작) require('electron')만 가짜로 바꿔 불러온다
const Module = require('module');
const path = require('path');
const { EventEmitter } = require('events');

const SAFE_PREFIX = 'fake-dpapi:';
// 실제 Electron 22가 열쇠가 맞지 않는 암호문에 던지는 오류 문구(S0 1번 실측 — P3-23a)
const DECRYPT_ERROR_MESSAGE = 'Error while decrypting the ciphertext provided to safeStorage.decryptString.';
// 열쇠를 구분하는 암호문의 접두사 — 기본 접두사와 겹치지 않는다(기본 모드의 평문이 무엇이든 예전처럼 풀리게)
const KEYED_PREFIX = 'fake-dpapi-k:';

/**
 * 가짜 safeStorage. 옵션이 없으면 예전 그대로다(접두사 + 평문, 열쇠 구분 없음).
 * - keyId: 지금 열쇠를 돌려주는 함수. 주면 암호문이 별도 접두사(KEYED_PREFIX + 열쇠 + ':')로 시작하고, 열쇠가 바뀐 뒤에는
 *   옛 암호문이 실제와 같은 문구로 풀리지 않는다("Local State가 바뀜·없어짐" 흉내). 기본 접두사의 암호문(옵션 없이 쓴 것)은
 *   열쇠와 상관없이 예전처럼 풀린다. 열쇠 접두사의 암호문을 keyId 없이 풀면 실패한다.
 * - encryptError / decryptError: 부를 때마다 확인해 Error를 돌려주면 그것을 던진다(null·undefined면 정상).
 * @param {{ available?: () => boolean, keyId?: () => string, encryptError?: () => (Error|null|undefined),
 *           decryptError?: () => (Error|null|undefined) }} [opts]
 */
function createFakeSafeStorage(opts = {}) {
  const available = opts.available ?? (() => true);
  const keyTag = (id) => `${KEYED_PREFIX}${encodeURIComponent(id)}:`;
  return {
    isEncryptionAvailable: () => available(),
    encryptString: (plain) => {
      const err = opts.encryptError?.();
      if (err) throw err;
      return Buffer.from((opts.keyId ? keyTag(opts.keyId()) : SAFE_PREFIX) + plain, 'utf8');
    },
    decryptString: (cipher) => {
      const err = opts.decryptError?.();
      if (err) throw err;
      const s = Buffer.from(cipher).toString('utf8');
      if (s.startsWith(SAFE_PREFIX)) return s.slice(SAFE_PREFIX.length); // 예전 그대로
      if (s.startsWith(KEYED_PREFIX)) {
        const tag = opts.keyId ? keyTag(opts.keyId()) : null;
        if (!tag || !s.startsWith(tag)) throw new Error(DECRYPT_ERROR_MESSAGE);
        return s.slice(tag.length);
      }
      throw new Error('fake safeStorage: cannot decrypt');
    },
  };
}

/**
 * @param {{
 *   userDataDir: string,
 *   send: (req: { url: string, method: string, headers: Record<string, string>, body: Buffer }) =>
 *     Promise<{ status: number, body: string, headers?: Record<string, string> }>,
 *   encryptionAvailable?: () => boolean,
 *   safeStorage?: Parameters<typeof createFakeSafeStorage>[0],  열쇠 바뀜·예외 흉내(createFakeSafeStorage). available이 없으면 encryptionAvailable을 쓴다.
 * }} options  send가 reject하면 net 요청의 'error' 이벤트가 된다(네트워크 오류).
 */
function createFakeElectron(options) {
  const { userDataDir, send } = options;
  const encryptionAvailable = options.encryptionAvailable ?? (() => true);
  const safeStorage = createFakeSafeStorage({ available: encryptionAvailable, ...(options.safeStorage ?? {}) });

  function request({ url, method = 'GET' }) {
    const req = new EventEmitter();
    const headers = {};
    const chunks = [];
    let aborted = false;
    req.setHeader = (k, v) => { headers[k] = String(v); };
    req.write = (chunk) => { chunks.push(Buffer.from(chunk)); };
    req.abort = () => {
      if (aborted) return;
      aborted = true;
      req.emit('abort');
    };
    req.end = () => {
      Promise.resolve()
        .then(() => send({ url, method, headers, body: Buffer.concat(chunks) }))
        .then((res) => {
          if (aborted) return;
          const r = new EventEmitter();
          r.statusCode = res.status;
          r.headers = res.headers ?? {};
          req.emit('response', r);
          if (res.body) r.emit('data', Buffer.from(res.body));
          r.emit('end');
        }, (err) => {
          if (!aborted) req.emit('error', err instanceof Error ? err : new Error(String(err)));
        });
    };
    return req;
  }

  return {
    app: {
      getPath(name) {
        if (name !== 'userData') throw new Error(`fake electron: app.getPath('${name}') is not supported`);
        return userDataDir;
      },
    },
    safeStorage,
    net: { request },
  };
}

/**
 * shellDir의 모듈을 새로 불러온다(같은 폴더의 require 캐시를 먼저 비운다). 불러오는 동안만 require('electron')이
 * fake를 돌려준다 — 모듈은 불러올 때 받은 fake를 계속 쓴다.
 */
function loadShellModule(shellDir, fileName, fake) {
  const dir = path.resolve(shellDir) + path.sep;
  for (const key of Object.keys(require.cache)) if (key.startsWith(dir)) delete require.cache[key];
  const originalLoad = Module._load;
  Module._load = function load(request, parent, isMain) {
    if (request === 'electron') return fake;
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return require(path.join(dir, fileName));
  } finally {
    Module._load = originalLoad;
  }
}

module.exports = { createFakeElectron, createFakeSafeStorage, loadShellModule, SAFE_PREFIX, KEYED_PREFIX, DECRYPT_ERROR_MESSAGE };
