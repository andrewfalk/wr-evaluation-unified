// @vitest-environment jsdom
//
// 공개 웹 빌드의 설정 창(REFACTORING_ROADMAP Phase 2 P2-97c) — Vercel 빌드에만 켜지는 표식(VITE_PUBLIC_WEB_BUILD=1)이 있고
// 저장된 저장 방식이 로컬이면 서버 연동·연결 진단 칸을 감춘다. 이미 인트라넷 설정·세션이 저장된 브라우저는 칸을 그대로 보여 주고
// 로컬로 되돌릴 수 있다. 감춘 상태로 저장해도 저장 방식·서버 주소 값은 그대로다. 표식이 없으면(인트라넷 서버 이미지·설치본·개발)
// 지금과 같다(특성화 골든은 SettingsModal.characterization.test.tsx).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { resetIntegrationStatus } from '../../services/integrationStatus';
import { isPublicWebBuild } from '../../../platform/publicWeb';
import { SettingsModal } from '../SettingsModal';
import type { SettingsDraft, SettingsSession } from '../settings/types';

const BASE_SETTINGS: SettingsDraft = {
  theme: 'light',
  fontSize: 'medium',
  hospitalName: '합성 병원',
  department: '직업환경의학과',
  doctorName: '합성 의사',
  autoSaveInterval: 30,
  integrationMode: 'local',
  apiBaseUrl: 'https://server.synthetic.test',
  geminiApiKey: '',
  claudeApiKey: '',
};

beforeEach(() => {
  resetIntegrationStatus();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  resetIntegrationStatus();
  vi.restoreAllMocks();
});

function renderSettings(settings: SettingsDraft, session: SettingsSession | null = null) {
  const onSave = vi.fn();
  render(
    <SettingsModal settings={settings} session={session} integrationStatus={null} onSave={onSave} onClose={vi.fn()} />,
  );
  return { onSave };
}

const sectionTitles = () => [...document.querySelectorAll('.settings-section-title')].map((el) => el.textContent);
const saveButton = () => screen.getByRole('button', { name: '저장' });

describe('isPublicWebBuild', () => {
  it('VITE_PUBLIC_WEB_BUILD=1일 때만 참이고, 부를 때마다 읽는다', () => {
    vi.stubEnv('VITE_PUBLIC_WEB_BUILD', '');
    expect(isPublicWebBuild()).toBe(false);
    vi.stubEnv('VITE_PUBLIC_WEB_BUILD', '1');
    expect(isPublicWebBuild()).toBe(true);
    vi.stubEnv('VITE_PUBLIC_WEB_BUILD', 'true');
    expect(isPublicWebBuild()).toBe(false);
  });
});

describe('설정 창 — 공개 웹 빌드(P2-97c)', () => {
  it('표식이 없으면 서버 연동·연결 진단 칸을 지금처럼 보여 준다', () => {
    vi.stubEnv('VITE_PUBLIC_WEB_BUILD', '');
    renderSettings(BASE_SETTINGS);
    expect(sectionTitles()).toEqual(expect.arrayContaining(['서버 연동', '연결 진단']));
  });

  it('표식이 있고 저장 방식이 로컬이면 두 칸이 없다', () => {
    vi.stubEnv('VITE_PUBLIC_WEB_BUILD', '1');
    renderSettings(BASE_SETTINGS);
    expect(sectionTitles()).not.toContain('서버 연동');
    expect(sectionTitles()).not.toContain('연결 진단');
    expect(screen.queryByRole('button', { name: '연결 확인' })).toBeNull();
    expect(screen.queryByText('데이터 저장 방식')).toBeNull();
    expect(screen.queryByText('서버 주소')).toBeNull();
  });

  it('감춘 상태로 저장해도 저장 방식·서버 주소 값이 바뀌지 않는다', () => {
    vi.stubEnv('VITE_PUBLIC_WEB_BUILD', '1');
    const { onSave } = renderSettings(BASE_SETTINGS);
    fireEvent.click(saveButton());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({ integrationMode: 'local', apiBaseUrl: 'https://server.synthetic.test' });
  });

  it('저장된 설정이 인트라넷이면 두 칸이 보이고, 로컬로 바꿔 저장할 수 있다(바꾼 뒤에도 창을 닫기 전엔 칸이 남는다)', () => {
    vi.stubEnv('VITE_PUBLIC_WEB_BUILD', '1');
    const { onSave } = renderSettings({ ...BASE_SETTINGS, integrationMode: 'intranet' });
    expect(sectionTitles()).toEqual(expect.arrayContaining(['서버 연동', '연결 진단']));

    const select = screen.getByDisplayValue('인트라넷 서버');
    fireEvent.change(select, { target: { value: 'local' } });
    expect(sectionTitles()).toContain('서버 연동');
    fireEvent.click(saveButton());
    expect(onSave.mock.calls[0][0]).toMatchObject({ integrationMode: 'local', apiBaseUrl: 'https://server.synthetic.test' });
  });

  it('저장된 세션이 인트라넷이면(설정이 로컬이어도) 두 칸이 보인다', () => {
    vi.stubEnv('VITE_PUBLIC_WEB_BUILD', '1');
    renderSettings(BASE_SETTINGS, { mode: 'intranet', apiBaseUrl: 'https://server.synthetic.test' });
    expect(sectionTitles()).toEqual(expect.arrayContaining(['서버 연동', '연결 진단']));
  });
});
