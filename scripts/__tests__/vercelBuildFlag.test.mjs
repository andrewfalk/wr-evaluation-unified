// 공개 웹 빌드 표식(REFACTORING_ROADMAP Phase 2 P2-97c) — VITE_PUBLIC_WEB_BUILD=1은 Vercel 빌드(vercel.json buildCommand)에만 준다.
// 인트라넷 서버 이미지(server/Dockerfile)·설치본·개발 빌드(package.json 스크립트)에 들어가면 그 화면의 설정 창에서 서버 연동 칸이
// 사라지므로, 그곳에는 없어야 한다.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const FLAG = 'VITE_PUBLIC_WEB_BUILD';

describe('공개 웹 빌드 표식', () => {
  it('vercel.json buildCommand가 표식을 켜고 웹 빌드를 돌린다', () => {
    const vercel = JSON.parse(read('vercel.json'));
    expect(vercel.buildCommand).toBe(`${FLAG}=1 npm run build:web`);
  });

  it('서버 이미지·package.json 스크립트에는 표식이 없다', () => {
    expect(read('server/Dockerfile')).not.toContain(FLAG);
    const scripts = JSON.parse(read('package.json')).scripts;
    for (const [name, command] of Object.entries(scripts)) {
      expect(command, name).not.toContain(FLAG);
    }
  });
});
