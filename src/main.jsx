import ReactDOM from 'react-dom/client';
import AppRoot from './AppRoot';
// 글꼴(P2-96b) — 번들에 싣는다(index.html에 외부 글꼴 주소를 두지 않는다). Pretendard는 가변 글꼴을 유니코드 범위로 잘게 나눈
// woff2(쓰는 글자의 조각만 받는다, 가족 이름 'Pretendard Variable'), IBM Plex Mono는 통계 화면 숫자·코드 칸용 라틴 400·500·600.
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(<AppRoot />);
