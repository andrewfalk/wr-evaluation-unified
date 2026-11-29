// scripts/verify-css-rules.mjs — 전역 스타일 구조 규칙(REFACTORING_ROADMAP Phase 2 C10 P2-89a).
import { describe, expect, it } from 'vitest';
import { checkEntry, checkSheet, verifyCssRules } from './verify-css-rules.mjs';

const STYLES = ['src/styles/tokens.css', 'src/styles/02-base.css', 'src/styles/03-screen.css'];
const ENTRY_OK = "/* 머리 주석 */\n@import './styles/tokens.css';\n@import \"./styles/02-base.css\";\n@import url('./styles/03-screen.css');\n";

describe('verify-css-rules — src/index.css', () => {
  it('passes an @import-only entry that lists every fragment once', () => {
    expect(checkEntry(ENTRY_OK, STYLES)).toEqual([]);
  });

  it('rejects rules in the entry file', () => {
    const problems = checkEntry(`${ENTRY_OK}.stray { color: red; }\n`, STYLES);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/@import 밖의 글자/);
  });

  it('rejects a fragment missing from the list, listed twice, missing on disk, or outside src/styles/', () => {
    expect(checkEntry("@import './styles/tokens.css';\n@import './styles/02-base.css';\n", STYLES))
      .toEqual(['src/styles/03-screen.css: src/index.css의 @import 목록에 없다 — 자리를 정해 목록에 넣는다']);
    expect(checkEntry(`${ENTRY_OK}@import './styles/02-base.css';\n`, STYLES).join('\n')).toMatch(/2번 불러온다/);
    expect(checkEntry(`${ENTRY_OK}@import './styles/99-gone.css';\n`, STYLES).join('\n')).toMatch(/파일이 없다/);
    expect(checkEntry(`${ENTRY_OK}@import './core/x.css';\n`, STYLES).join('\n')).toMatch(/바로 아래의 \.css가 아니다/);
    expect(checkEntry(`${ENTRY_OK}@import './styles/sub/x.css';\n`, STYLES).join('\n')).toMatch(/바로 아래의 \.css가 아니다/);
  });
});

describe('verify-css-rules — other sheets', () => {
  it('rejects @import outside the entry file (comments ignored)', () => {
    expect(checkSheet('src/styles/02-base.css', "/* @import './x.css'; */\n.a { color: red; }")).toEqual([]);
    // inside a string it is text, not a directive (#507 Codex advisory)
    expect(checkSheet('src/styles/02-base.css', '.help::before { content: "@import"; }\n.b::after { content: \'say \\\' @import\'; }')).toEqual([]);
    expect(checkSheet('src/core/components/x.css', ".a {}\n@import './y.css';")).toEqual(['src/core/components/x.css:2: @import는 src/index.css에만 둔다']);
  });

  it('allows custom-property definitions only in tokens.css and the scoped token blocks', () => {
    expect(checkSheet('src/styles/tokens.css', ':root { --a: #fff; }\n[data-theme="dark"] { --a: #000; }')).toEqual([]);
    expect(checkSheet('src/core/components/statistics/s.css', '.swb-root { --swb-a: #fff; }\n[data-theme="dark"]   .swb-root { --swb-a: #000 }')).toEqual([]);
    expect(checkSheet('src/styles/02-base.css', '.a { color: var(--a); }\n.b {\n  --local: 1px; }')).toEqual([
      'src/styles/02-base.css:3: 커스텀 속성 --local 정의는 src/styles/tokens.css에 둔다 (자리: .b)',
    ]);
    expect(checkSheet('src/styles/02-base.css', ':root { --late: red }')).toHaveLength(1);
    expect(checkSheet('src/styles/02-base.css', '[data-theme="dark"] .x { --x: 1 }')).toHaveLength(1);
  });
});

describe('verify-css-rules — whole tree', () => {
  it('requires the entry and tokens.css', () => {
    const files = { 'src/index.css': "@import './styles/02-base.css';", 'src/styles/02-base.css': '.a{}' };
    const { problems } = verifyCssRules(Object.keys(files), (rel) => files[rel]);
    expect(problems).toEqual(['src/styles/tokens.css가 없다']);
    expect(verifyCssRules(['src/styles/tokens.css'], () => '').problems).toContain('src/index.css가 없다');
  });
});
