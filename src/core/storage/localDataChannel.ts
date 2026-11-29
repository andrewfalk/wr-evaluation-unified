// 이 브라우저의 데이터 삭제 방송 — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98c·d).
//
// 삭제한 탭이 BroadcastChannel로 알리고, 다른 탭은 받으면 저장소의 세대를 **다시 읽어** 판정한다(메시지 내용은 믿지 않는다 —
// 테스트 사이에 새어 들어온 메시지나 다른 기능의 메시지도 해가 없다). 채널은 구독할 때 만든다(모듈 로드 때 만들지 않는다).
// BroadcastChannel이 없는 환경에서는 구독·알림이 아무것도 하지 않는다(세대 키의 storage 이벤트가 같은 역할을 한다).
import { LOCAL_DATA_PROTOCOL } from './keys';

function openChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    return new BroadcastChannel(LOCAL_DATA_PROTOCOL.channelName);
  } catch {
    return null;
  }
}

/** 방송을 받으면 handler를 부른다. 돌려받은 함수로 끊는다(채널을 닫는다). */
export function subscribeLocalDataChannel(handler: () => void): () => void {
  const channel = openChannel();
  if (!channel) return () => {};
  const onMessage = () => handler();
  channel.addEventListener('message', onMessage);
  return () => {
    channel.removeEventListener('message', onMessage);
    channel.close();
  };
}

/** 삭제했음을 알린다(실패해도 던지지 않는다 — 다른 탭은 storage 이벤트로도 안다). */
export function postLocalDataCleared(): void {
  const channel = openChannel();
  if (!channel) return;
  try {
    channel.postMessage({ type: 'LOCAL_DATA_CLEARED' });
  } catch {
    // 무시
  } finally {
    channel.close();
  }
}
