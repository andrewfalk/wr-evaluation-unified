import ReactDOM from 'react-dom/client';
import AppRoot from './AppRoot';
// 글꼴(P2-96b) — 번들에 싣는다(index.html에 외부 글꼴 주소를 두지 않는다). Pretendard는 가변 글꼴을 유니코드 범위로 잘게 나눈
// woff2(쓰는 글자의 조각만 받는다, 가족 이름 'Pretendard Variable'), IBM Plex Mono는 통계 화면 숫자·코드 칸용 라틴 400·500·600.
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import './index.css';
import { initLocalDataBoot, sweepInvalidLocalRecords } from './core/storage/localDataClear';

// 이 브라우저의 데이터 삭제 세대(부팅 세대)를 첫 렌더 전에 읽는다(게이트 D P2-98b) — 이 탭이 쓰는 환자 기록의 태그가 된다.
// 앞선 삭제의 뒤처리가 남아 있으면 그것이 끝난 뒤에 렌더한다(P2-98d — 설정·프리셋·세션을 읽기 전). 렌더 뒤 무효 기록을 정리한다.
function renderApp() {
  ReactDOM.createRoot(document.getElementById('root')).render(<AppRoot />);
  sweepInvalidLocalRecords().catch((error) => console.warn('[local-data-sweep]', error));
}
const localDataBoot = initLocalDataBoot();
if (localDataBoot) localDataBoot.catch((error) => console.error('[local-data-boot]', error)).finally(renderApp);
else renderApp();
