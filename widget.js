/* Life OS: виджеты iPhone для приложения Scriptable. Работают без подписки Claude, цифры берут прямо из базы сайта.
   На телефон вставлен короткий загрузчик (его копируют на сайте: «Настройки» → «Виджеты»). Он скачивает этот файл, хранит
   копию и сам берёт новую. Здесь только код: личную ссылку и номера таблиц загрузчик передаёт в LIFE.
   Вид выбирает параметр виджета: бюджет, накопления, реклама, проекты, блог, расход. Проверка: node tools/scriptable.mjs */
module.exports = async LIFE => {
  /* ---------- Даты: по Ташкенту, расчётный месяц с 5-го по 4-е ---------- */
  const DAY = 864e5, HOUR = 36e5, ZONE = 5 * HOUR;
  const today = () => new Date(Date.now() + ZONE).toISOString().slice(0, 10);
  const serial = d => Date.parse(d + 'T00:00:00Z') / DAY, dayAt = n => new Date(n * DAY).toISOString().slice(0, 10);
  const shift = (m, by) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + by, 1)).toISOString().slice(0, 7);
  const period = d => (+d.slice(8, 10) < 5 ? shift(d.slice(0, 7), -1) : d.slice(0, 7));
  const MON = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const NAME = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  const IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
  const OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const at = (names, m) => names[+m.slice(5, 7) - 1], shortDay = d => +d.slice(8, 10) + ' ' + at(MON, d);

  /* ---------- Числа ---------- */
  const group = n => String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
  const money = n => (n < 0 ? '−' : '') + group(n), usd = n => (n < 0 ? '−' : '') + '$' + group(n);
  const mln = n => { const a = Math.abs(n); return (n < 0 ? '−' : '') + (a >= 99950000 ? group(a / 1e6) : String(Math.round(a / 1e5) / 10).replace('.', ',')); };
  const short = n => { const a = Math.abs(n), s = n < 0 ? '−' : ''; return a >= 999500 ? s + mln(a) + '\u00a0млн' : a >= 1000 ? s + Math.round(a / 1000) + '\u00a0тыс.' : s + Math.round(a); };
  const signed = (n, f = money) => (n > 0 ? '+' : '') + f(n);
  const total = (list, f = x => x.amount) => list.reduce((n, x) => n + f(x), 0);
  const many = (n, one, few, lot) => { const a = n % 10, b = n % 100; return n + ' ' + (a === 1 && b !== 11 ? one : a > 1 && a < 5 && (b < 12 || b > 14) ? few : lot); };
  const same = s => String(s ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const title = s => { const x = String(s ?? '').trim(); return x.charAt(0).toUpperCase() + x.slice(1); };

  /* ---------- Память телефона и сервер ---------- */
  const files = FileManager.local(), path = name => files.joinPath(files.libraryDirectory(), 'life-os-' + name + '.json');
  const load = name => { try { return JSON.parse(files.readString(path(name))); } catch (e) { return null; } };
  const keep = (name, value) => { try { files.writeString(path(name), JSON.stringify(value)); } catch (e) { logError(e); } };
  const [, server, key] = String(LIFE.link).match(/~([\w-]{20,})\.([\w-]{40,})/) || [];
  /** Все запросы можно повторять: запись с тем же номером второй раз ничего не меняет. */
  async function ask(name, body) {
    for (let i = 0; ; i++) {
      try {
        const r = new Request('https://script.google.com/macros/s/' + server + '/exec');
        r.method = 'POST'; r.headers = { 'Content-Type': 'text/plain;charset=utf-8' }; r.timeoutInterval = 9 + i * 4;
        r.body = JSON.stringify({ key, name, body });
        const answer = JSON.parse(await r.loadString());
        if (answer.error) throw Object.assign(new Error(answer.code === 'key' ? 'Ссылка устарела. Скопируйте код на сайте заново.' : answer.error), { code: answer.code || 'server' });
        return answer.value;
      } catch (e) { if (e.code || i === 1) throw e.code ? e : new Error('Нет связи'); }
    }
  }

  /* ---------- Данные ---------- */
  const row = o => ({ op: 'set', path: 'inbox/' + o.id, data: { items: [o] } });
  /** База: настройки, операции и быстрые записи. Копию моложе max мс не перечитываем: виджеты обновляются разом. */
  async function base(max) {
    let d = load('data'), queue = load('queue') || [];
    const began = Date.now();
    if (d && Date.now() - d.at < max) return queue.length ? { ...d, inbox: [...d.inbox, ...queue] } : d;
    try {
      const seen = d && new Set([...d.tx.map(t => t.id), ...d.folded]);
      if (seen) queue = queue.filter(o => !seen.has(o.id));
      // Одним запросом: записи, которые ещё не дошли, и свежие данные. Повтор ничего не задваивает: номер записи тот же.
      const r = await ask('api', [...queue.map(row), { op: 'all', have: d ? d.version : undefined }]), docs = new Map(r.out.at(-1).map(x => [x.path, x.data]));
      const main = docs.get('finance/main'), folded = (main && main.folded) || [], list = from => [...docs].filter(([p]) => p.startsWith(from)).sort((a, b) => (a[0] < b[0] ? -1 : 1));
      if (!main || !main.data) throw new Error('База пуста');
      const { rate } = docs.get('rates/usd') || {};
      d = {
        at: Date.now(), version: main.version, data: main.data, folded, rate: main.data.usdRateMode === 'manual' ? main.data.manualUsdRate : rate || main.data.manualUsdRate || 0,
        tx: r.short && d ? d.tx : list('tx/').flatMap(([, v]) => v.items),
        // Быстрая запись ждёт здесь, пока сайт не разложит её по месяцам; folded — уже разложенные.
        inbox: list('inbox/').filter(([p]) => !folded.includes(p.slice(6))).flatMap(([, v]) => v.items).filter(t => !folded.includes(t.id)),
      };
      // Пока ждали ответа, рядом могли записать ещё один расход: убираем из очереди только отправленное, чужое сохраняем.
      const sent = new Set(queue.map(o => o.id)), late = load('data');
      if (late && late.at > began) d.inbox.push(...late.inbox.filter(t => !folded.includes(t.id) && !d.inbox.some(x => x.id === t.id)));
      keep('data', d); keep('queue', (load('queue') || []).filter(o => !sent.has(o.id) && !(seen && seen.has(o.id))));
      d.inbox = [...d.inbox, ...load('queue')];
    } catch (e) {
      if (!d || e.code === 'key') throw e;
      d.error = e.message;
      d.inbox = [...d.inbox, ...queue];
    }
    return d;
  }
  /** Каждая операция один раз. */
  const all = d => { const ids = new Set(); return [...d.tx, ...d.inbox].filter(t => !ids.has(t.id) && ids.add(t.id)); };

  const TAB = 'Life OS · Проекты', STEPS = ['Сценарий готов', 'Сценарий согласован', 'Отснято', 'Видео согласовано', 'Видео опубликовано', 'Оплачено'];
  const NEXT = ['Написать сценарий', 'Согласовать сценарий', 'Снять видео', 'Согласовать видео', 'Опубликовать', 'Ждём оплату'];
  const sheet = (tool, input, id) => ask('sheets', { tool, id, input: { spreadsheetId: LIFE.books[1], ...input } });
  /** Лист проектов. Колонки ищем по заголовкам: их могли переставить. */
  async function projects(max) {
    let p = load('projects');
    if (p && Date.now() - p.at < max) return p;
    try {
      const { values } = await sheet('get_values', { range: `'${TAB}'!A3:Z250` }), head = (values && values[0]) || [];
      const col = name => { const i = head.findIndex(h => same(h).startsWith(same(name))); if (i < 0) throw new Error('В таблице нет колонки «' + name + '»'); return i; };
      const who = col('Рекламодатель'), from = col('Источник'), subs = col('Подписчики'), kind = col('Тип'), sum = col('Сумма ($)'), due = col('Дедлайн'), steps = STEPS.map(col);
      const number = v => Number(String(v ?? '').replace(/[^\d,.-]/g, '').replace(',', '.')) || 0;
      const date = v => { const m = String(v ?? '').match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/); return m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : ''; };
      const label = values.find(r => r.some(c => String(c).startsWith('Курс'))), course = label ? number(label[label.findIndex(c => String(c).startsWith('Курс')) + 1]) : 0;
      const last = values.reduce((n, r, i) => (i && String(r[who] ?? '').trim() ? i : n), 0), tab = (p && p.tab) ?? (await sheet('get_spreadsheet', {})).sheets.map(s => s.properties).find(s => s.title === TAB).sheetId;
      p = { at: Date.now(), course, steps, tab, free: 4 + last, cols: { who, from, subs, kind, sum, due }, items: values.map((r, i) => (i && String(r[who] ?? '').trim() ? { row: 3 + i, who: title(r[who]), kind: String(r[kind] ?? '').trim(), sum: number(r[sum]), due: date(r[due]), done: steps.map(c => same(r[c]) === 'да') } : null)).filter(Boolean) };
      keep('projects', p);
    } catch (e) { if (!p || e.code === 'key') throw e; p.error = e.message; }
    return p;
  }

  /* ---------- Расчёты: те же, что на сайте (modules/wallet-C_U0eClC.js) ---------- */
  function budget(d, day) {
    const { data } = d, month = period(day), spent = new Map(), cats = new Map(), days = new Map();
    let first = data.start;
    for (const t of all(d)) {
      if (t.account !== 'daily' && t.type !== 'transfer') continue;
      const m = period(t.date);
      if (m < first) first = m;
      if (t.type !== 'expense' || t.account !== 'daily') continue;
      spent.set(m, (spent.get(m) || 0) + t.amount);
      if (m === month) cats.set(t.cat, (cats.get(t.cat) || 0) + t.amount);
      days.set(t.date, (days.get(t.date) || 0) + t.amount);
    }
    const more = data.budgetAdditions || [], plan = m => (data.budgets[m] ?? data.monthly) + total(more.filter(a => a.period === m)) - total(more.filter(a => a.source === 'credit' && shift(a.period, 1) === m));
    let have = plan(month);
    for (let m = first; m < month; m = shift(m, 1)) have += plan(m) - (spent.get(m) || 0);
    const used = spent.get(month) || 0, left = have - used, rest = serial(shift(month, 1) + '-05') - serial(day);
    return { month, all: have, spent: used, left, rest, today: days.get(day) || 0, perDay: Math.max(0, Math.floor(left / Math.max(1, rest))), over: left < 0,
      share: left < 0 ? 1 : have > 0 ? Math.min(1, left / have) : 0, cats: [...cats].filter(c => c[1] > 0).sort((a, b) => b[1] - a[1]) };
  }
  const RATE = 0.18; // ожидаемые проценты банка: вся сумма под 18% годовых, только для показа
  function savings(d, day) {
    const month = period(day), by = new Map(), ops = [];
    let sum = d.data.initialSavings;
    for (const t of all(d)) {
      const n = t.type === 'transfer' ? (t.account === 'savings' ? -t.amount : t.amount) : t.account !== 'savings' ? 0 : t.type === 'expense' ? -t.amount : t.amount;
      if (!n) continue;
      sum += n; by.set(period(t.date), (by.get(period(t.date)) || 0) + n);
      ops.push({ date: t.date, sum: n, name: t.type === 'transfer' ? 'Перевод' : same(t.cat) === 'блог' && t.sub ? t.cat + ', ' + t.sub : t.cat || 'Проценты с банка' });
    }
    const months = [], from = [d.data.savingsStart || d.data.start, ...by.keys()].sort()[0];
    for (let m = from; m <= month; m = shift(m, 1)) months.push({ month: m, sum: by.get(m) || 0 });
    return { month, sum, change: by.get(month) || 0, usd: d.rate ? sum / d.rate : 0, rate: d.rate, interest: Math.max(0, sum) * RATE / 12, next: shift(day.slice(0, 7), 1), months, ops: ops.reverse().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)) };
  }
  /** Доходы и траты блога по месяцам: как строки листов «Реклама», «Мобилограф» и «Расходы блога» (blog-sheet.js). */
  function blog(d, day) {
    const by = new Map(), now = period(day);
    for (const t of all(d)) {
      if (t.activity !== 'blog' && !(t.account === 'savings' && ['блог', 'расходы с блога', 'мобилограф'].includes(same(t.cat)))) continue;
      const i = t.type === 'income' && t.cat !== 'Проценты с банка' ? 0 : t.type === 'expense' ? 1 : -1;
      if (i < 0) continue;
      const m = period(t.date), x = by.get(m) || [0, 0];
      x[i] += t.amount; by.set(m, x);
    }
    const months = [];
    let sum = 0;
    if (by.size) for (let m = [...by.keys()].sort()[0]; m <= [now, ...by.keys()].sort().at(-1); m = shift(m, 1)) { const [plus, minus] = by.get(m) || [0, 0]; months.push({ month: m, plus, minus, sum: (sum += plus - minus) }); }
    return { months, now: months.find(x => x.month === now) || { month: now, plus: 0, minus: 0, sum }, plus: total(months, x => x.plus), minus: total(months, x => x.minus) };
  }
  /** Неоплаченные проекты: сначала просроченные, потом те, за которые ждём деньги. */
  function board(p, day) {
    const items = p.items.filter(x => !x.done[5]).map(x => ({ ...x, due: x.due, paid: x.done[4], late: !x.done[4] && !!x.due && x.due < day }));
    const rank = x => (x.late ? 0 : x.paid ? 1 : 2);
    items.sort((a, b) => rank(a) - rank(b) || (a.due || '9').localeCompare(b.due || '9') || a.row - b.row);
    const sum = total(items, x => x.sum), due = total(items.filter(x => x.paid), x => x.sum);
    return { items, sum, due, work: sum - due };
  }
  /** Частые траты за 90 дней: категория, подкатегория и на кого она обычно. */
  function habits(d, day) {
    const by = new Map(), from = dayAt(serial(day) - 90);
    for (const t of all(d)) {
      if (t.type !== 'expense' || t.account !== 'daily' || !t.cat) continue;
      const k = t.cat + '|' + (t.sub || ''), x = by.get(k) || { cat: t.cat, sub: t.sub || '', n: 0, who: {} }, w = t.date >= from ? 1000 : 1;
      x.n += w; x.who[t.person || 'Муж'] = (x.who[t.person || 'Муж'] || 0) + w; by.set(k, x);
    }
    const list = [...by.values()].sort((a, b) => b.n - a.n), often = new Map();
    for (const x of list) often.set(same(x.sub), (often.get(same(x.sub)) || 0) + 1);
    const vague = x => ['себе', 'домой'].includes(same(x.sub)) || often.get(same(x.sub)) > 1; // «Себе», «Другое» без категории непонятны
    return list.map(x => ({ cat: x.cat, sub: x.sub, name: !x.sub ? x.cat : vague(x) ? x.cat + ' ' + x.sub.toLowerCase() : x.sub, person: Object.entries(x.who).filter(([p]) => p !== 'Не указано').sort((a, b) => b[1] - a[1]).map(([p]) => p)[0] || 'Муж' }));
  }

  /* ---------- Рисование: цвет — один или [светлая, тёмная] ---------- */
  const hex = s => new Color(s.slice(0, 7), s.length > 7 ? parseInt(s.slice(7), 16) / 255 : 1), tone = c => (Array.isArray(c) ? Color.dynamic(hex(c[0]), hex(c[1])) : hex(c));
  const say = (to, s, size, weight, color, scale) => { const t = to.addText(String(s)); t.font = Font[weight + 'SystemFont'](size); t.textColor = tone(color); t.lineLimit = 1; if (scale) t.minimumScaleFactor = scale; return t; };
  const line = (to, gap = 0) => { const s = to.addStack(); s.centerAlignContent(); s.spacing = gap; return s; };
  const column = (to, gap = 0) => { const s = to.addStack(); s.layoutVertically(); s.spacing = gap; return s; };
  const middle = (to, draw) => { const s = line(to); s.addSpacer(); draw(s); s.addSpacer(); };
  /** Ячейка точного размера, содержимое по центру. Без распорок: каждая забрала бы у текста 8 точек. */
  const cell = (to, w, h, draw) => { const s = line(to); s.size = new Size(w, h); draw(s); return s; };
  const icon = (to, name, size, color) => { const i = to.addImage(SFSymbol.named(name).image); i.imageSize = new Size(size, size); i.tintColor = tone(color); };
  /** Кнопка прямо в виджете: Scriptable 1.8, iOS 17. id — «размер:вид:действие:что». */
  const canPress = typeof new ListWidget().addStack().setAction === 'function';
  let shape = 'medium'; // размер виджета, который сейчас рисуем
  const press = (to, label, ...id) => { if (canPress) to.setAction(label, { id: [shape, ...id].map(encodeURIComponent).join(':') }); return to; };
  /** Полоса на всю ширину: доли подряд, [[доля, цвет], …]. Ширину виджета знать не нужно. */
  function bar(to, h, parts) {
    const s = to.addStack(), g = new LinearGradient(), colors = [], places = [];
    let from = 0;
    for (const [share, color] of parts.filter(x => x[0] > 0.0001)) { const till = Math.min(1, from + share); colors.push(tone(color), tone(color)); places.push(from, till); from = till; }
    places[places.length - 1] = 1;
    Object.assign(g, { colors, locations: places, startPoint: new Point(0, 0.5), endPoint: new Point(1, 0.5) });
    Object.assign(s, { size: new Size(0, h), cornerRadius: h / 2, backgroundGradient: g });
    s.addSpacer();
  }
  const block = (to, w, h, color, r = 3) => { const s = to.addStack(); Object.assign(s, { size: new Size(w, h), cornerRadius: Math.min(r, h / 2), backgroundColor: tone(color) }); s.addSpacer(); };
  const blank = (to, w, h) => { const s = to.addStack(); s.size = new Size(w, h); s.addSpacer(); };
  /** Плитка или кнопка во всю долю строки, подпись по центру. */
  const tile = (to, h, ground, label, size, color, { r = 10, two = false, weight = 'semibold' } = {}) => {
    const b = line(to); Object.assign(b, { size: new Size(0, h), cornerRadius: r, backgroundColor: tone(ground) });
    b.addSpacer(); if (typeof label === 'function') label(b); else { const t = say(b, label, size, weight, color, 0.7); if (two) { t.lineLimit = 2; t.centerAlignText(); } } b.addSpacer();
    return b;
  };
  const pill = (to, label, ground, color, h = 32) => { const b = line(to); Object.assign(b, { size: new Size(0, h), cornerRadius: h / 2, backgroundColor: tone(ground) }); b.setPadding(0, 12, 0, 12); say(b, label, 14, 'semibold', color); return b; };
  /** Список: много строк — на всю высоту, мало — прижат к низу, чтобы они не разъезжались. */
  function rows(to, list, most, gap, draw) {
    const full = list.length > most - 1;
    list.slice(0, most).forEach((x, i) => { if (full) to.addSpacer(); else if (i || gap < 20) to.addSpacer(gap); draw(x); });
  }

  const BLUE = { ground: ['#1B3A6B', '#14294D'], ink: '#FFFFFF', gray: '#FFFFFFC4', fill: '#8AB8FF', well: '#FFFFFF2E', bad: '#FF9A8F' };
  const GREEN = { ground: ['#0F5132', '#0B3A25'], ink: '#FFFFFF', gray: '#FFFFFFC4', up: '#7FE3A8', down: '#FFA69C', well: '#FFFFFF2E' };
  const VIOLET = { ground: ['#43297A', '#321E5E'], ink: '#FFFFFF', gray: '#FFFFFFC9', gold: '#FFD166', lilac: '#BFA6FF', bad: '#FFA69C', well: '#FFFFFF2E' };
  const WHITE = { ground: ['#FFFFFF', '#16202E'], ink: ['#14294D', '#EFEFEF'], gray: ['#5B6B85', '#B4BECC'], up: ['#14804A', '#6FD3A0'], down: ['#C93B45', '#FF9A8F'], now: ['#E3ECFF', '#2A3D66'], line: ['#14294D26', '#EFEFEF33'], blue: ['#2563EB', '#8AB8FF'], tile: ['#E3ECFF', '#26375C'], key: ['#EEF1F6', '#26313F'] };
  const plain = { ink: '#FFFFFF', gray: '#FFFFFF99' }; // экран блокировки красит сам
  /** Место внутри полей. Точный размер виджета Scriptable не сообщает: берём наименьший для такого экрана, остаток разойдётся в промежутки. */
  const screen = Device.screenSize(), side = Math.min(screen.width, screen.height), ROOM = { small: [0.386, 0.386], medium: [0.827, 0.386], large: [0.827, 0.864] };
  const REAL = { 420: { small: [171, 171], medium: [365, 171], large: [365, 380] } }; // iPhone владельца: средний замерен по скриншоту 25.12.2026, большой с запасом
  const room = fam => ((REAL[side] || {})[fam] || (ROOM[fam] || ROOM.medium).map(k => Math.floor(side * k))).map(n => n - 32);
  const columnWidth = (space, n) => Math.floor((space - 8 * (n - 1)) / n); // между столбиками распорки, каждая не меньше 8

  const site = (part = '') => LIFE.link.replace(/#[^~]*/, '#' + part);
  const run = q => { const u = URLScheme.forRunningScript(); return u + (u.includes('?') ? '&' : '?') + Object.entries(q).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&'); };
  /** Нет связи: показываем, на какое время цифры. */
  const asOf = x => { if (Date.now() - x.at < HOUR) return ''; const t = new Date(x.at + ZONE).toISOString(); return 'на ' + (t.slice(0, 10) === today() ? t.slice(11, 16) : shortDay(t.slice(0, 10))); };

  /* ---------- Что выбрано в виджетах: набранная сумма, открытый проект, месяц. Забывается через 10 минут ---------- */
  const PAUSE = 6e5, UNDO = 9e5, all_ = load('state') || {}, state = Date.now() - (all_.at || 0) < PAUSE ? all_ : { entry: { last: all_.entry && all_.entry.last } };
  const of = kind => (state[kind] ||= {});
  /** Первая строка: подпись и «Обновить». */
  const top = (w, kind, label, size, color, scale) => { const s = line(w); say(s, label, size, 'regular', color, scale); s.addSpacer(); if (canPress) { const b = line(s); b.size = new Size(28, 22); b.addSpacer(); icon(b, 'arrow.clockwise', 15, color); press(b, 'Обновить', kind, 'refresh'); } };
  /** Листание длинного списка: номер страницы справа от заголовка. Возвращает строки страницы. */
  const pages = (s, kind, list, size, color) => {
    const n = canPress ? Math.ceil(list.length / size) : 1; if (n < 2) return list.slice(0, size);
    const page = (of(kind).page || 0) % n, b = line(s, 3); b.size = new Size(50, 22); b.addSpacer(); say(b, page + 1 + '/' + n, 13, 'regular', color); icon(b, 'chevron.right', 11, color); press(b, 'Дальше', kind, 'page');
    return list.slice(page * size, page * size + size);
  };

  /* ---------- Виджеты ---------- */
  const PEOPLE = ['Муж', 'Жена', 'Дочь', 'Общее'], KEYS = { medium: ['1', '2', '3', '4', '5', 'del', '6', '7', '8', '9', '0', '000'], large: ['1', '2', '3', 'del', '4', '5', '6', '000', '7', '8', '9', '0'] };
  const nameOf = x => x.who + (x.kind ? ', ' + x.kind.toLowerCase() : ''), idOf = x => [x.row, x.who, x.sum].join('|');
  const find = (p, id) => { const [row, who, sum] = String(id || '').split('|'), like = p.items.filter(x => x.who === who && x.sum === +sum); return like.find(x => x.row === +row) || (like.length === 1 ? like[0] : null); }; // строку могли сдвинуть
  const KINDS = {
    budget: {
      param: 'бюджет', look: BLUE, link: () => site(), read: base, title: 'Остаток бюджета', facts: budget,
      draw(w, fam, f, d) {
        const c = BLUE, small = fam === 'small', word = f.over ? 'Перерасход' : 'Осталось', color = f.over ? c.bad : c.ink;
        const pace = f.over ? 'Бюджет закончился' : short(f.perDay) + ' в день', old = asOf(d);
        if (small) {
          top(w, 'budget', word, 15, c.gray, 0.8); say(w, short(f.left), 30, 'bold', color, 0.7); say(w, old ? 'Данные ' + old : 'из ' + short(f.all), 13, 'regular', c.gray, 0.8);
          w.addSpacer(); bar(w, 14, [[f.share, f.over ? c.bad : c.fill], [1 - f.share, c.well]]); w.addSpacer(6); say(w, pace, 13, 'regular', c.gray, 0.8);
          return;
        }
        top(w, 'budget', word + ' из ' + short(f.all) + (old ? ' · ' + old : ''), 15, c.gray, 0.7); say(w, money(f.left) + ' сум', 34, 'bold', color, 0.6);
        w.addSpacer(fam === 'medium' ? null : 10); bar(w, 18, [[f.share, f.over ? c.bad : c.fill], [1 - f.share, c.well]]); w.addSpacer(8);
        const s = line(w); say(s, pace, 15, 'semibold', c.ink); s.addSpacer(); say(s, many(f.rest, 'день', 'дня', 'дней') + ' до 5-го', 15, 'regular', c.gray);
        if (fam === 'medium') return;
        w.addSpacer(f.cats.length > 5 ? 14 : null); const h = line(w); say(h, 'Потрачено ' + money(f.spent), 15, 'semibold', c.ink); h.addSpacer();
        rows(w, pages(h, 'budget', f.cats, 6, c.gray), 6, 14, ([name, sum]) => { const r = line(w, 8); say(r, name, 15, 'regular', c.gray); r.addSpacer(); say(r, money(sum), 15, 'regular', c.ink); });
      },
      lock: f => ({ round: [Math.round(f.share * (f.over ? 0 : 100)) + '%', 'бюджет'], lines: ['Остаток бюджета', money(f.left) + ' сум', f.over ? 'Бюджет закончился' : short(f.perDay) + ' в день'], one: 'Бюджет: ' + short(f.left) }),
    },
    savings: {
      param: 'накопления', look: GREEN, link: () => site('savings'), read: base, title: 'Накопления', facts: savings,
      draw(w, fam, f, d) {
        const c = GREEN, old = asOf(d), dollars = f.usd ? '≈ ' + usd(f.usd) : '', mark = n => (n < 0 ? c.down : c.up);
        if (fam === 'small') {
          top(w, 'savings', 'Накопления', 15, c.gray, 0.7); say(w, short(f.sum), 30, 'bold', c.ink, 0.7); if (old) say(w, 'Данные ' + old, 13, 'regular', c.gray, 0.8); else if (dollars) say(w, dollars, 15, 'semibold', c.ink, 0.8);
          w.addSpacer(); say(w, 'Проценты за ' + at(MON, f.next), 13, 'regular', c.gray); say(w, '+' + short(f.interest), 20, 'bold', c.up, 0.8);
          return;
        }
        top(w, 'savings', 'Накопления' + (old ? ' · ' + old : f.rate ? ' · $1 = ' + group(f.rate) : ' всего'), 15, c.gray, 0.7); say(w, money(f.sum) + ' сум', 34, 'bold', c.ink, 0.6);
        if (fam === 'medium') {
          w.addSpacer(); const s = line(w), a = column(s, 2); say(a, 'Проценты за ' + at(NAME, f.next), 13, 'regular', c.gray, 0.8); say(a, '+' + money(f.interest), 20, 'bold', c.up, 0.8);
          s.addSpacer(); const b = column(s, 2); say(b, dollars || 'Прирост', 13, 'semibold', c.ink); say(b, signed(f.change, short) + ' за ' + at(MON, f.month), 17, 'semibold', mark(f.change), 0.75);
          return;
        }
        w.addSpacer(2); const s = line(w, 8); if (dollars) say(s, dollars, 15, 'semibold', c.ink); say(s, signed(f.change, short) + ' за ' + at(MON, f.month), 15, 'semibold', mark(f.change)); s.addSpacer();
        w.addSpacer(4); const p = line(w, 8); say(p, 'Проценты за ' + at(NAME, f.next), 15, 'regular', c.gray); p.addSpacer(); say(p, '+' + money(f.interest), 15, 'semibold', c.up);
        w.addSpacer(10); say(w, 'Прирост по месяцам, млн', 13, 'regular', c.gray); w.addSpacer(2);
        // Столбик с нуля: вверх прирост, вниз убыль.
        const last = f.months.slice(-7), up1 = Math.max(0, ...last.map(x => x.sum)), low = Math.max(0, ...last.map(x => -x.sum)), k = 34 / Math.max(1, up1 + low), up = Math.round(up1 * k), down = Math.round(low * k), W = columnWidth(room(fam)[0], last.length), g = line(w);
        last.forEach((x, i) => {
          if (i) g.addSpacer();
          const v = column(g), n = Math.max(2, Math.round(Math.abs(x.sum) * k));
          const word = () => cell(v, W, 15, q => say(q, signed(x.sum, mln), 12, 'semibold', mark(x.sum), 0.7)), stick = color => cell(v, W, n, q => block(q, Math.min(24, W), n, color));
          if (x.sum >= 0) { if (up > n) blank(v, W, up - n); word(); stick(c.up); if (down) blank(v, W, down + 15); }
          else { blank(v, W, up + 15); stick(c.down); word(); if (down > n) blank(v, W, down - n); }
          cell(v, W, 16, q => say(q, at(MON, x.month), 12, x.month === f.month ? 'semibold' : 'regular', x.month === f.month ? c.ink : c.gray));
        });
        w.addSpacer(8); const o = line(w); say(o, 'Последние операции', 15, 'semibold', c.ink); o.addSpacer();
        for (const x of pages(o, 'savings', f.ops.slice(0, 20), 4, c.gray)) { w.addSpacer(); const r = line(w), q = line(r); q.size = new Size(54, 16); say(q, shortDay(x.date), 13, 'regular', c.gray); q.addSpacer(); say(r, x.name, 13, 'regular', c.ink); r.addSpacer(); say(r, signed(x.sum), 13, 'semibold', mark(x.sum)); }
      },
      lock: f => ({ round: [String(Math.round(f.sum / 1e6)), 'млн'], lines: ['Накопления', money(f.sum) + ' сум', f.usd ? '≈ ' + usd(f.usd) : signed(f.change, short) + ' за месяц'], one: 'Накопления: ' + short(f.sum) }),
    },
    promo: {
      param: 'реклама', look: VIOLET, link: () => site('blog'), title: 'Доход с рекламы', facts: (p, day) => ({ ...board(p, day), course: p.course, got: p.got }),
      /** К проектам — последние оплаты из базы: ими занят низ большого виджета, когда проектов мало. */
      async read(max) {
        const [p, d] = await Promise.all([projects(max), base(max).catch(() => null)]);
        return { ...p, got: d ? all(d).filter(t => t.type === 'income' && same(t.cat) === 'блог').sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, 5) : [] };
      },
      draw(w, fam, f, d) {
        const c = VIOLET, old = asOf(d), sums = f.course ? '≈ ' + short(f.sum * f.course) + ' сум' : many(f.items.length, 'проект', 'проекта', 'проектов');
        const by = new Map(); for (const x of f.items) if (x.paid) by.set(x.who, (by.get(x.who) || 0) + x.sum);
        const owed = [...by].sort((a, b) => b[1] - a[1]), parts = f.sum ? [[f.due / f.sum, c.gold], [f.work / f.sum, c.lilac]] : [[1, c.well]];
        if (fam === 'small') {
          top(w, 'promo', 'Ждём с рекламы', 13, c.gray, 0.7); say(w, usd(f.sum), 30, 'bold', c.ink, 0.7); say(w, old ? 'Данные ' + old : sums, 13, 'regular', c.gray, 0.8);
          w.addSpacer(); bar(w, 8, parts); w.addSpacer(5); say(w, f.due ? usd(f.due) + ' к оплате' : f.sum ? 'Всё в работе' : 'Всё оплачено', 13, 'semibold', f.due ? c.gold : c.ink, 0.8);
          if (owed.length) say(w, owed.map(x => x[0]).join(', '), 13, 'regular', c.ink, 0.8);
          return;
        }
        top(w, 'promo', 'Ждём с рекламы · ' + (old || sums), 15, c.gray, 0.7); say(w, usd(f.sum), 34, 'bold', c.ink, 0.6);
        w.addSpacer(fam === 'medium' ? null : 10); bar(w, 14, parts); w.addSpacer(7);
        const s = line(w); say(s, 'К оплате ' + usd(f.due), 15, 'semibold', c.gold); s.addSpacer(); say(s, 'В работе ' + usd(f.work), 15, 'semibold', c.lilac);
        if (fam === 'medium') { if (owed.length) { w.addSpacer(3); say(w, owed.map(x => x[0] + ' ' + usd(x[1])).join(', '), 13, 'regular', c.ink, 0.8); } return; }
        const few = f.items.length < 4 ? f.got.slice(0, 5 - f.items.length) : [], full = f.items.length > 5 || few.length > 1;
        w.addSpacer(full ? 14 : null); const h = line(w); say(h, f.items.length ? many(f.items.length, 'проект', 'проекта', 'проектов') + ' на ' + usd(f.sum) : 'Все проекты оплачены', 15, 'semibold', c.ink); h.addSpacer();
        rows(w, pages(h, 'promo', f.items, 6, c.gray), full ? Math.min(6, f.items.length) : 6, 14, x => { const r = line(w, 8); say(r, nameOf(x), 14, 'semibold', c.ink); r.addSpacer(); say(r, x.late ? 'срок был ' + shortDay(x.due) : x.paid ? 'к оплате' : x.due ? 'до ' + shortDay(x.due) : 'без срока', 13, 'regular', x.late ? c.bad : x.paid ? c.gold : c.gray); say(r, usd(x.sum), 14, 'semibold', c.ink); });
        if (!few.length) return;
        w.addSpacer(); w.addSpacer(4); say(w, 'Последние оплаты', 15, 'semibold', c.ink);
        for (const t of few) { w.addSpacer(); const r = line(w), q = line(r); q.size = new Size(54, 16); say(q, shortDay(t.date), 13, 'regular', c.gray); q.addSpacer(); say(r, title(t.advertiser || t.note || t.sub || 'Блог'), 14, 'regular', c.ink); r.addSpacer(); say(r, '+' + money(t.amount), 14, 'semibold', c.gold); }
      },
      lock: f => ({ round: [usd(f.sum), 'реклама'], lines: ['Ждём с рекламы', usd(f.sum), 'к оплате ' + usd(f.due)], one: 'Реклама: ' + usd(f.sum) }),
    },
    board: {
      param: 'проекты', look: VIOLET, link: () => run({ do: 'projects' }), read: projects, title: 'Проекты рекламы', facts: board,
      draw(w, fam, f, d) {
        const c = VIOLET, old = asOf(d), color = x => (x.late ? c.bad : x.paid ? c.gold : c.gray), step = x => Math.max(0, x.done.indexOf(false)), when = x => (x.paid || !x.due ? '' : (x.late ? ' · срок был ' : ' · до ') + shortDay(x.due));
        const s = of('board'), open = fam !== 'small' && s.open && find(f, s.open), touch = (r, x) => (canPress ? press(r, nameOf(x), 'board', 'open', idOf(x)) : (r.url = run({ do: 'project', id: idOf(x) })));
        if (fam === 'small') {
          top(w, 'board', 'Проекты', 15, c.gray, 0.7); say(w, usd(f.sum), 30, 'bold', c.ink, 0.7); if (old) say(w, 'Данные ' + old, 13, 'regular', c.gray, 0.8); w.addSpacer();
          const x = f.items[0]; if (!x) return void say(w, 'Всё оплачено', 15, 'semibold', c.ink);
          say(w, nameOf(x), 15, 'semibold', c.ink, 0.8); say(w, x.late ? 'срок был ' + shortDay(x.due) : NEXT[step(x)], 13, 'regular', color(x), 0.7);
          return;
        }
        if (open) {
          // Один проект: касание шага ставит или снимает отметку в таблице.
          const h = line(w, 8), b = cell(h, 30, 28, q => icon(q, 'chevron.left', 13, c.ink)); Object.assign(b, { cornerRadius: 9, backgroundColor: tone(c.well) }); press(b, 'Назад', 'board', 'close');
          say(h, nameOf(open), 15, 'semibold', c.ink); h.addSpacer(); say(h, usd(open.sum), 17, 'bold', c.ink);
          const row = (to, i, size) => { const on = open.done[i], r = line(to, size > 13 ? 8 : 6); icon(r, on ? 'checkmark.circle.fill' : 'circle', size + 4, on ? c.gold : c.gray); say(r, STEPS[i], size, on ? 'semibold' : 'regular', on ? c.ink : c.gray, 0.8); r.addSpacer(); press(r, STEPS[i], 'board', 'mark', i); };
          if (fam === 'large') { w.addSpacer(4); say(w, s.note || (open.due ? 'Срок ' + shortDay(open.due) : 'Без срока') + when(open).replace(/ · (до|срок был) .*/, open.late ? ', прошёл' : ''), 13, 'regular', s.note || open.late ? c.bad : c.gray, 0.7); STEPS.forEach((_, i) => { w.addSpacer(); row(w, i, 16); }); return; }
          if (s.note) { w.addSpacer(3); say(w, s.note, 13, 'regular', c.bad, 0.7); }
          const W = columnWidth(room(fam)[0], 2);
          [0, 1, 2].forEach(y => { w.addSpacer(); const r = line(w); [y, y + 3].forEach((i, n) => { if (n) r.addSpacer(); const q = line(r); q.size = new Size(W, s.note ? 20 : 24); row(q, i, 12); }); });
          return;
        }
        top(w, 'board', s.note || 'Ждём с рекламы' + (old ? ' · ' + old : f.due ? ' · ' + usd(f.due) + ' к оплате' : ''), 15, s.note ? c.gold : c.gray, 0.7);
        const h = line(w); say(h, usd(f.sum), fam === 'large' ? 28 : 26, 'bold', c.ink, 0.6); h.addSpacer();
        if (fam === 'large') { const b = pill(h, '+ Проект', c.well, c.ink, 30); b.url = run({ do: 'new' }); }
        if (!f.items.length) { w.addSpacer(); say(w, 'Всё оплачено', 15, 'semibold', c.ink); return; }
        if (fam === 'medium') {
          for (const [i, x] of f.items.slice(0, 3).entries()) {
            w.addSpacer(i && f.items.length > 2 ? 4 : null); const r = line(w, 12); touch(r, x); say(r, nameOf(x), 15, 'semibold', c.ink); r.addSpacer();
            const q = line(r, 3); x.done.forEach(on => block(q, 9, 9, on ? (x.late ? c.bad : x.paid ? c.gold : c.lilac) : c.well, 5));
            const m = line(r); m.size = new Size(64, 18); m.addSpacer(); say(m, usd(x.sum), 15, 'semibold', c.ink, 0.8);
          }
          if (f.items.length < 3) w.addSpacer();
          return;
        }
        if (f.items.length > 6) { w.addSpacer(4); const g = line(w); say(g, many(f.items.length, 'проект', 'проекта', 'проектов'), 13, 'regular', c.gray); g.addSpacer(); f.items = pages(g, 'board', f.items, 5, c.gray); } else if (f.items.length < 4) w.addSpacer();
        // Проектов мало — у каждого видна полоса шагов: сколько из шести уже сделано.
        rows(w, f.items, 6, f.items.length < 4 ? 20 : 12, x => {
          const box = column(w), r = line(box, 8); touch(box, x);
          const q = column(r, 1); say(q, nameOf(x), 15, 'semibold', c.ink); say(q, NEXT[step(x)] + when(x), 13, 'regular', color(x), 0.8); r.addSpacer(); say(r, usd(x.sum), 15, 'semibold', c.ink); icon(r, 'chevron.right', 11, c.gray);
          if (f.items.length > 3) return;
          box.addSpacer(8); const g = line(box, 4), i = step(x); x.done.forEach(on => { const s = g.addStack(); Object.assign(s, { size: new Size(0, 8), cornerRadius: 4, backgroundColor: tone(on ? (x.late ? c.bad : x.paid ? c.gold : c.lilac) : c.well) }); s.addSpacer(); });
          // Следующий шаг — одним касанием. Оплату отмечают на экране проекта: она сразу становится доходом.
          if (canPress && f.items.length < 3) { box.addSpacer(10); const b = tile(box, 34, c.well, i === 5 ? 'Отметить оплату' : 'Готово: ' + STEPS[i].toLowerCase(), 14, c.ink, { r: 17 }); press(b, 'Следующий шаг', 'board', i === 5 ? 'open' : 'step', idOf(x) + (i === 5 ? '' : '|' + i)); }
        });
      },
      lock: f => KINDS.promo.lock(f),
    },
    blog: {
      param: 'блог', look: WHITE, link: () => site('blog'), read: base, title: 'Заработок блога', facts: blog,
      draw(w, fam, f, d) {
        const c = WHITE, old = asOf(d);
        if (fam === 'small') {
          top(w, 'blog', 'Блог, доход', 15, c.gray, 0.7); say(w, mln(f.plus) + ' млн', 30, 'bold', c.ink, 0.7); say(w, 'Снято ' + mln(f.minus) + ' млн', 13, 'semibold', c.down, 0.8);
          w.addSpacer(3); const s = line(w, 6); if (old) say(s, 'Данные ' + old, 13, 'regular', c.gray, 0.8); else { say(s, at(MON, f.now.month), 13, 'regular', c.gray); say(s, signed(f.now.plus, mln), 13, 'semibold', c.up); if (f.now.minus) say(s, mln(-f.now.minus), 13, 'semibold', c.down); }
          w.addSpacer(); chart(w, f.months.slice(-6), f.now.month, 22, room(fam)[0]);
          return;
        }
        if (fam === 'medium') {
          const s = w.addStack(); s.topAlignContent(); const a = column(s); say(a, 'Доход блога', 15, 'regular', c.gray); say(a, mln(f.plus) + ' млн', 20, 'bold', c.ink); a.addSpacer(); say(a, 'Снято', 15, 'regular', c.gray); say(a, mln(f.minus) + ' млн', 20, 'bold', c.down);
          s.addSpacer(16); const b = column(s); top(b, 'blog', old ? 'По месяцам ' + old : 'По месяцам, млн', 15, c.gray, 0.7); b.addSpacer(); chart(b, f.months.slice(-5), f.now.month, 92, room(fam)[0] - 118, true);
          return;
        }
        const on = f.months.find(x => x.month === of('blog').month) || f.now, m = on.month;
        top(w, 'blog', 'Заработано с блога' + (old ? ' · ' + old : ''), 15, c.gray, 0.7); say(w, money(f.plus) + ' сум', 34, 'bold', c.ink, 0.6); say(w, 'Снято ' + money(f.minus) + ' сум', 17, 'semibold', c.down);
        w.addSpacer(); chart(w, f.months.slice(-7), m, 136, room(fam)[0], true); w.addSpacer();
        const fact = (name, value, color) => { const s = line(w); say(s, name, 15, 'regular', c.gray, 0.8); s.addSpacer(); say(s, value, 15, 'semibold', color, 0.8); };
        fact('Поступило в ' + at(IN, m), signed(on.plus), on.plus ? c.up : c.ink); w.addSpacer(5); fact('Снято в ' + at(IN, m), money(-on.minus), on.minus ? c.down : c.ink); w.addSpacer(5); fact('Накоплено к концу ' + at(OF, m), money(on.sum), c.ink);
      },
      lock: f => ({ round: [mln(f.plus), 'блог'], lines: ['Блог: ' + mln(f.plus) + ' млн', 'Снято ' + mln(f.minus) + ' млн', at(MON, f.now.month) + ' ' + signed(f.now.plus, mln) + '  ' + mln(-f.now.minus) + ' млн'], one: 'Блог ' + signed(f.now.plus, mln) + ' ' + mln(-f.now.minus) + ' млн' }),
    },
    entry: {
      param: 'расход', look: WHITE, link: () => run({ do: 'add' }), read: base, title: 'Запись расхода', facts: (d, day) => ({ ...budget(d, day), often: habits(d, day) }),
      draw(w, fam, f, d) {
        const c = WHITE, s = of('entry'), sum = s.sum || 0, last = s.last && Date.now() - s.last.at < UNDO ? s.last : null, old = asOf(d), left = (f.over ? 'Перерасход ' : 'Осталось ') + short(Math.abs(f.left)), [W, H] = room(fam); void W;
        if (fam === 'small') {
          top(w, 'entry', 'Сегодня', 15, c.gray, 0.7); say(w, short(f.today), 28, 'bold', c.ink, 0.7); say(w, old ? 'Данные ' + old : left, 13, 'regular', f.over ? c.down : c.gray, 0.8); w.addSpacer();
          tile(w, 38, '#2563EB', 'Записать', 15, '#FFFFFF', { r: 19 });
          return;
        }
        const tiles = (lines, h) => {
          const n = lines * 3 - 1, count = Math.max(1, Math.ceil(f.often.length / n)), from = ((s.page || 0) % count) * n, list = f.often.slice(from, from + n);
          for (let y = 0; y < lines; y++) { w.addSpacer(); const r = line(w, 8); for (let x = 0; x < 3; x++) { const i = y * 3 + x, t = list[i];
            if (i === n) { const b = tile(r, h, c.key, canPress ? 'Ещё' : 'Другое', 13, c.gray); if (canPress) press(b, 'Ещё категории', 'entry', 'more'); else b.url = run({ do: 'add' }); }
            else if (!t) tile(r, h, c.ground, ' ', 13, c.gray);
            else { const b = tile(r, h, c.tile, t.name, 13, c.blue, { two: true }); if (canPress) press(b, t.name, 'entry', 'save', t.cat + '|' + t.sub); else b.url = run({ do: 'add', cat: t.cat, sub: t.sub, person: t.person }); } } }
        };
        if (!canPress) { const h = line(w); say(h, 'Сегодня ' + short(f.today), 15, 'semibold', c.ink); h.addSpacer(); say(h, old ? 'данные ' + old : left, 13, 'regular', f.over ? c.down : c.gray); tiles(fam === 'medium' ? 2 : 6, Math.floor((H - 18 - 8 * (fam === 'medium' ? 2 : 6)) / (fam === 'medium' ? 2 : 6))); return; }
        const who = to => press(pill(to, s.who || 'Для кого', s.who ? c.tile : c.key, s.who ? c.blue : c.gray), 'Для кого', 'entry', 'who'), undo = to => press(pill(to, 'Отменить', c.key, c.blue), 'Отменить запись', 'entry', 'undo');
        const keys = (cols, h) => { const list = KEYS[fam]; for (let y = 0; y * cols < list.length; y++) { w.addSpacer(); const r = line(w, cols > 4 ? 6 : 8); for (const k of list.slice(y * cols, y * cols + cols)) press(tile(r, h, c.key, k === 'del' ? q => icon(q, 'delete.left', 19, c.ink) : k, 17, c.ink), k === 'del' ? 'Стереть цифру' : k, 'entry', 'key', k); } };
        const refresh = to => { const b = cell(to, 28, 32, q => icon(q, 'arrow.clockwise', 15, c.gray)); press(b, 'Обновить', 'entry', 'refresh'); };
        const said = s.note || (last ? 'Записано: ' + last.name + ', ' + money(last.sum) : ''), tint = s.note ? c.down : last ? c.up : f.over ? c.down : c.gray;
        if (fam === 'medium') {
          if (s.step && sum) {
            const h = line(w, 8), b = cell(h, 32, 32, q => icon(q, 'chevron.left', 14, c.ink)); Object.assign(b, { cornerRadius: 10, backgroundColor: tone(c.key) }); press(b, 'Назад к сумме', 'entry', 'back');
            say(h, s.note || money(sum), s.note ? 13 : 26, 'bold', s.note ? c.down : c.ink, 0.6); h.addSpacer(); who(h); tiles(2, Math.floor((H - 32 - 16) / 2));
            return;
          }
          const h = line(w, 8); h.size = new Size(0, 38);
          if (sum) { say(h, money(sum), 28, 'bold', c.ink, 0.6); h.addSpacer(); press(pill(h, 'Далее', c.blue, ['#FFFFFF', '#14294D'], 34), 'Далее', 'entry', 'next'); }
          else { const q = column(h, 1); say(q, said || 'Сегодня ' + short(f.today), 15, 'semibold', said ? tint : c.ink, 0.7); say(q, old ? left + ' · ' + old : left, 13, 'regular', f.over ? c.down : c.gray); h.addSpacer(); if (last) undo(h); else refresh(h); }
          keys(6, Math.floor((H - 38 - 16) / 2));
          return;
        }
        const h = line(w, 6), k = Math.floor((H - 34 - 18 - 7 * 8) / 6); say(h, money(sum), 30, 'bold', sum ? c.ink : c.gray, 0.6); h.addSpacer(); if (last && !sum) undo(h); else who(h); refresh(h);
        say(w, said || (sum ? 'Теперь выберите категорию' : 'Сегодня ' + short(f.today) + ' · ' + left.toLowerCase() + (old ? ' · ' + old : '')), 14, said || sum ? 'semibold' : 'regular', said ? tint : sum ? c.blue : f.over ? c.down : c.gray, 0.7);
        keys(4, k); tiles(3, k);
      },
      lock: f => ({ round: ['+', 'расход'], lines: ['Записать расход', 'Сегодня ' + money(f.today), 'Осталось ' + short(f.left)], one: 'Сегодня ' + short(f.today) }),
    },
  };
  /** Месяцы блога: вверх заработано, вниз снято. Выбранный подсвечен; на большом виджете месяц можно нажать. */
  function chart(to, months, on, height, space, words = false) {
    const c = WHITE, text = words ? 15 : 0, head = words ? 18 : 0, best = Math.max(1, ...months.map(x => x.plus)), low = Math.max(0, ...months.map(x => x.minus)), k = (height - head - text * 2 - 1) / (best + low), up = Math.round(best * k), down = height - head - text * 2 - 1 - up, W = columnWidth(space, months.length), thick = words ? Math.min(26, W - 8) : W, g = line(to);
    months.forEach((x, i) => {
      if (i) g.addSpacer();
      const v = column(g), now = words && x.month === on;
      if (now) { v.backgroundColor = tone(c.now); v.cornerRadius = 9; }
      if (words) press(v, at(NAME, x.month), 'blog', 'month', x.month);
      const word = (s, color, h, weight = 'semibold') => cell(v, W, h, q => say(q, s, 12, weight, color, 0.7)), stick = (n, color) => cell(v, W, n, q => block(q, thick, n, color));
      const a = x.plus ? Math.max(3, Math.round(x.plus * k)) : 0, b = x.minus ? Math.max(3, Math.min(down, Math.round(x.minus * k))) : 0;
      if (up > a) blank(v, W, up - a);
      if (words) word(x.plus ? signed(x.plus, mln) : ' ', c.up, text);
      if (a) stick(Math.min(a, up), c.up);
      block(v, W, 1, c.line, 0);
      if (b) stick(b, c.down);
      if (words) word(x.minus ? mln(-x.minus) : ' ', c.down, text);
      if (down > b) blank(v, W, down - b);
      if (words) word(at(MON, x.month), now ? c.ink : c.gray, head, now ? 'semibold' : 'regular');
    });
  }

  /* ---------- Действия: одни и те же для кнопок виджета и окон в приложении ---------- */
  /** Расход сначала ложится в память телефона, потом уходит в базу: без связи запись не пропадёт. */
  async function record(t, sum) {
    const o = { id: UUID.string().toLowerCase(), date: today(), type: 'expense', account: 'daily', amount: sum, cat: t.cat, sub: t.sub, note: '', person: t.person };
    keep('queue', [...(load('queue') || []), o]);
    return o;
  }
  async function cancel(id) {
    keep('queue', (load('queue') || []).filter(x => x.id !== id));
    const where = 'inbox/' + id, r = await ask('api', [{ op: 'get', path: where }, { op: 'delete', path: where }]), d = load('data'), mine = d && d.inbox.some(x => x.id === id);
    if (!r.out[0] && mine) return false; // сайт уже разложил запись по месяцам
    if (d) keep('data', { ...d, inbox: d.inbox.filter(x => x.id !== id) });
    return true;
  }
  const put = (p, line_, col, value) => ({ updateCells: { start: { sheetId: p.tab, rowIndex: line_ - 1, columnIndex: col }, rows: [{ values: [value] }], fields: 'userEnteredValue' } });
  const text_ = s => ({ userEnteredValue: { stringValue: s } }), number_ = n => ({ userEnteredValue: { numberValue: n } });
  /** Отметка шага. Лист каждый раз перечитываем: после оплаты строки сдвигаются. */
  async function mark(id, i) {
    const p = await projects(0), x = find(p, id);
    if (p.error) throw new Error('Нет связи, отметка не записана');
    if (!x) throw new Error('Проект уже убран с листа');
    const on = !x.done[i];
    await sheet('update_spreadsheet', { requests: [put(p, x.row, p.steps[i], text_(on ? 'Да' : 'Нет'))] }, UUID.string()); // дату оплаты и публикации лист ставит сам
    x.done[i] = on; keep('projects', p);
    return x;
  }
  const DO = {
    entry: {
      key(s, k) { const n = s.sum || 0, next = k === 'del' ? Math.floor(n / 10) : k === '000' ? n * 1000 : n * 10 + Number(k); if (next <= 999999999) s.sum = next; if (next) s.last = null; },
      who(s) { s.who = ['', ...PEOPLE][(['', ...PEOPLE].indexOf(s.who || '') + 1) % 5]; },
      next(s) { s.step = 1; s.page = 0; }, back(s) { s.step = 0; }, more(s) { s.page = (s.page || 0) + 1; },
      async save(s, what, done) {
        if (!s.sum) { s.note = 'Сначала наберите сумму'; return; }
        const [cat, sub = ''] = what.split('|'), d = await base(Infinity), usual = habits(d, today()).find(x => x.cat === cat && x.sub === sub) || { name: sub || cat, person: 'Муж' }, o = await record({ cat, sub, person: s.who || usual.person }, s.sum);
        Object.assign(s, { sum: 0, step: 0, page: 0, who: '', last: { id: o.id, name: usual.name, sum: o.amount, at: Date.now() } });
        done(); // второе касание той же плитки уже ничего не запишет
        if ((await base(0)).error) s.note = 'Записано на телефоне: нет связи';
      },
      async undo(s) { const l = s.last; if (!l) return; if (await cancel(l.id)) Object.assign(s, { last: null, note: 'Запись отменена' }); else Object.assign(s, { last: null, note: 'Уже на сайте, удалите там' }); },
    },
    board: { open(s, id) { s.open = id; }, close(s) { s.open = ''; }, async step(s, what) { const [row, who, sum, i] = what.split('|'), id = [row, who, sum].join('|'), x = find(await projects(Infinity), id); if (x && !x.done[+i]) await mark(id, +i); }, async mark(s, i) { const x = await mark(s.open, +i); s.open = +i === 5 && x.done[5] ? '' : idOf(x); if (!s.open) s.note = 'Оплачено: доход добавит сайт'; } },
    blog: { month(s, m) { s.month = m; } },
  };
  /** Касание кнопки в виджете. Ошибку показывает сам виджет. */
  async function act(id) {
    const [, kind, name, ...more] = id.split(':').map(decodeURIComponent), s = of(kind), save = () => { state.at = Date.now(); keep('state', state); };
    let early = false; const done = () => { save(); early = true; };
    s.note = '';
    try { await (name === 'refresh' ? KINDS[kind].read(0) : name === 'page' ? (s.page = (s.page || 0) + 1) : DO[kind][name](s, more.join(':'), done)); }
    catch (e) { logError(e); s.note = e.message; }
    if (early) { Object.assign(state, load('state')); of(kind).note = s.note; } // пока шла отправка, человек мог набрать следующую сумму
    save();
  }

  /* ---------- Сборка ---------- */
  const kindOf = s => { const x = same(s); return Object.keys(KINDS).find(k => x && KINDS[k].param.startsWith(x.slice(0, 3))) || (/^(зап|тра)/.test(x) ? 'entry' : 'budget'); };
  async function build(name, fam, max = 60000) {
    const kind = KINDS[name], w = new ListWidget(), lock = /^accessory/.test(fam);
    let d, f;
    try { d = await kind.read(max); f = kind.facts(d, today()); }
    catch (e) {
      logError(e);
      const c = lock ? plain : kind.look; if (!lock) w.backgroundColor = tone(kind.look.ground);
      say(w, kind.title, 13, 'regular', c.gray, 0.7); const t = say(w, e.message, lock ? 12 : 15, 'semibold', c.ink, 0.7); t.lineLimit = 4;
      w.refreshAfterDate = new Date(Date.now() + 5 * 6e4);
      return w;
    }
    if (lock) {
      const x = kind.lock(f);
      if (fam === 'accessoryInline') w.addText(x.one);
      else if (fam === 'accessoryCircular') { w.addAccessoryWidgetBackground = true; middle(w, s => say(s, x.round[0], 17, 'semibold', plain.ink, 0.5)); middle(w, s => say(s, x.round[1], 10, 'regular', plain.gray, 0.6)); }
      else x.lines.forEach((s, i) => say(w, s, i === 1 ? 16 : 13, i === 2 ? 'regular' : 'semibold', i === 2 ? plain.gray : plain.ink, 0.6));
    } else {
      w.backgroundColor = tone(kind.look.ground); w.setPadding(16, 16, 16, 16); shape = /^extra/.test(fam) ? 'large' : fam; kind.draw(w, shape, f, d);
    }
    w.url = kind.link();
    // Чаще 15 минут iPhone всё равно не обновляет; в полночь меняется «в день».
    const night = (serial(today()) + 1) * DAY - ZONE + 6e4, next = Date.now() + (d.error ? 5 : 15) * 6e4;
    w.refreshAfterDate = new Date(Math.min(next, night));
    return w;
  }

  /* ---------- Окна в приложении ---------- */
  const tell = async (head, text, ...actions) => { const a = new Alert(); a.title = head; if (text) a.message = text; for (const x of actions.length ? actions : ['Готово']) a.addAction(x); return a.presentAlert(); };
  const pick = async (head, text, list) => { const a = new Alert(); a.title = head; if (text) a.message = text; list.forEach(x => a.addAction(x)); a.addCancelAction('Отмена'); return a.presentSheet(); };
  async function add(q) {
    const d = await base(6e4), day = today(), often = habits(d, day), name = t => (t.sub ? t.cat + ' · ' + t.sub : t.cat);
    let t = q.cat ? often.find(x => x.cat === q.cat && x.sub === (q.sub || '')) || { cat: q.cat, sub: q.sub || '', name: q.sub || q.cat, person: q.person || 'Муж' } : null;
    while (!t) {
      const near = often.slice(0, 12), i = await pick('На что потратили?', '', [...near.map(name), 'Все категории…']);
      if (i < 0) return;
      if (i < near.length) t = near[i];
      else { const j = await pick('Все категории', '', often.map(name)); if (j >= 0) t = often[j]; }
    }
    for (let problem = ''; ;) {
      const a = new Alert(); a.title = t.name; a.message = problem || (t.sub ? t.cat + ' · ' : '') + t.person + '\nОсталось на месяц ' + money(budget(d, day).left) + ' сум';
      a.addTextField('Сумма, сум').setNumberPadKeyboard(); a.addAction('Записать'); a.addAction('Для кого: ' + t.person); a.addCancelAction('Отмена');
      const i = await a.presentAlert(), sum = Number(String(a.textFieldValue(0)).replace(/\D/g, ''));
      if (i < 0) return;
      if (i === 1) { t = { ...t, person: PEOPLE[(PEOPLE.indexOf(t.person) + 1) % PEOPLE.length] }; continue; }
      if (!sum || sum > 999999999) { problem = 'Введите сумму цифрами'; continue; }
      const o = await record(t, sum), now = await base(0), sent = !now.error;
      const k = await tell(sent ? 'Записано ✓' : 'Записано на телефоне', money(sum) + ' сум · ' + t.name + '\nОсталось на месяц ' + money(budget(now, day).left) + ' сум' + (sent ? '' : '\n\nНет связи. Отправится само.'), 'Готово', 'Ещё расход', 'Отменить запись');
      if (k === 1) return add({});
      if (k === 2) { const ok = await cancel(o.id).catch(() => null); await tell(ok ? 'Запись отменена' : 'Не отменено', ok ? '' : ok === null ? 'Нет связи. Удалите запись на сайте.' : 'Запись уже на сайте, её можно удалить в истории.'); }
      return;
    }
  }
  async function project(id) {
    let p = await projects(0), x = find(p, id);
    if (p.error) return tell('Нет связи', 'Отметки можно менять, когда есть интернет.');
    while (x) {
      const i = await pick(nameOf(x) + ' · ' + usd(x.sum), x.due ? 'Срок ' + shortDay(x.due) : '', STEPS.map((s, n) => (x.done[n] ? '✓  ' : '○  ') + s));
      if (i < 0) return;
      try { x = await mark(idOf(x), i); } catch (e) { return tell('Не записано', e.message); }
      if (i === 5 && x.done[5]) return tell('Оплачено ✓', 'Доход добавится в накопления, когда откроете сайт.');
    }
  }
  /** Новый проект: в первую свободную строку, только значения. Отметки «Нет», даты и сумму в сумах считают формулы листа. */
  async function create() {
    const p = await projects(0);
    if (p.error) return tell('Нет связи', 'Проект можно добавить, когда есть интернет.');
    for (let problem = '', was = ['', '', '', '']; ;) {
      const a = new Alert(); a.title = 'Новый проект'; a.message = problem;
      a.addTextField('Рекламодатель', was[0]); a.addTextField('Стоимость, $', was[1]).setNumberPadKeyboard(); a.addTextField('Источник (можно пусто)', was[2]); a.addTextField('Подписчики (можно пусто)', was[3]).setNumberPadKeyboard();
      a.addAction('Добавить рилс'); a.addAction('Добавить историю'); a.addCancelAction('Отмена');
      const i = await a.presentAlert(); if (i < 0) return;
      was = [0, 1, 2, 3].map(n => String(a.textFieldValue(n) || '').trim());
      const who = title(was[0]), sum = Number(was[1].replace(/\D/g, '')), subs = Number(was[3].replace(/\D/g, ''));
      if (!who || !sum) { problem = who ? 'Укажите стоимость цифрами' : 'Укажите рекламодателя'; continue; }
      let due = '';
      if (await tell('Есть срок публикации?', '', 'Выбрать дату', 'Без срока') === 0) { const c = new DatePicker(); c.minimumDate = new Date(); const on = await c.pickDate().catch(() => null); if (on) due = new Date(on.getTime() + ZONE).toISOString().slice(0, 10); }
      const now = await projects(0), { cols, free } = now;
      if (now.error) return tell('Нет связи', 'Проект не добавлен.');
      const cells = [[cols.who, text_(who)], [cols.kind, text_(i ? 'История' : 'Рилс')], [cols.sum, number_(sum)], ...(was[2] ? [[cols.from, text_(was[2])]] : []), ...(subs ? [[cols.subs, number_(subs)]] : []), ...(due ? [[cols.due, number_(serial(due) + 25569)]] : [])];
      await sheet('update_spreadsheet', { requests: cells.map(([c, v]) => put(now, free, c, v)) }, UUID.string());
      await projects(0);
      return tell('Проект добавлен ✓', who + ' · ' + usd(sum) + (due ? ' · до ' + shortDay(due) : ''));
    }
  }
  async function list() {
    const p = await projects(0), f = board(p, today()), i = await pick('Проекты · ' + usd(f.sum), '', [...f.items.map(x => nameOf(x) + ' · ' + usd(x.sum)), '+ Новый проект']);
    if (i >= 0) return i < f.items.length ? project(idOf(f.items[i])) : create();
  }
  async function menu() {
    const d = await base(0), f = budget(d, today()), names = Object.keys(KINDS);
    const i = await pick('Life OS', (d.error ? 'Нет связи, цифры ' + (asOf(d) || 'недавние') + '.\n' : '') + 'Осталось на месяц ' + money(f.left) + ' сум', ['Записать расход', 'Проекты рекламы', 'Посмотреть виджеты', 'Как поставить на экран']);
    if (i === 0) return add({});
    if (i === 1) return list();
    if (i === 2) { const n = await pick('Какой виджет?', '', names.map(x => KINDS[x].title)); if (n >= 0) await (await build(names[n], 'medium')).presentMedium(); return; }
    if (i === 3) return tell('Как поставить', 'Подержите палец на пустом месте экрана → «Изменить» → «Добавить виджет» → Scriptable → выберите размер.\n\nПодержите палец на новом виджете → «Изменить виджет». Script: ' + Script.name() + '. Parameter — одно слово:\n' + names.map(x => KINDS[x].param).join('\n'));
  }

  if (!server) throw new Error('Нет личной ссылки. Скопируйте код на сайте: «Настройки» → «Виджеты».');
  const tap = args.widgetAction && args.widgetAction.id, [fam, kind] = String(tap || '').split(':');
  if (config.runsInWidget || tap) {
    if (tap) await act(tap);
    // Сразу после касания показываем то, что уже есть на телефоне: сеть ответила бы только через пару секунд.
    return Script.setWidget(await build(kind || kindOf(args.widgetParameter), config.widgetFamily || fam || 'medium', Date.now() - (state.at || 0) < 9e4 ? Infinity : 60000));
  }
  const q = args.queryParameters || {};
  try { await (q.do === 'add' ? add(q) : q.do === 'project' ? project(q.id) : q.do === 'projects' ? list() : q.do === 'new' ? create() : menu()); }
  catch (e) { await tell('Не получилось', e.message); }
};
// конец
