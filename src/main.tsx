import { createRoot } from 'react-dom/client';
// 常用简体中文字库按字重加载，离线提问不再按字形发起请求。
import '@fontsource/noto-sans-sc/chinese-simplified-400.css';
import '@fontsource/noto-sans-sc/chinese-simplified-500.css';
import '@fontsource/noto-sans-sc/chinese-simplified-600.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/app.css';
import './styles/refine.css';
import './styles/coach.css';
import './styles/publicReady.css';
import './styles/xunye-style.css';
import './styles/learning.css';
import './styles/section-study.css';
import App from './App';
import { TabGate } from './components/TabGate';

createRoot(document.getElementById('root')!).render(<TabGate><App /></TabGate>);
