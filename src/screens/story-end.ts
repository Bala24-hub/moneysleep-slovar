// Концовка сказки — ВРЕМЕННАЯ, до утверждённого макета экрана монеты (решение Герхарда 09.12.2026):
// монета как в конце занятия (та же монета, звёздочки, «+1» улетает); нажатие на монету даёт +1 монету
// в мир Мо и открывает карту My Journey. Экран сказки вызывает только storyEnding(), поэтому заменить
// концовку = переписать этот файл.
import type { App } from '../app.ts';
import { url } from '../content/loader.ts';
import { t } from '../i18n.ts';
import { MapScreen } from '../meta/screens.ts';
import { sfx } from '../meta/myhome.ts';
import { h, nextFrame, onTap } from '../ui/dom.ts';
import { coinTo, stars } from '../ui/fx.ts';
import { COIN } from '../ui/icons.ts';

export async function storyEnding(app: App, host: HTMLElement): Promise<void> {
  const coin = h('button', { class: 'st-coin', 'aria-label': t('story.coin'), html: COIN });
  const ov = h('div', { class: 'st-end' }, h('div', { class: 'st-coin-ring' }), coin);
  host.append(ov);
  await nextFrame();
  const r = coin.getBoundingClientRect();
  const c = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  stars(c, 16, r.width * 1.3, r.width * 0.16);
  void app.hints.play(app.audio, 'hint.story_end');
  // ждём нажатия на монету (пока экрана монеты нет — ничего не происходит само)
  await new Promise<void>((res) => onTap(coin, () => res()));
  app.touched();
  app.audio.unlock();
  coin.style.visibility = 'hidden';
  ov.classList.add('taken');
  const ding = sfx('coin');
  if (ding) void app.audio.play([{ url: url(ding), text: '' }]);
  await app.meta.addCoin();
  await coinTo(c, { x: window.innerWidth / 2, y: -r.height }, r.width);
  app.show(new MapScreen(app));
}
