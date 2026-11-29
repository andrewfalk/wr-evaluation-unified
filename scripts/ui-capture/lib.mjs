// scripts/ui-capture — 순수 부분(브라우저 없이 테스트한다: scripts/ui-capture/uiCapture.test.mjs).
// 캡처 순서·파일 이름·주입할 저장 데이터·manifest·비교. 실행 부분은 capture.mjs.
import { createHash } from 'node:crypto';

export const VIEWPORT = { width: 1366, height: 900 };
export const THEMES = ['light', 'dark'];
// 화면 안의 시각(자동저장 "확인 오전 …", 나이·기간 계산)을 고정한다. 한국 시각 2026-01-15 09:00.
export const FIXED_TIME = '2026-01-15T00:00:00.000Z';
export const TIMEZONE = 'Asia/Seoul';
export const LOCALE = 'ko-KR';
export const AUTOSAVE_KEY = 'wrEvalUnifiedAutoSave';
export const SETTINGS_KEY = 'wrEvalUnifiedSettings';

// 작업 화면에 띄우는 합성 환자. 첫 환자(golden-narr-all-modules — 여섯 모듈이 모두 켜져 있고 팔꿈치·손목 결과에
// "입력 누락" 안내가 그려진다)가 복원 뒤 열리는 환자다. 나머지 29명은 대시보드·환자 목록을 채운다.
// 기존 픽스처 파일을 읽기만 한다(고치지 않는다).
export const PATIENT_SOURCES = [
  { file: 'src/core/fixtures/goldenPatientsNarrative.json', ids: ['golden-narr-all-modules'] },
  { file: 'src/core/fixtures/goldenPatients.json', ids: 'all' },
];

// golden-narr-all-modules의 단계 순서(StepIndicator). 화면 이름 = 이 목록 — 라벨이 다르면 캡처를 멈춘다
// (단계 구성이 바뀌었다는 뜻이므로 목록을 고친다).
export const WORKSPACE_STEPS = [
  ['basic', '기본정보'],
  ['diagnosis', '상병 입력'],
  ['module-select', '모듈 선택'],
  ['elbow', '신체부담 평가'],
  ['spine', '신체부담 평가'],
  ['wrist', '신체부담 평가'],
  ['cervical', '부담 노출 평가'],
  ['knee', '신체부담 평가'],
  ['shoulder', '신체부담 평가'],
  ['assessment', '종합소견'],
  ['ai', 'AI 분석'],
];

/** 주입할 환자 목록(앞의 것이 먼저). sources: [{ ids, patients }] — ids가 'all'이면 그 파일 전부, 같은 id는 한 번만. */
export function selectPatients(sources) {
  const out = [];
  const seen = new Set();
  for (const { ids, patients } of sources) {
    const picked = ids === 'all' ? patients : ids.map((id) => {
      const p = patients.find((x) => x.id === id);
      if (!p) throw new Error(`픽스처에 환자 ${id}가 없다`);
      return p;
    });
    for (const p of picked) if (!seen.has(p.id)) { seen.add(p.id); out.push(p); }
  }
  return out;
}

/** localStorage에 넣을 값: 테마 설정 + (환자가 있으면) 자동저장 — 앱이 복원 확인창을 띄운다(useWorkspacePersistence). */
export function seedStorage(theme, patients) {
  const seed = { [SETTINGS_KEY]: JSON.stringify({ theme }) };
  if (patients?.length) seed[AUTOSAVE_KEY] = JSON.stringify({ savedAt: FIXED_TIME, patients });
  return seed;
}

/** `<번호>-<이름>.png` — 번호는 찍는 순서(두 자리). */
export function shotName(index, name) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error(`화면 이름은 소문자·숫자·하이픈: ${name}`);
  return `${String(index + 1).padStart(2, '0')}-${name}.png`;
}

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** manifest.json 내용. shots: [{ theme, file, sha256, label }] */
export function buildManifest({ commit, url, shots }) {
  return {
    tool: 'scripts/ui-capture',
    commit,
    url,
    viewport: VIEWPORT,
    fixedTime: FIXED_TIME,
    timezone: TIMEZONE,
    themes: [...new Set(shots.map((s) => s.theme))],
    files: Object.fromEntries(shots.map((s) => [`${s.theme}/${s.file}`, { sha256: s.sha256, label: s.label }])),
  };
}

/** 두 manifest의 files 비교 → { same, different, onlyA, onlyB } (경로 배열, 정렬). */
export function compareManifests(a, b) {
  const fa = a.files || {};
  const fb = b.files || {};
  const same = [];
  const different = [];
  const onlyA = [];
  for (const key of Object.keys(fa).sort()) {
    if (!(key in fb)) onlyA.push(key);
    else if (fa[key].sha256 === fb[key].sha256) same.push(key);
    else different.push(key);
  }
  const onlyB = Object.keys(fb).filter((k) => !(k in fa)).sort();
  return { same, different, onlyA, onlyB };
}

/** manifest가 적은 파일마다 지금 내용의 sha256이 같은지. readFile(rel) → Buffer | null(없음). 반환: 문제 문장 배열. */
export function manifestFileProblems(manifest, readFile) {
  const problems = [];
  for (const [rel, { sha256: want }] of Object.entries(manifest.files || {})) {
    const buf = readFile(rel);
    if (!buf) problems.push(`${rel}: 파일이 없다`);
    else if (sha256(buf) !== want) problems.push(`${rel}: 내용이 manifest와 다르다`);
  }
  return problems;
}

/** 비교 결과 → 출력 줄과 종료 코드(다르거나 한쪽에만 있으면 1). */
export function formatComparison(result, labelA = 'A', labelB = 'B') {
  const lines = [`같음 ${result.same.length} · 다름 ${result.different.length} · ${labelA}에만 ${result.onlyA.length} · ${labelB}에만 ${result.onlyB.length}`];
  for (const k of result.different) lines.push(`  다름     ${k}`);
  for (const k of result.onlyA) lines.push(`  ${labelA}에만  ${k}`);
  for (const k of result.onlyB) lines.push(`  ${labelB}에만  ${k}`);
  const code = result.different.length || result.onlyA.length || result.onlyB.length ? 1 : 0;
  return { lines, code };
}

/** argv → 옵션. */
export function parseArgs(argv) {
  const opts = { out: 'dist/ui-capture', url: null, port: 4179, themes: [...THEMES], only: null, compare: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a}에 값이 필요하다`);
      i += 1;
      return v;
    };
    if (a === '--out') opts.out = next();
    else if (a === '--url') opts.url = next();
    else if (a === '--port') opts.port = Number(next());
    else if (a === '--themes') opts.themes = next().split(',').map((t) => t.trim()).filter(Boolean);
    else if (a === '--only') opts.only = next();
    else if (a === '--compare') opts.compare = [next(), next()];
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`모르는 인자: ${a}`);
  }
  for (const t of opts.themes) if (!THEMES.includes(t)) throw new Error(`테마는 ${THEMES.join('·')}: ${t}`);
  if (!Number.isInteger(opts.port) || opts.port <= 0) throw new Error('--port는 양의 정수');
  return opts;
}
