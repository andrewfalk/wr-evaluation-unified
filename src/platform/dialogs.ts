// 크로스 플랫폼 alert/confirm — REFACTORING_ROADMAP Phase 2 C1(P2-10). 셸이면 네이티브 대화상자(IPC), 웹이면 브라우저.
//
// 브라우저 기본 창(alert·confirm)은 떠 있는 동안 탭을 멈춘다. 창을 띄우기 전에 기다릴 것이 있으면(게이트 D — 이 탭의 진행 중인
// 저장소 잠금 요청, core가 부팅 때 setBeforeBrowserDialog로 등록) 그 뒤에 띄운다. 기다릴 것이 없으면 지금처럼 같은 틱에 띄운다.
// 셸의 IPC 창은 탭을 멈추지 않으므로 그대로다. platform은 core를 import하지 않는다 — 기다림은 등록된 함수로만 안다.
import { getDialogBridge } from './bridge';

type BeforeBrowserDialog = () => Promise<void> | null;
let beforeBrowserDialog: BeforeBrowserDialog | null = null;

/** 브라우저 기본 창을 띄우기 전에 부를 기다림을 등록한다(null이면 뗀다). */
export function setBeforeBrowserDialog(hook: BeforeBrowserDialog | null): void {
  beforeBrowserDialog = hook;
}

/** 브라우저 기본 창 앞의 기다림 — 기다릴 것이 없으면 null(같은 틱에 띄운다). window.confirm을 직접 부르는 곳도 이것을 거친다. */
export function waitBeforeBrowserDialog(): Promise<void> | null {
  return beforeBrowserDialog?.() ?? null;
}

export async function showAlert(message: string): Promise<void> {
  const bridge = getDialogBridge();
  if (bridge?.showAlert) {
    await bridge.showAlert(message);
  } else {
    const wait = waitBeforeBrowserDialog();
    if (wait) await wait;
    alert(message);
  }
}

export async function showConfirm(message: string): Promise<boolean> {
  const bridge = getDialogBridge();
  if (bridge?.showConfirm) {
    return await bridge.showConfirm(message);
  }
  const wait = waitBeforeBrowserDialog();
  if (wait) await wait;
  return confirm(message);
}
