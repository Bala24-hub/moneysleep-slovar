// только латиница: en/de/es (умлауты, ñ, ¿ ¡ входят в latin)
import '@fontsource/onest/latin-500.css';
import '@fontsource/onest/latin-700.css';
import '@fontsource/onest/latin-800.css';
// Inter — для экранов главы «My Home» и пути v2 (первый экран, сказка); кириллица — для строк родителя
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/latin-800.css';
import '@fontsource/inter/cyrillic-500.css';
import '@fontsource/inter/cyrillic-600.css';
import '@fontsource/inter/cyrillic-700.css';
import '@fontsource/inter/cyrillic-800.css';
import './styles.css';
import { createShow, type App } from './app.ts';
import { AudioEngine } from './audio/engine.ts';
import { Hints } from './content/hints.ts';
import { cachePackOffline, loadCatalog, loadContent } from './content/loader.ts';
import { Speech } from './content/speech.ts';
import { PARENT_LANG } from './i18n.ts';
import { MyHome } from './meta/myhome.ts';
import { getKv } from './progress/db.ts';
import type { LevelMode } from './progress/levels.ts';
import { Progress } from './progress/store.ts';
import { FirstScreen } from './screens/first.ts';

// без масштабирования жестами и «резинки» на iPad
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

async function boot() {
  const root = document.getElementById('app')!;
  const catalog = await loadCatalog();
  const lang = await getKv('lang', catalog.defaultLang);
  const [content, progress, captions, levelMode, meta, hints] = await Promise.all([
    loadContent(catalog, lang),
    Progress.load(lang),
    getKv('captions', true),
    getKv<LevelMode>('levelMode', 'auto'),
    MyHome.load(),
    Hints.load(lang, PARENT_LANG),
  ]);
  document.documentElement.lang = lang;
  const audio = new AudioEngine();
  // iOS: звук включается только на pointerup / touchend / click, не на pointerdown
  audio.listenForGestures();
  let lastTouch = 0;
  const app: App = {
    root,
    audio,
    content,
    speech: new Speech(content),
    progress,
    captions,
    levelMode,
    meta,
    hints,
    show: createShow(root),
    touched: () => (lastTouch = Date.now()),
  };

  // минуты в день: считаем, пока экран открыт и ребёнок касался его за последнюю минуту
  const TICK = 10_000;
  setInterval(() => {
    if (document.visibilityState === 'visible' && Date.now() - lastTouch < 60_000) void progress.addActiveTime(TICK);
  }, TICK);

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').then(() => cachePackOffline(content)).catch(() => {});
  }

  if (import.meta.env.DEV) {
    const dev = await import('./dev.ts');
    dev.install(app);
  }

  // скрытая проба распознавания речи (тикет 08, этап 0): адрес с ?stt=1, только для взрослых
  if (new URLSearchParams(location.search).has('stt')) {
    const { SttProbeScreen } = await import('./screens/stt-probe.ts');
    app.show(new SttProbeScreen(app));
    return;
  }
  // скрытая диагностика звука: адрес с ?diag=1 (ребёнку не видна, ссылки на неё в приложении нет)
  if (new URLSearchParams(location.search).has('diag')) {
    const { DiagScreen } = await import('./screens/diag.ts');
    app.show(new DiagScreen(app));
    return;
  }
  // путь запуска v2: первый экран с плитками-дверями (сказки двух уровней, словарь)
  app.show(new FirstScreen(app));
}

boot().catch((e) => {
  console.error(e);
  document.body.classList.add('boot-error');
});
