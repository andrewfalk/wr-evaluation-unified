'use strict';
// electron/main/fs/plainArchive.js — 이전 전 평문 원본의 보관 폴더와 삭제 판정(REFACTORING_ROADMAP Phase 3 P3-23d)
//
// 구간 B 계획 4절 4단계(보관) · 6절(14일 자동 삭제)을 따른다. 아직 어디에도 연결하지 않는다(원칙 6).
//   plain-archive\manifest.json   보관 목록 — 항목별 sha256·보관 시각·지움 기록
//   plain-archive\<runId>\…       대조가 끝난 평문 원본(옛 구조 그대로)
// 보관: sha256을 다시 확인하고 같은 볼륨 이름 바꾸기로 옮긴 뒤, 옮긴 파일을 다시 해시해 대조한다(다르면 "새로 생긴 평문"으로 표시하고
// 삭제 대상에서 뺀다). 삭제 판정: 14일 · 시계가 뒤로 가지 않음 · 기한 경과를 서로 다른 두 번의 검사에서 봄 · 항목별 재확인.
const path = require('path');
const crypto = require('crypto');
const { ARCHIVE_DIR } = require('./storeState');

const MANIFEST_VERSION = 1;
const DAY_MS = 24 * 60 * 60 * 1000;
const ARCHIVE_KEEP_MS = 14 * DAY_MS;

const sha256Buf = (buf) => crypto.createHash('sha256').update(buf.toString('utf8'), 'utf8').digest('hex');

/** 보관 목록의 키: `plain-archive/<조각>/…`, 조각마다 비지 않고 '.'·'..'·'\'·':'가 아니다(드라이브 문자 포함). */
function isArchiveKey(k) {
  if (typeof k !== 'string' || k.includes('\\') || k.includes(':')) return false;
  const parts = k.split('/');
  return parts.length >= 3 && parts[0] === ARCHIVE_DIR && parts.every((p) => p !== '' && p !== '.' && p !== '..');
}

function emptyManifest() {
  return { v: MANIFEST_VERSION, items: {} };
}

/**
 * @param {{ atomic: object, fs?: typeof import('fs'), dataDir: string }} opts
 */
function createPlainArchive({ atomic, fs = require('fs'), dataDir }) {
  const archiveDir = path.join(dataDir, ARCHIVE_DIR);
  const manifestPath = path.join(archiveDir, 'manifest.json');

  /** @returns {{ state: 'absent' } | { state: 'ok', manifest: object } | { state: 'unreadable', reason: string }} */
  function readManifest() {
    const r = atomic.readStrict(manifestPath);
    if (r.state !== 'ok') return r;
    try {
      const m = JSON.parse(r.data.toString('utf8'));
      if (!m || m.v !== MANIFEST_VERSION || m.items === null || typeof m.items !== 'object' || Array.isArray(m.items)) return { state: 'unreadable', reason: 'shape' };
      // 항목 하나라도 객체가 아니면 목록 전체를 읽지 못함으로(옮기지도 지우지도 않는다)
      if (Object.values(m.items).some((e) => e === null || typeof e !== 'object' || Array.isArray(e))) return { state: 'unreadable', reason: 'shape' };
      // 키는 보관 폴더 아래의 상대 경로만('/' 구분, 빈 조각·'.'·'..'·'\' 없음) — 그 밖은 데이터 폴더 밖을 가리킬 수 있다
      if (Object.keys(m.items).some((k) => !isArchiveKey(k))) return { state: 'unreadable', reason: 'shape' };
      return { state: 'ok', manifest: m };
    } catch {
      return { state: 'unreadable', reason: 'json' };
    }
  }

  function writeManifest(manifest) {
    atomic.ensureDir(archiveDir);
    atomic.writeAtomic(manifestPath, `${JSON.stringify(manifest)}\n`);
  }

  /** 보관 경로(dataDir 기준 상대, '/' 구분). */
  const archiveRel = (runId, srcRel) => `${ARCHIVE_DIR}/${runId}/${srcRel}`;
  const abs = (rel) => path.join(dataDir, ...rel.split('/'));

  /** 파일의 sha256(UTF-8 글자 기준 — 저장소의 대조 해시와 같은 기준). 없으면 null, 읽지 못하면 던진다. */
  function hashFile(p) {
    const r = atomic.readStrict(p);
    if (r.state === 'absent') return null;
    if (r.state === 'unreadable') { const e = new Error(`read ${r.reason}`); e.code = r.reason; throw e; }
    return sha256Buf(r.data);
  }

  /**
   * 원본 하나를 보관한다(4절 4단계). manifest를 받아 고친 사본을 돌려준다(쓰기는 부른 쪽이 한 번에).
   * @returns {{ status: 'archived'|'already'|'changed'|'changed_after_move'|'duplicate'|'absent', manifest: object }}
   *   changed — 옮기기 전 해시가 다르다(원본은 그 자리에 둔다) · changed_after_move — 옮긴 뒤 해시가 다르다(보관 파일을 stray로) ·
   *   duplicate — 이미 보관한 경로에 원본이 다시 생겼다(원본은 그 자리에 둔다)
   */
  function archiveOriginal({ manifest, srcRel, kind, id, expectedSha, runId, now }) {
    const key = archiveRel(runId, srcRel);
    const src = abs(srcRel);
    const dst = abs(key);
    const m = { ...manifest, items: { ...manifest.items } };
    const srcSha = hashFile(src);
    if (srcSha === null) {
      // 앞선 실행이 옮기고 목록을 쓰기 전에 끊긴 경우: 보관 파일이 기대한 해시면 목록만 채운다
      const dstSha = atomic.existsStrict(dst) ? hashFile(dst) : null;
      if (dstSha === expectedSha && !m.items[key]) {
        m.items[key] = { srcRel, kind, id, runId, sha256: expectedSha, archivedAt: now };
        return { status: 'archived', manifest: m };
      }
      if (dstSha !== null && dstSha !== expectedSha && !m.items[key]) {
        // 옮긴 파일이 기대와 다른데(확인과 이름 바꾸기 사이에 바뀜) 목록을 쓰기 전에 끊겼다 — stray로 목록에 되살린다
        m.items[key] = { srcRel, kind, id, runId, sha256: dstSha, archivedAt: now, stray: true };
        return { status: 'changed_after_move', manifest: m };
      }
      return { status: m.items[key] ? 'already' : 'absent', manifest: m };
    }
    if (srcSha !== expectedSha) return { status: 'changed', manifest: m };
    // 이미 보관한(또는 보관한 뒤 지운) 경로에 원본이 다시 생겼다 — 보관 파일·지움 기록을 덮지 않고 원본을 그 자리에 둔다
    if (m.items[key] || atomic.existsStrict(dst)) return { status: 'duplicate', manifest: m };
    atomic.moveAside(src, dst);
    const movedSha = hashFile(dst);
    if (movedSha !== expectedSha) {
      m.items[key] = { srcRel, kind, id, runId, sha256: movedSha, archivedAt: now, stray: true };
      return { status: 'changed_after_move', manifest: m };
    }
    m.items[key] = { srcRel, kind, id, runId, sha256: expectedSha, archivedAt: now };
    return { status: 'archived', manifest: m };
  }

  /**
   * 삭제 판정(6절). 순수에 가깝다 — 파일은 읽기만 한다.
   * @param {{
   *   manifest: object, archive: { archivedAt: number|null, lastSeenAt: number|null, dueObservedAt: number[] },
   *   now: number, locked: boolean, unresolvedKeys: Set<string>, manual?: boolean,
   *   autoDisabled?: boolean,                           가져오기로 데이터를 바꾼 뒤(해석 ④) — 자동 삭제 없음
   *   evidenceFor: (entry) => ({ ok: true } | { ok: false, reason: string }),   항목별 3번 조건(암호화본·지움 기록·교체 사슬)
   * }} input
   * @returns {{ due: boolean, archive: object, deletable: string[], kept: Array<{ key: string, reason: string }> }}
   *   archive — lastSeenAt·dueObservedAt을 갱신한 값(부른 쪽이 메타에 쓴다)
   */
  function decideDeletion({ manifest, archive, now, locked, unresolvedKeys, manual = false, autoDisabled = false, evidenceFor }) {
    const arch = { archivedAt: archive.archivedAt ?? null, lastSeenAt: archive.lastSeenAt ?? null, dueObservedAt: [...(archive.dueObservedAt ?? [])] };
    const kept = [];
    const deletable = [];
    const keys = Object.keys(manifest.items).filter((k) => !manifest.items[k].deletedAt).sort();
    if (locked) return { due: false, archive: arch, deletable, kept: keys.map((key) => ({ key, reason: 'locked' })) };

    let due = manual;
    if (!manual) {
      const clockBack = arch.lastSeenAt !== null && now < arch.lastSeenAt;
      if (!clockBack) arch.lastSeenAt = now;
      const reached = arch.archivedAt !== null && now - arch.archivedAt >= ARCHIVE_KEEP_MS;
      if (clockBack || !reached || autoDisabled) {
        if (clockBack) arch.dueObservedAt = []; // 시계가 뒤로 갔으면 앞의 관찰을 믿지 않는다
        const reason = autoDisabled ? 'auto_disabled' : clockBack ? 'clock_back' : 'not_due';
        return { due: false, archive: arch, deletable, kept: keys.map((key) => ({ key, reason })) };
      }
      if (!arch.dueObservedAt.includes(now)) arch.dueObservedAt.push(now);
      due = arch.dueObservedAt.length >= 2;
      if (!due) return { due: false, archive: arch, deletable, kept: keys.map((key) => ({ key, reason: 'due_once' })) };
    }

    for (const key of keys) {
      const entry = manifest.items[key];
      const itemKey = entry.id ? `${entry.kind}/${entry.id}` : entry.kind;
      if (entry.stray) { kept.push({ key, reason: 'stray' }); continue; }
      // 그 항목 · 그 종류 전체(id 없는 미해결 — 목록 오류 등) · 알 수 없는 항목(store)이 미해결이면 남긴다
      if (unresolvedKeys.has(itemKey) || unresolvedKeys.has(entry.kind) || unresolvedKeys.has('store')) { kept.push({ key, reason: 'unresolved' }); continue; }
      let sha;
      try { sha = hashFile(abs(key)); } catch { kept.push({ key, reason: 'archive_unreadable' }); continue; }
      if (sha === null) { kept.push({ key, reason: 'archive_missing' }); continue; }
      if (sha !== entry.sha256) { kept.push({ key, reason: 'archive_changed' }); continue; }
      const ev = evidenceFor(entry);
      if (!ev.ok) { kept.push({ key, reason: ev.reason }); continue; }
      deletable.push(key);
    }
    return { due, archive: arch, deletable, kept };
  }

  /**
   * 판정을 통과한 보관 파일을 지운다 — 지우기 직전에 해시를 다시 확인한다. manifest 사본에 지움 기록을 남겨 돌려준다.
   * @returns {{ deleted: string[], skipped: Array<{ key: string, reason: string }>, manifest: object }}
   */
  function deleteArchived({ manifest, keys, now, by }) {
    const m = { ...manifest, items: { ...manifest.items } };
    const deleted = [];
    const skipped = [];
    for (const key of keys) {
      const entry = m.items[key];
      if (!entry || entry.deletedAt) { skipped.push({ key, reason: 'not_listed' }); continue; }
      let sha;
      try { sha = hashFile(abs(key)); } catch { skipped.push({ key, reason: 'archive_unreadable' }); continue; }
      if (sha !== entry.sha256) { skipped.push({ key, reason: sha === null ? 'archive_missing' : 'archive_changed' }); continue; }
      try {
        fs.unlinkSync(abs(key));
      } catch (err) {
        skipped.push({ key, reason: err?.code || 'EIO' });
        continue;
      }
      m.items[key] = { ...entry, deletedAt: now, deletedBy: by };
      deleted.push(key);
    }
    return { deleted, skipped, manifest: m };
  }

  return { archiveDir, manifestPath, readManifest, writeManifest, archiveOriginal, decideDeletion, deleteArchived, archiveRel, hashFile };
}

module.exports = { createPlainArchive, emptyManifest, ARCHIVE_KEEP_MS, DAY_MS };
