// bcrypt hash vectors (REFACTORING_ROADMAP Phase 4, P4-15). The hashes below were made with bcrypt 5.1.1
// before the upgrade to bcrypt 6, from test-only strings (ASCII, Hangul, longer than 72 bytes; cost 4 and
// 12). Stored account hashes come from the old version, so the new one must give the same true/false for
// every compare: right password, wrong password, and — for input longer than 72 bytes — a password that
// differs only after byte 72 (bcrypt uses the first 72 bytes). Do not regenerate these hashes.
import bcrypt from 'bcrypt';
import { describe, expect, it } from 'vitest';
import { DUMMY_HASH } from '../LocalDbAuthProvider';

const ASCII = 'vector-ascii-Pw1!';
const HANGUL = '시험용-비밀번호-가나다1!';
const OVER_72 = 'vector-long-0123456789-'.repeat(4); // 92 bytes

const VECTORS = [
  { label: 'ascii cost 4', password: ASCII, cost: 4, hash: '$2b$04$/X65nA7DaFIGh4BxgG5p7.0/LHuYZ01W/XiN9RpKgZbinU1cRPwV.' },
  { label: 'ascii cost 12', password: ASCII, cost: 12, hash: '$2b$12$d/rZm791fnkoq4I1.pF9B.aoCEg8RnFZvZhjfuf8POJcSYXBI3Mz6' },
  { label: 'hangul cost 4', password: HANGUL, cost: 4, hash: '$2b$04$yzILKimdtUeVdcPMLhDA0ePeF.x/So2ghKXUtJBBGP.qweMngkSem' },
  { label: 'hangul cost 12', password: HANGUL, cost: 12, hash: '$2b$12$AKSzOeW3yzPOfaZn79qgguwuAchj7qDnDmoDhjJ8cVlwdwNn/FtsG' },
  { label: 'over 72 bytes cost 4', password: OVER_72, cost: 4, hash: '$2b$04$1AhV3gYfz.08F9vcQlXcFOKlVRK1X59tLEcddDu8FQ7Qx6SaLIKX.' },
  { label: 'over 72 bytes cost 12', password: OVER_72, cost: 12, hash: '$2b$12$KGoXCCrODEz87sBIehkHwezagaF.W.isJu8ja3Vdb1/9wdUmbRnz6' },
];

// Same length, one character changed inside the first 72 bytes.
function wrongPassword(password: string): string {
  const i = 3;
  return password.slice(0, i) + (password[i] === 'X' ? 'Y' : 'X') + password.slice(i + 1);
}

describe('bcrypt hash vectors made with bcrypt 5.1.1', () => {
  it('fixture strings have the intended byte lengths', () => {
    expect(Buffer.byteLength(ASCII)).toBe(17);
    expect(Buffer.byteLength(HANGUL)).toBe(34);
    expect(Buffer.byteLength(OVER_72)).toBe(92);
  });

  it.each(VECTORS)('$label: right password true, wrong password false', async ({ password, cost, hash }) => {
    expect(bcrypt.getRounds(hash)).toBe(cost);
    expect(await bcrypt.compare(password, hash)).toBe(true);
    expect(await bcrypt.compare(wrongPassword(password), hash)).toBe(false);
    expect(await bcrypt.compare('', hash)).toBe(false);
  });

  it.each(VECTORS.filter((v) => v.password === OVER_72))('$label: only the first 72 bytes count', async ({ password, hash }) => {
    const sameFirst72 = password.slice(0, 72) + 'a different tail';
    expect(await bcrypt.compare(sameFirst72, hash)).toBe(true);
    expect(await bcrypt.compare(password.slice(0, 71), hash)).toBe(false);
  });

  it.each(VECTORS)('$label: compareSync agrees', ({ password, hash }) => {
    expect(bcrypt.compareSync(password, hash)).toBe(true);
    expect(bcrypt.compareSync(wrongPassword(password), hash)).toBe(false);
  });

  it('DUMMY_HASH (unknown or disabled user) is a cost-12 hash that matches no tried password', async () => {
    expect(bcrypt.getRounds(DUMMY_HASH)).toBe(12);
    for (const password of [ASCII, HANGUL, OVER_72, '']) {
      expect(await bcrypt.compare(password, DUMMY_HASH)).toBe(false);
    }
  });

  it('a new hash round-trips and keeps the $2b$ prefix', async () => {
    const hash = await bcrypt.hash(HANGUL, 4);
    expect(hash.startsWith('$2b$04$')).toBe(true);
    expect(hash).toHaveLength(60);
    expect(await bcrypt.compare(HANGUL, hash)).toBe(true);
    expect(await bcrypt.compare(wrongPassword(HANGUL), hash)).toBe(false);
  });
});
