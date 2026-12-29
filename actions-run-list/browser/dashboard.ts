/** Store the visitor's choice, never the palette inferred from the device. */
function bindAppearance(
  menu: HTMLSelectElement,
  key: string,
  apply: (theme: string) => void
) {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const valid = (value: string | null) =>
    Array.from(menu.options).some(option => option.value === value);
  try {
    const saved = localStorage.getItem(key);
    if (saved && valid(saved)) menu.value = saved;
  } catch {
    /* Storage is optional. */
  }
  function refresh() {
    const system = menu.value === 'system';
    const resolved = system
      ? media.matches
        ? 'midnight'
        : 'daylight'
      : menu.value;
    apply(resolved);
    menu.title = system
      ? 'Following device · ' + (media.matches ? 'Dark' : 'Light')
      : 'Appearance override · Choose System to follow your device';
  }
  menu.addEventListener('change', () => {
    refresh();
    try {
      if (menu.value === 'system') localStorage.removeItem(key);
      else localStorage.setItem(key, menu.value);
    } catch {
      /* Keep the choice for this page. */
    }
  });
  media.addEventListener('change', () => {
    if (menu.value === 'system') refresh();
  });
  refresh();
}

const menu = document.querySelector<HTMLSelectElement>('#theme');
if (menu)
  bindAppearance(menu, 'rosetta-run-list-appearance', theme => {
    document.documentElement.dataset.riTheme = theme;
  });

const stamp = (root: Document) => {
  const fmt = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
  root.querySelectorAll('time.local-start').forEach(el => {
    const raw = el.getAttribute('datetime');
    if (raw === null || raw.length === 0) return;
    const t = Date.parse(raw);
    if (Number.isFinite(t) === true) el.textContent = fmt.format(new Date(t));
  });
};
const bind = () => {
  stamp(document);
  document.querySelectorAll('.run-head').forEach(btn => {
    btn.addEventListener('click', e => {
      if (e.target instanceof Element && e.target.closest('a')) return;
      const run = btn.closest('.run');
      if (!run) return;
      if (run.hasAttribute('open')) {
        run.removeAttribute('open');
        btn.setAttribute('aria-expanded', 'false');
      } else {
        run.setAttribute('open', '');
        btn.setAttribute('aria-expanded', 'true');
      }
    });
  });
};
const apply = (html: string) => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const next = doc.querySelector('main');
  const cur = document.querySelector('main');
  if (next && cur) cur.replaceWith(next);
  bind();
};
const connect = () => {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const socket = new WebSocket(proto + '://' + location.host + '/ws');
  socket.onmessage = e => {
    if (typeof e.data === 'string') apply(e.data);
  };
  socket.onclose = () => setTimeout(connect, 2000);
};
bind();
connect();
