/* Загрузчик личного сайта. Сам сайт и данные лежат у владельца в Google и приходят по личному ключу; ключ хранится только
   в этом браузере. Личная ссылка: …/#~<номер сервера>.<ключ>. То, что после «#», браузер никому не отправляет.
   Код сайта и данные остаются на устройстве, поэтому он открывается сразу и без связи, а новая версия скачивается сама. */
(async () => {
  const LINK = 'life-link', COPY = 'finance-copy', BOOT = 'life-boot', root = document.getElementById('root');
  const read = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); return true; } catch { return false; } };
  const make = (tag, props, ...inside) => { const el = Object.assign(document.createElement(tag), props); el.append(...inside); return el; };
  const theme = read('life-theme');
  const dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  Object.assign(document.documentElement.dataset, { theme: dark ? 'dark' : 'light', home: '' });
  for (const m of document.querySelectorAll('meta[name=theme-color]')) m.content = dark ? '#111923' : '#f5f6fa';

  /* ---------- Личная ссылка ---------- */
  const hash = location.hash, start = hash.startsWith('#start'); // start — пришли по синей полосе прежнего адреса
  const parse = text => { const m = String(text).match(/~([\w-]{20,})\.([\w-]{40,})/); return m && { id: m[1], key: m[2] }; };
  let link = parse(hash), known = null;
  try { known = JSON.parse(read(LINK)); } catch { /* испорчена — спросим заново */ }
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const app = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  /** Просьба о личной ссылке: первое открытие, другой браузер или сменился ключ. */
  const gate = problem => {
    const input = make('input', { type: 'url', placeholder: 'Личная ссылка', autocomplete: 'off', ariaLabel: 'Личная ссылка' });
    const note = make('p', { className: 'bad', textContent: problem || '', hidden: !problem });
    const button = make('button', { type: 'submit', textContent: 'Вставить и открыть' });
    const form = make('form', { className: 'gate', noValidate: true }, make('h1', { textContent: 'Life OS' }),
      make('p', { textContent: 'Нужна личная ссылка. Она там, где сайт уже открывается: «Настройки» → «Личная ссылка».' }),
      make('p', { textContent: 'На этом же телефоне: нажмите там «Скопировать», вернитесь сюда и нажмите кнопку ниже.' }),
      make('p', { textContent: 'С компьютера: нажмите там «Показать» и наведите камеру телефона на код.' }), note, input, button);
    input.oninput = () => { button.textContent = input.value ? 'Открыть' : 'Вставить и открыть'; };
    form.onsubmit = async e => {
      e.preventDefault();
      const typed = input.value, next = parse(typed || await navigator.clipboard?.readText?.().catch(() => '') || '');
      if (!next) { note.hidden = false; note.textContent = typed ? 'Это не личная ссылка. В ней после знака # длинный ключ.' : 'Ссылка не скопирована. Скопируйте её или вставьте в поле.'; return; }
      if (app) write('life-hint', '1'); // иконка уже есть, подсказка про неё не нужна
      location.replace(location.pathname + '#~' + next.id + '.' + next.key);
      location.reload();
    };
    root.replaceChildren(form);
  };
  /* Код сайта приходит с сервера, поэтому чужая ссылка открыла бы чужому коду всё, что лежит на устройстве. На другой сервер
     переходим только с согласия человека и с чистого листа. Новый ключ своего сервера принимаем молча. */
  if (link && known?.id && known.id !== link.id) {
    const go = await new Promise(answer => root.replaceChildren(make('div', { className: 'gate' }, make('h1', { textContent: 'Другой сервер' }),
      make('p', { textContent: 'Эта ссылка ведёт не на ваш сервер. Если вы не делали новое развертывание в Google, вернитесь к своему сайту.' }),
      make('button', { type: 'button', textContent: 'Вернуться к своему сайту', onclick: () => answer(false) }),
      make('button', { type: 'button', className: 'quiet', textContent: 'Перейти и стереть данные на этом устройстве', onclick: () => answer(true) }))));
    if (go) { try { localStorage.clear(); await caches.delete('life-code'); } catch { /* память закрыта */ } }
    else link = known;
    root.replaceChildren();
  }
  link ||= known;
  if (!link?.id || !link.key) return gate();
  write(LINK, JSON.stringify(link));
  /* На iPhone ключ всегда остаётся в адресе. Страницу перекладывают из окошка старой иконки в Safari, оттуда — на экран «Домой»,
     и у каждого своя память: ключ едет только в ссылке. На «приложение» (app) полагаться нельзя: окошко старой иконки
     тоже называет себя приложением, и сайт там уже прятал ключ (25.12.2026). */
  const tail = iphone ? '~' + link.id + '.' + link.key : '', place = start ? '' : hash.slice(1).split('~')[0];
  history.replaceState(null, '', location.pathname + (place || tail ? '#' + place + tail : ''));

  /* ---------- Сервер ---------- */
  let refused = false;
  async function call(name, body) {
    let reply;
    try {
      const got = await fetch('https://script.google.com/macros/s/' + link.id + '/exec', {
        method: 'POST', body: JSON.stringify({ key: link.key, name, body }), credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout?.(100000),
      });
      reply = JSON.parse(await got.text());
    } catch (e) { throw new Error(e instanceof SyntaxError ? 'Google ответил с ошибкой. Повторяем.' : 'Нет связи. Проверьте интернет и повторите.'); }
    if (reply.code === 'key' && !refused) { refused = true; gate('Ключ больше не подходит. Откройте новую личную ссылку.'); }
    if (reply.error) throw Object.assign(new Error(reply.error), { code: reply.code });
    return reply.value;
  }
  // Прошлые запуски, которые не дошли до экрана. Два — берём код заново, больше — ещё и данные; неотправленные записи не трогаем.
  const failed = +read(BOOT) || 0;
  if (failed > 2) write(COPY, null);
  // Версия данных, которая уже есть на устройстве: сервер не станет пересылать то же самое.
  const have = +(read(COPY)?.slice(0, 60).match(/^\{"main":\{"version":(\d+)/) || [])[1] || undefined;
  // Данные просим сразу, пока распаковывается сам сайт.
  window.lifeFirst = call('api', [{ op: 'all', have }]);
  window.lifeFirst.catch(() => {});

  /* ---------- Код сайта: копия на устройстве ---------- */
  const number = text => text?.match(/lifeBuild="(\w+)"/)?.[1];
  const kept = async () => { try { return await (await (await caches.open('life-code')).match('code'))?.text(); } catch { return null; } };
  const keep = async text => { try { await (await caches.open('life-code')).put('code', new Response(text)); return true; } catch { return false; } };
  /** Тишину не ждём: через несколько секунд спрашиваем ещё раз и берём первый ответ. */
  async function download() {
    let got = null;
    const ask = async wait => {
      if (wait) await new Promise(r => setTimeout(r, wait));
      if (got) return got;
      const text = await call('page');
      if (!number(text)) throw new Error('Сайт пришёл не полностью.');
      return (got = text);
    };
    const text = await Promise.any((navigator.onLine ? [0, 6000, 15000] : [0]).map(ask)).catch(e => { throw e.errors[0]; });
    await keep(text);
    return text;
  }
  const unpack = async text => new Response(new Blob([Uint8Array.from(atob(text), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  const say = (text, again) => root.replaceChildren(make('p', { className: 'apploading', textContent: text }), ...(again
    ? [make('div', { className: 'gate', style: 'padding-top:16px' }, make('button', { type: 'button', textContent: 'Открыть ещё раз', onclick: again }))] : []));
  const open = async text => {
    const [, css, js, data] = text.match(/CSS="([^"]*)",JS="([^"]*)",DATA="([^"]*)"/), [style, script, starter] = await Promise.all([unpack(css), unpack(js), data && !have ? unpack(data) : '']);
    return { text, style, script, starter: starter && JSON.parse(starter) };
  };
  try {
    const old = await kept();
    let site = old && failed < 2 ? await open(old).catch(() => null) : null; // не открылась — копия повреждена
    if (!site) {
      say('Открываем ваше пространство…');
      site = await open(await download().catch(e => { if (old && e.code !== 'key') return old; throw e; }));
    }
    const { text, style, script, starter } = site;
    write(BOOT, String(failed + 1));
    if (starter) window.lifeStarter = starter;
    window.lifeBuild = number(text);
    window.lifeHome = {
      call, have, tail, app, lasting: write('life-test', '1'), link: location.origin + location.pathname + '#~' + link.id + '.' + link.key,
      /** Экран открылся: код рабочий. */
      started() { write(BOOT, null); },
      /** Новая версия сайта: скачать, чтобы следующий запуск был уже с ней. */
      async update(build) { return number(await kept()) === build || number(await download()) === build; },
    };
    document.head.append(make('style', { textContent: style }));
    document.head.append(make('link', { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap', media: 'print', onload() { this.media = 'all'; } }));
    document.body.append(make('script', { type: 'module', src: URL.createObjectURL(new Blob([script], { type: 'text/javascript' })), onerror: () => say('Сайт не запустился.', () => { write(BOOT, '2'); location.reload(); }) }));
  } catch (e) {
    if (!refused) say(e.message || 'Сайт не открылся.', () => location.reload());
    return;
  }

  /* ---------- Как приложение ---------- */
  navigator.serviceWorker?.register('sw.js').catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
  if (!iphone) document.head.append(make('link', { rel: 'manifest', href: 'app.webmanifest' }));
  else if (start || (!read('life-hint') && (!app || !hash.includes('~')))) { // своя иконка всегда открывает ссылку с ключом
    // Из окошка старой иконки на экран «Домой» не добавить: сначала Safari. В iOS 26 «Поделиться» спрятано за тремя точками.
    const bar = make('div', { className: 'homebar' }, make('span', { textContent: app ? 'Нажмите компас: сайт откроется в Safari, там останется добавить иконку'
      : 'Чтобы сайт стал приложением: ••• у адреса → «Поделиться» → «На экран „Домой“» → «Добавить»' }),
      make('button', { type: 'button', textContent: '×', ariaLabel: 'Скрыть', onclick: () => { bar.remove(); write('life-hint', '1'); } }));
    document.body.prepend(bar);
  }
})();
