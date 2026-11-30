// 크로스 플랫폼 alert/confirm — REFACTORING_ROADMAP Phase 2 C1(P2-10). 셸이면 네이티브 대화상자(IPC), 웹이면 브라우저.
//
// 브라우저 기본 창(alert·confirm)은 떠 있는 동안 탭을 멈춘다. 창을 띄우기 전에 기다릴 것이 있으면(게이트 D — 이 탭의 진행 중인
// 저장소 잠금 요청, core가 부팅 때 setBeforeBrowserDialog로 등록) 그 뒤에 띄운다. 기다릴 것이 없으면 지금처럼 같은 틱에 띄운다.
// 셸의 IPC 창은 탭을 멈추지 않으므로 그대로다. platform은 core를 import하지 않는다 — 기다림은 등록된 함수로만 안다.
import { getDialogBridge } from './bridge';

/** 기다림 — startedAt(창을 띄우려 한 때)부터 잰 상한 안에서 기다릴 것이 있으면 Promise, 없거나 상한이 지났으면 null. */
type BeforeBrowserDialog = (startedAt: number) => Promise<void> | null;
let beforeBrowserDialog: BeforeBrowserDialog | null = null;

/** 브라우저 기본 창을 띄우기 전에 부를 기다림을 등록한다(null이면 뗀다). */
export function setBeforeBrowserDialog(hook: BeforeBrowserDialog | null): void {
  beforeBrowserDialog = hook;
}

/**
 * 브라우저 기본 창을 여는 open을 기다릴 것이 없을 때 부른다 — 지금 없으면 같은 틱에, 있으면 끝난 뒤에. 기다림에서 돌아올 때마다
 * 다시 보고(그사이 새 요청이 시작됐을 수 있다), "없음"을 본 그 동기 구간에서 곧바로 open을 부른다. window.confirm을 직접 부르는
 * 곳도 이것을 거친다.
 */
export function openWhenBrowserDialogClear<T>(open: () => T): T | Promise<T> {
  const startedAt = Date.now();
  let wait = beforeBrowserDialog?.(startedAt) ?? null;
  if (!wait) return open();
  return (async () => {
    while (wait) {
      await wait;
      wait = beforeBrowserDialog?.(startedAt) ?? null;
    }
    return open();
  })();
}

export async function showAlert(message: string): Promise<void> {
  const bridge = getDialogBridge();
  if (bridge?.showAlert) {
    await bridge.showAlert(message);
  } else {
    await openWhenBrowserDialogClear(() => alert(message));
  }
}

export async function showConfirm(message: string): Promise<boolean> {
  const bridge = getDialogBridge();
  if (bridge?.showConfirm) {
    return await bridge.showConfirm(message);
  }
  return openWhenBrowserDialogClear(() => confirm(message));
}
