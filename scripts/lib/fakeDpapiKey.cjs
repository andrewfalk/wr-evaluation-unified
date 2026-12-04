'use strict';
// scripts/lib/fakeDpapiKey.cjs — 시험용 Local State 열쇠 칸 값(지어낸 것 — 실제 열쇠·실제 보호 자료 아님)
//
// 구조만 DPAPI 보호 자료(CryptProtectData 출력)와 같게 만든다: 버전 1 · 공급자 GUID · 길이 칸들이 끝까지 맞아떨어진다.
// 내용은 0과 'x'로 채운다. storeRuntime.localStateKeyOnDisk가 구조를 확인하므로 시험·하네스가 이 값을 쓴다.

const PROVIDER = Buffer.from('d08c9ddf0115d1118c7a00c04fc297eb', 'hex');

const u32 = (v) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v >>> 0, 0);
  return b;
};
const fill = (n) => Buffer.alloc(n, 'x');

/** 구조가 온전한 지어낸 보호 자료 */
function fakeDpapiBlob() {
  return Buffer.concat([
    u32(1), PROVIDER, // 버전 · 공급자
    u32(1), Buffer.alloc(16), u32(0), // 마스터 키 버전 · GUID · 플래그
    u32(2), Buffer.alloc(2), // 설명(빈 UTF-16 문자열)
    u32(0x6610), u32(256), u32(32), fill(32), u32(0), // 암호 알고리즘 · 길이 · 솔트 · HMAC 키(없음)
    u32(0x800e), u32(512), u32(32), fill(32), // 해시 알고리즘 · 길이 · HMAC2 키
    u32(48), fill(48), // 자료
    u32(64), fill(64), // 서명
  ]);
}

/** Local State os_crypt.encrypted_key 값 — base64('DPAPI' + 보호 자료) */
function fakeLocalStateKey() {
  return Buffer.concat([Buffer.from('DPAPI', 'latin1'), fakeDpapiBlob()]).toString('base64');
}

module.exports = { fakeDpapiBlob, fakeLocalStateKey };
