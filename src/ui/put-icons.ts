// Линейные иконки первого экрана и экрана сказки (по макетам пути v2, 09.12.2026).
const sv = (body: string, vb = '0 0 24 24') =>
  `<svg viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const PI = {
  adult: sv('<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.4-3.2 2.6-5 5.5-5s5.1 1.8 5.5 5"/><circle cx="16.6" cy="9.2" r="2.5"/><path d="M15.6 14.1c2.6-.4 4.6 1.2 5 4.2"/>'),
  close: sv('<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>'),
  shelf: sv('<rect x="4.5" y="4.5" width="6" height="6" rx="1.8"/><rect x="13.5" y="4.5" width="6" height="6" rx="1.8"/><rect x="4.5" y="13.5" width="6" height="6" rx="1.8"/><rect x="13.5" y="13.5" width="6" height="6" rx="1.8"/>'),
  translate: sv('<path d="M4 6h8M8 4v2M5.5 6c.6 2.6 2.6 4.7 5.3 5.6M10.5 6c-.7 3-2.9 5.3-6 6.3"/><path d="M12.5 20l3.8-9 3.8 9M13.9 16.8h4.8"/>'),
  prev: sv('<path d="M14.5 5.5L8 12l6.5 6.5"/>'),
  next: sv('<path d="M9.5 5.5L16 12l-6.5 6.5"/>'),
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6c0 .8.9 1.3 1.6.9l10.6-6.8c.6-.4.6-1.3 0-1.7L9.6 4.3C8.9 3.9 8 4.4 8 5.2z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.3" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.3" fill="currentColor"/></svg>',
  speed: sv('<path d="M4.5 16.5a7.5 7.5 0 1 1 15 0"/><path d="M12 16.5l3.6-4.2"/><circle cx="12" cy="16.5" r="1.1" fill="currentColor"/>'),
};
