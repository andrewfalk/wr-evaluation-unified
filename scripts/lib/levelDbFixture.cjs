'use strict';
// scripts/lib/levelDbFixture.cjs
// 옛 무릎 프로그램(wr-evaluation)의 Chromium localStorage(LevelDB) 조각을 시험용으로 만든다 — 메인 프로세스의
// load-legacy-data(옛 앱 가져오기) 특성화(electron/__tests__/mainLegacyImport.characterization.test.js)가 쓴다.
// 실제 LevelDB를 흉내 내는 최소 모양만: WAL(.log) 블록(32KB) · 레코드 머리(7바이트: 검사합 4 · 길이 2 · 종류 1) ·
// 배치(순번 8 · 개수 4 · 항목들), 값은 1바이트 접두사 + UTF-16LE. SSTable(.ldb)은 키 글자 뒤에 UTF-16LE JSON을 그대로 둔다.
const BLOCK_SIZE = 32768;
const HEADER_SIZE = 7;
const RECORD = { FULL: 1, FIRST: 2, MIDDLE: 3, LAST: 4 };
const LEGACY_KEY = 'wrEvaluationSavedItems';

function varint(n) {
  const out = [];
  let v = n;
  while (v >= 0x80) { out.push((v & 0x7f) | 0x80); v >>>= 7; }
  out.push(v);
  return Buffer.from(out);
}

/** localStorage 키: Chromium은 "_<origin>\x00\x01<키>" 모양으로 저장한다. */
const storageKey = (key, origin = 'file://') => Buffer.from(`_${origin}\u0000\u0001${key}`, 'latin1');
/** localStorage 값: 1바이트 접두사(0 = UTF-16LE) + UTF-16LE 글자. */
const storageValue = (text) => Buffer.concat([Buffer.from([0]), Buffer.from(text, 'utf16le')]);

/**
 * @param {Array<{ type: 'put' | 'delete', key: Buffer, value?: Buffer }>} entries
 */
function batch(entries, sequence = 1) {
  const head = Buffer.alloc(12);
  head.writeUInt32LE(sequence, 0);
  head.writeUInt32LE(entries.length, 8);
  const parts = [head];
  for (const e of entries) {
    parts.push(Buffer.from([e.type === 'put' ? 1 : 0]), varint(e.key.length), e.key);
    if (e.type === 'put') parts.push(varint(e.value.length), e.value);
  }
  return Buffer.concat(parts);
}

function record(type, data) {
  const head = Buffer.alloc(HEADER_SIZE);
  head.writeUInt16LE(data.length, 4);
  head[6] = type;
  return Buffer.concat([head, data]);
}

/** 배치 하나를 레코드 하나(FULL)로. */
const walFull = (batchBuf) => record(RECORD.FULL, batchBuf);

/** 배치 하나를 같은 블록 안의 FIRST·MIDDLE…·LAST 레코드로 쪼갠다(pieces 조각). */
function walFragmented(batchBuf, pieces = 3) {
  const size = Math.ceil(batchBuf.length / pieces);
  const out = [];
  for (let i = 0; i < pieces; i += 1) {
    const chunk = batchBuf.subarray(i * size, Math.min((i + 1) * size, batchBuf.length));
    const type = i === 0 ? RECORD.FIRST : i === pieces - 1 ? RECORD.LAST : RECORD.MIDDLE;
    out.push(record(type, chunk));
  }
  return Buffer.concat(out);
}

/**
 * 배치 하나를 여러 블록에 걸치게: 블록마다 레코드 하나가 블록을 꽉 채우고(FIRST · MIDDLE…), 마지막 조각은 LAST.
 * 실제 LevelDB처럼 어떤 레코드도 32KB 블록 경계를 넘지 않는다.
 */
function walAcrossBlocks(batchBuf) {
  const perBlock = BLOCK_SIZE - HEADER_SIZE;
  if (batchBuf.length <= perBlock * 2) throw new Error('levelDbFixture: 세 블록 이상에 걸칠 만큼 긴 배치가 필요하다');
  const out = [];
  for (let start = 0; start < batchBuf.length; start += perBlock) {
    const end = Math.min(start + perBlock, batchBuf.length);
    const type = start === 0 ? RECORD.FIRST : end === batchBuf.length ? RECORD.LAST : RECORD.MIDDLE;
    out.push(record(type, batchBuf.subarray(start, end)));
  }
  return Buffer.concat(out);
}

/** .ldb(SSTable) 흉내: 앞뒤 잡음 사이에 키 글자와 UTF-16LE 값. */
function ldbRaw(key, text) {
  return Buffer.concat([
    Buffer.from([0x00, 0x13, 0x37, 0x42, 0x00]),
    Buffer.from(key, 'ascii'),
    Buffer.from([0x05, 0x00, 0x01]),
    Buffer.from(text, 'utf16le'),
    Buffer.from([0xff, 0xee, 0x00]),
  ]);
}

module.exports = {
  BLOCK_SIZE, LEGACY_KEY, storageKey, storageValue, batch, walFull, walFragmented, walAcrossBlocks, ldbRaw,
};
