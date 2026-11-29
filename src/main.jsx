import ReactDOM from 'react-dom/client';
import AppRoot from './AppRoot';
// 글꼴(P2-96b) — 번들에 싣는다(index.html에 외부 글꼴 주소를 두지 않는다). Pretendard는 가변 글꼴을 유니코드 범위로 잘게 나눈
// woff2(쓰는 글자의 조각만 받는다, 가족 이름 'Pretendard Variable'), IBM Plex Mono는 통계 화면 숫자·코드 칸용 라틴 400·500·600.
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import './index.css';
import { initLocalDataEpoch } from './core/storage/localDataEpoch';

// 이 브라우저의 데이터 삭제 세대(부팅 세대)를 첫 렌더 전에 읽는다(게이트 D P2-98b) — 이 탭이 쓰는 환자 기록의 태그가 된다.
initLocalDataEpoch();
ReactDOM.createRoot(document.getElementById('root')).render(<AppRoot />);
