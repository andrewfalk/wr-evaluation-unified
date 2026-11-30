// "이 브라우저에 저장된 데이터 삭제"의 표시 조건과 문구 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98e, 계획 "화면과 문구").
//
// 표시 조건: 독립형(fs 브리지)이 아니고 인트라넷 문맥도 아니다 — 창 안 초안이 아니라 지금 적용된 설정·세션으로 판정한다(공개 웹,
// 인트라넷 서버 화면·인트라넷 설치본의 로컬 모드에서 참). 문구는 이 함수 하나에서 만든다: 인트라넷 설치본(셸)에서는
// "이 브라우저"를 "이 프로그램"으로 바꿔 쓴다(조건이 참인 Electron은 인트라넷 셸뿐이다 — 독립형은 조건이 거짓).
import { getFsBridge } from '../../../platform/bridge';
import { isIntranetContext, type DataModeContext } from '../../../platform/dataMode';
import { detectRuntime } from '../../../platform/runtime';

/** 설정 창 구역·랜딩 주의 문구를 보이는가. */
export function shouldShowLocalDataControls(context: DataModeContext): boolean {
  return !getFsBridge() && !isIntranetContext(context);
}

export interface LocalDataText {
  sectionTitle: string;
  description: string;
  button: string;
  /** 탭 사이 잠금이 없는 브라우저 — 버튼 대신. */
  unavailable: string;
  confirm: string;
  done: string;
  markerFailed: string;
  /** 정해진 시간 안에 탭 사이 잠금을 얻지 못해 그만뒀다(아무것도 지우지 않았다). */
  lockTimeout: string;
  landingNotice: string;
  /** 아무것도 지우기 전에 실패했다(기존 "…에 실패했습니다." 관례). */
  failed: (detail?: string) => string;
}

export function localDataText(): LocalDataText {
  const shell = detectRuntime().host === 'electron';
  const place = shell ? '이 프로그램' : '이 브라우저';
  const say = (text: string) => text.split('이 브라우저').join(place);
  return {
    sectionTitle: say('이 브라우저의 데이터'),
    description: say('환자 데이터(자동 저장·저장 목록)와 설정, 내 직업 프리셋은 이 브라우저에만 저장됩니다. 여럿이 쓰는 PC에서는 작업을 마친 뒤 삭제하세요.'),
    button: say('이 브라우저에 저장된 데이터 삭제'),
    unavailable: say('이 브라우저에서는 여기서 삭제할 수 없습니다. 브라우저 설정의 사이트 데이터 삭제를 이용하세요.'),
    confirm: [
      say('이 브라우저에 저장된 환자 데이터(자동 저장·저장 목록), 설정, 내 직업 프리셋을 모두 삭제합니다.'),
      '삭제한 데이터는 복구할 수 없습니다.',
      // 셋째 줄은 낱말 규칙을 그대로 거치면 "이 프로그램에서 이 프로그램을 연 …"이 되어 설치본은 따로 쓴다(사용자 결정)
      shell ? '이 프로그램의 다른 창에서 하던 작업도 함께 사라집니다.' : '이 브라우저에서 이 프로그램을 연 다른 탭·창의 작업도 함께 사라집니다.',
      '',
      '계속하시겠습니까?',
    ].join('\n'),
    done: say('이 브라우저에 저장된 데이터를 삭제했습니다. 화면을 새로 고칩니다.'),
    markerFailed: '삭제했지만 다른 탭을 멈추는 표식을 쓰지 못했습니다. 이 프로그램을 연 다른 탭·창을 모두 닫아 주세요.',
    lockTimeout: say('이 브라우저의 다른 탭·창이 응답하지 않아 삭제하지 못했습니다. 다른 탭·창에 떠 있는 확인창을 닫거나 그 탭을 닫은 뒤 다시 시도하세요. 삭제된 것은 없습니다.'),
    landingNotice: say("입력한 환자 정보는 이 브라우저에 저장됩니다. 여럿이 쓰는 PC에서는 작업을 마친 뒤 [설정]에서 '이 브라우저에 저장된 데이터 삭제'를 실행하세요."),
    failed: (detail) => (detail ? `삭제에 실패했습니다. ${detail}` : '삭제에 실패했습니다.'),
  };
}
