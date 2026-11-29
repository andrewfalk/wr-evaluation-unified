// scripts/arch-metrics.mjs — counting rules (REFACTORING_ROADMAP Phase 2 P2-01).
import { describe, expect, it } from 'vitest';
import { coreToAppLines, coreToModulesLines, countLines, crossFileVarMetrics, cssVarInfo, inlineStyleHexCount, isProductCode, scanFile } from './arch-metrics.mjs';

describe('arch-metrics', () => {
  it('product code excludes tests, src/testing and declaration files', () => {
    expect(isProductCode('src/App.jsx')).toBe(true);
    expect(isProductCode('src/platform/runtime.ts')).toBe(true);
    expect(isProductCode('src/core/fixtures/createTestPatients.js')).toBe(true);
    expect(isProductCode('src/core/__tests__/x.test.js')).toBe(false);
    expect(isProductCode('src/core/hooks/__tests__/helper.js')).toBe(false);
    expect(isProductCode('src/App.smoke.test.jsx')).toBe(false);
    expect(isProductCode('src/testing/renderApp.jsx')).toBe(false);
    expect(isProductCode('src/types/global.d.ts')).toBe(false);
  });

  it('counts window.electron lines outside the bridge adapter, ignoring comments', () => {
    const src = '// window.electron in a comment\nconst a = window.electron?.x;\nconst b = window\n  .electron;\n';
    expect(scanFile('src/core/a.js', src)).toMatchObject({ windowElectronLines: 2, windowElectronFiles: 1 });
    expect(scanFile('src/platform/bridge.ts', 'export const b = () => window.electron;')).toEqual({});
  });

  it('counts core → modules imports by resolved path (static, side-effect, dynamic, re-export)', () => {
    const src = [
      "import { a } from '../../modules/knee/x';",
      "import '../../modules/spine';",
      "import '../modules/notModules';", // src/core/modules — not src/modules
      "export { b } from '../../modules/elbow/y';",
      "const c = await import('../../modules/wrist/z');",
      'const t = () => import(`../../modules/knee/index.js`);',
      'const dyn = (id) => import(`../../modules/${id}/index.js`); // not a static path — not counted',
      "import d from '../utils/modulesHelper';",
      "import e from './modules/local';",
    ].join('\n');
    expect(coreToModulesLines('src/core/utils/r.js', src)).toBe(5);
    expect(coreToModulesLines('src/modules/knee/index.js', "import x from '../spine/a';")).toBe(0);
  });

  it('counts raw fetch calls outside the request layer only', () => {
    const src = "await fetch('/a');\nawait window.fetch('/b');\nthis.fetchAll();\nrefetch();\n// fetch('/c')\n";
    expect(scanFile('src/core/auth/x.js', src).rawFetch).toBe(1);
    expect(scanFile('src/core/services/httpClient.js', src).rawFetch).toBeUndefined();
    expect(scanFile('src/core/api/apiClient.ts', src).rawFetch).toBeUndefined();
  });

  it('counts files touching web storage outside the storage registry', () => {
    expect(scanFile('src/a.js', 'sessionStorage.getItem("k");').webStorageFiles).toBe(1);
    expect(scanFile('src/a.js', '// localStorage only in a comment').webStorageFiles).toBeUndefined();
    expect(scanFile('src/core/storage/keys.ts', 'localStorage.getItem("k");').webStorageFiles).toBeUndefined();
  });

  it('counts intranet mode comparisons outside src/platform (comments ignored)', () => {
    const src = [
      "if (session?.mode === 'intranet') a();",
      "const b = settings.integrationMode !== 'intranet';",
      "const c = 'intranet' === session?.mode;",
      "const d = mode == \"intranet\";",
      "// session.mode === 'intranet' in a comment",
      "const e = hasIntranetSession(session);",
      "const f = remode === 'intranet';", // a different identifier — not counted
      "const g = 'intranet' === session . mode;", // whitespace around member access (#291 Codex)
    ].join('\n');
    expect(scanFile('src/core/a.js', src).intranetModeComparisons).toBe(5);
    expect(scanFile('src/platform/dataMode.ts', "return session?.mode === 'intranet';").intranetModeComparisons).toBeUndefined();
  });

  it('counts raw hex in CSS declarations except custom-property definitions (C10 P2-89a), and inside inline styles', () => {
    expect(scanFile('src/styles/x.css', '.a { color: #fff; } /* #000 */ .b { border: 1px solid #12345678; }').cssRawHex).toBe(2);
    // a definition is a token, wherever it is; a fallback inside var() is a raw colour
    expect(scanFile('src/styles/tokens.css', ':root { --c: #fff; } [data-theme="dark"] { --c: #000 }').cssRawHex).toBeUndefined();
    expect(scanFile('src/a/b.css', '.swb-root { --swb-c: #fff; } .x { color: var(--y, #abc) }').cssRawHex).toBe(1);
    // last declaration without `;`, inside @media, and in @keyframes steps
    expect(scanFile('src/styles/x.css', '@media (max-width: 480px) { .a { color: #111 } } @keyframes k { 0% { color: #222; } }').cssRawHex).toBe(2);
    // `#id` selectors are not colours; `;` and braces inside url()/strings do not split declarations
    expect(scanFile('src/styles/x.css', '#root .a { background: url("data:image/svg+xml;utf8,<svg fill=\'%23fff\'>{}</svg>"); color: #333; }').cssRawHex).toBe(1);
    // at-rules that hold declarations are read like rules (#507 Codex advisory)
    expect(scanFile('src/styles/x.css', '@font-palette-values --brand { font-family: "Demo"; override-colors: 0 #fff; }').cssRawHex).toBe(1);
    expect(inlineStyleHexCount('<div style={{ color: "#fff", nested: { b: "#000" } }} /> const x = "#abc";')).toBe(2);
    expect(inlineStyleHexCount('<div style={ { color: "#fff" } } /><p style = {\n  {\n    color: "#000" } } />')).toBe(2);
  });

  it('counts [data-theme] rules that set more than custom properties, per rule (C10 P2-89a)', () => {
    const css = [
      '[data-theme="dark"] { --bg: #000; }', // token override — not counted
      '[data-theme="dark"] .swb-root { --swb-ink: #fff; background: #0f172a; }', // mixed — counted
      '[data-theme="dark"] .badge { color: var(--x); }',
      '[data-theme="dark"] .badge { border-color: red; }', // same selector, second rule — counted again
      '.plain { color: red; }',
      '@media (max-width: 480px) { [data-theme="dark"] .m { color: red; } }',
    ].join('\n');
    expect(scanFile('src/styles/x.css', css).cssThemeScopedRules).toBe(4);
    expect(scanFile('src/styles/tokens.css', ':root { --a: 1px } [data-theme="dark"] { --a: 2px }').cssThemeScopedRules).toBeUndefined();
  });

  it('finds custom properties read but never defined, across CSS and product code (C10 P2-89a)', () => {
    const files = new Map([
      ['src/styles/tokens.css', cssVarInfo('src/styles/tokens.css', ':root { --accent: #00f; --text: #111 }')],
      ['src/styles/a.css', cssVarInfo('src/styles/a.css', '.a { color: var(--accent); background: var(--warning, #ffc107); border-color: var( --warning ); }')],
      ['src/styles/b.css', cssVarInfo('src/styles/b.css', '.b { height: var(--bar-height, 0%); top: var(--line-top,0); color: var(--text, #111); } /* var(--commented) */')],
      ['src/core/C.tsx', cssVarInfo('src/core/C.tsx', "<div style={{ '--bar-height': `${h}%` }} />; el.style.setProperty ('--line-top', '1px'); const s = 'var(--primary)';")],
      ['src/core/__tests__/C.test.tsx', cssVarInfo('src/core/__tests__/C.test.tsx', "const t = 'var(--only-in-tests)';")],
    ]);
    const { undefinedVars, fallbacks } = crossFileVarMetrics(files);
    expect(undefinedVars.names).toEqual(['--primary', '--warning']);
    expect(undefinedVars.byFile).toEqual({ 'src/styles/a.css': 1, 'src/core/C.tsx': 1 });
    // fallbacks in CSS, minus the ones on variables product code sets inline (--bar-height, --line-top)
    expect(fallbacks).toEqual({ 'src/styles/a.css': 1, 'src/styles/b.css': 1 });
  });
  it('counts core → app imports by resolved path (P2-44a)', () => {
    const src = [
      "import { useGuardedDialogs } from '../../app/useWorkspaceLifetime';",
      "export { x } from '../../app/screens/WorkspaceScreen';",
      "const y = () => import('../../app/BootGate');",
      "import z from '../appHelpers/a';", // src/core/appHelpers — not src/app
      "import w from '../../application/b';", // src/application — not src/app
    ].join('\n');
    expect(coreToAppLines('src/core/hooks/a.js', src)).toBe(3);
    expect(scanFile('src/core/hooks/a.js', src).coreToAppImports).toBe(3);
    expect(coreToAppLines('src/modules/knee/a.js', "import { a } from '../../app/useModalState';")).toBe(0);
  });

  it('counts lines the way wc -l does for newline-terminated files (P2-44a)', () => {
    expect(countLines('')).toBe(0);
    expect(countLines('a\nb\n')).toBe(2);
    expect(countLines('a\nb')).toBe(2);
  });
});
