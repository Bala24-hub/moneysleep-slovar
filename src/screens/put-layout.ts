// Масштаб экранов пути v2 (первый экран, сказка). Макеты — телефон 393 в ширину; все размеры в CSS даны
// в единицах --u (1 пиксель макета). Портрет: по ширине (не больше 1,45 — на iPad колонка по центру).
// Ландшафт (iPad): своя раскладка в две колонки, холст 1024×700.
export function layoutPut(el: HTMLElement) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const land = vw > vh * 1.05;
  const k = land ? Math.min(vw / 1024, vh / 700) : Math.min(vw / 393, vh / 640, 1.45);
  el.classList.toggle('land', land);
  el.style.setProperty('--u', `${k.toFixed(4)}px`);
}
