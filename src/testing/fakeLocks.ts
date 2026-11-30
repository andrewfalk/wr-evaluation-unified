// 테스트용 가짜 Web Locks(navigator.locks) — REFACTORING_ROADMAP Phase 2 게이트 D(P2-98c).
//
// jsdom에는 navigator.locks가 없다. 같은 브라우저의 여러 탭을 "모듈 인스턴스 여럿"으로 흉내 내는 테스트가 한 잠금 관리자를
// 함께 쓰도록 navigator에 꽂는다. 의미는 실물과 같게: 이름마다 요청 순서(FIFO)대로, 배타는 아무도 쥐지 않았을 때, 공유는
// 배타를 쥔 쪽이 없고 앞에 기다리는 배타 요청이 없을 때 얻는다. 콜백이 돌려준 값(Promise면 그 결과)이 끝나야 푼다.
// 얻는 시점은 비동기(마이크로태스크)다 — 가짜 타이머(vi.useFakeTimers)와 섞여도 멈추지 않는다.
//
// 테스트가 순서를 고정하는 수단: hold(mode)로 잠금을 쥐고 있다가 돌려받은 release()로 푼다 · waitingCount()로 기다리는 요청 수.
//
//   const locks = installFakeLocks();   // afterEach에서 uninstallFakeLocks()
//   const release = await locks.hold('exclusive');

type LockMode = 'exclusive' | 'shared';
type LockCallback = (lock: { name: string; mode: LockMode }) => unknown;

interface Request {
  name: string;
  mode: LockMode;
  callback: LockCallback;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

interface Held {
  name: string;
  mode: LockMode;
}

export class FakeLockManager {
  private readonly queue: Request[] = [];
  private readonly held: Held[] = [];
  /** 지금까지 얻은 잠금 기록(이름·모드, 얻은 순서). */
  readonly grants: Held[] = [];

  request(name: string, optionsOrCallback: { mode?: LockMode; signal?: AbortSignal } | LockCallback, maybeCallback?: LockCallback): Promise<unknown> {
    const options = typeof optionsOrCallback === 'function' ? {} : optionsOrCallback;
    const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
    if (typeof callback !== 'function') return Promise.reject(new TypeError('callback required'));
    const { signal } = options;
    if (signal?.aborted) return Promise.reject(new DOMException('aborted', 'AbortError'));
    return new Promise((resolve, reject) => {
      const request: Request = { name, mode: options.mode === 'shared' ? 'shared' : 'exclusive', callback, resolve, reject };
      this.queue.push(request);
      // 실물과 같게: 아직 얻지 못했을 때만 거둔다(얻은 뒤의 중단은 아무 일도 하지 않는다).
      signal?.addEventListener('abort', () => {
        const index = this.queue.indexOf(request);
        if (index < 0) return;
        this.queue.splice(index, 1);
        reject(new DOMException('aborted', 'AbortError'));
        this.schedule(); // 앞을 막던 요청이 빠졌다 — 뒤의 요청이 얻을 수 있는지 다시 본다
      }, { once: true });
      this.schedule();
    });
  }

  /** 잠금을 얻어 쥐고 있는다 — 돌려받은 함수를 부르면 푼다. */
  async hold(mode: LockMode, name = 'wr-local-data-lock'): Promise<() => void> {
    let release: () => void = () => {};
    const released = new Promise<void>((r) => { release = r; });
    let granted: () => void = () => {};
    const grantedPromise = new Promise<void>((r) => { granted = r; });
    void this.request(name, { mode }, () => { granted(); return released; });
    await grantedPromise;
    return release;
  }

  /** 아직 얻지 못하고 기다리는 요청 수. */
  waitingCount(name = 'wr-local-data-lock'): number {
    return this.queue.filter((r) => r.name === name).length;
  }

  private schedule(): void {
    void Promise.resolve().then(() => this.grant());
  }

  private grant(): void {
    for (let i = 0; i < this.queue.length;) {
      const request = this.queue[i];
      const heldHere = this.held.filter((h) => h.name === request.name);
      const earlierQueued = this.queue.slice(0, i).some((r) => r.name === request.name);
      const compatible = request.mode === 'exclusive'
        ? heldHere.length === 0 && !earlierQueued
        : heldHere.every((h) => h.mode === 'shared') && !earlierQueued;
      if (!compatible) { i += 1; continue; }
      this.queue.splice(i, 1);
      this.run(request);
    }
  }

  private run(request: Request): void {
    const entry: Held = { name: request.name, mode: request.mode };
    this.held.push(entry);
    this.grants.push({ ...entry });
    let result: unknown;
    try {
      result = request.callback({ name: request.name, mode: request.mode });
    } catch (error) {
      this.release(entry);
      request.reject(error);
      return;
    }
    Promise.resolve(result).then(
      (value) => { this.release(entry); request.resolve(value); },
      (error: unknown) => { this.release(entry); request.reject(error); },
    );
  }

  private release(entry: Held): void {
    const index = this.held.indexOf(entry);
    if (index >= 0) this.held.splice(index, 1);
    this.schedule();
  }
}

let installed: FakeLockManager | null = null;

/** navigator.locks에 가짜를 꽂는다(이미 있으면 그것을 돌려준다). */
export function installFakeLocks(): FakeLockManager {
  if (installed) return installed;
  installed = new FakeLockManager();
  Object.defineProperty(globalThis.navigator, 'locks', { configurable: true, value: installed });
  return installed;
}

/** 꽂은 가짜를 뺀다(jsdom처럼 navigator.locks가 없는 상태로). */
export function uninstallFakeLocks(): void {
  installed = null;
  Reflect.deleteProperty(globalThis.navigator, 'locks');
}
