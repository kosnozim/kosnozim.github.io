/* Life OS: виджеты iPhone для приложения Scriptable. Работают без подписки Claude, цифры берут прямо из базы сайта.
   На телефон вставлен короткий загрузчик (его копируют на сайте: «Настройки» → «Виджеты»). Он скачивает этот файл, хранит
   копию и сам берёт новую. Здесь только код: личную ссылку и номера таблиц загрузчик передаёт в LIFE.
   Вид задаёт имя скрипта («Проекты», «Накопления»…, их создаёт scripts) или слово в Parameter: бюджет, накопления, реклама, проекты, блог, расход. Проверка: node tools/widgettest.mjs */
module.exports = async LIFE => {
  const born = LIFE.began || Date.now(); // начало запуска: по нему отметки стоят в порядке касаний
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
  /** Все запросы можно повторять: запись с тем же номером второй раз ничего не меняет. still — нужна ли отправка до сих пор:
      iPhone может усыпить приложение посреди запроса и разбудить через минуты. */
  async function ask(name, body, { tries = 2, wait = 9, still = () => true } = {}) {
    for (let i = 1; ; i++) {
      if (!still()) throw Object.assign(new Error('Отправляет уже другой запуск'), { code: 'busy' });
      try {
        const r = new Request('https://script.google.com/macros/s/' + server + '/exec');
        r.method = 'POST'; r.headers = { 'Content-Type': 'text/plain;charset=utf-8' }; r.timeoutInterval = wait + (i - 1) * 4;
        r.body = JSON.stringify({ key, name, body });
        const answer = JSON.parse(await r.loadString());
        if (answer.error) throw Object.assign(new Error(answer.code === 'key' ? 'Ссылка устарела. Скопируйте код на сайте заново.' : answer.error), { code: answer.code || 'server' });
        return answer.value;
      } catch (e) { if (e.code || i >= tries) throw e.code ? e : new Error('Нет связи'); }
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
  const sheet = (tool, input, id, how) => ask('sheets', { tool, id, input: { spreadsheetId: LIFE.books[1], ...input } }, how);
  /** Прочитать лист проектов. Колонки ищем по заголовкам: их могли переставить. */
  async function pull(p, how) {
    const at = Date.now(), { values } = await sheet('get_values', { range: `'${TAB}'!A3:Z250` }, undefined, how), head = (values && values[0]) || [];
    const col = name => { const i = head.findIndex(h => same(h).startsWith(same(name))); if (i < 0) throw new Error('В таблице нет колонки «' + name + '»'); return i; };
    const who = col('Рекламодатель'), from = col('Источник'), subs = col('Подписчики'), kind = col('Тип'), sum = col('Сумма ($)'), due = col('Дедлайн'), steps = STEPS.map(col);
    const number = v => Number(String(v ?? '').replace(/[^\d,.-]/g, '').replace(',', '.')) || 0;
    const date = v => { const m = String(v ?? '').match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/); return m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : ''; };
    const label = values.find(r => r.some(c => String(c).startsWith('Курс'))), course = label ? number(label[label.findIndex(c => String(c).startsWith('Курс')) + 1]) : 0;
    const last = values.reduce((n, r, i) => (i && String(r[who] ?? '').trim() ? i : n), 0), tab = (p && p.tab) ?? (await sheet('get_spreadsheet', {})).sheets.map(s => s.properties).find(s => s.title === TAB).sheetId;
    return { at, course, steps, tab, free: 4 + last, cols: { who, from, subs, kind, sum, due }, items: values.map((r, i) => (i && String(r[who] ?? '').trim() ? { row: 3 + i, who: title(r[who]), kind: String(r[kind] ?? '').trim(), sum: number(r[sum]), due: date(r[due]), done: steps.map(c => same(r[c]) === 'да') } : null)).filter(Boolean) };
  }
  /** Отметки, которые уже видны в виджете, но до таблицы ещё не дошли: [{ id, step, on }], по порядку касаний. Каждая — отдельный файл:
      два запуска, которые дописывают один общий список, стёрли бы отметку друг друга. */
  const MARK = 'life-os-mark-', shelf = files.libraryDirectory();
  const waiting = () => [...(load('marks') || []), ...files.listContents(shelf).filter(n => n.startsWith(MARK)).sort().flatMap(file => { try { return [{ ...JSON.parse(files.readString(files.joinPath(shelf, file))), file }]; } catch (e) { return []; } })]; // marks — общий список до 25.12.2026
  const forget = list => { for (const { file } of list) try { if (file) files.remove(files.joinPath(shelf, file)); else keep('marks', []); } catch (e) { /* уже убрана */ } };
  const marked = p => { for (const m of waiting()) { const x = find(p, m.id); if (x) x.done[m.step] = m.on; } return p; };
  async function projects(max) {
    let p = load('projects');
    if (!p || Date.now() - p.at >= max) {
      try {
        const sent = await flush('обновления');
        if (sent) p = sent; else { p = await pull(p); const now = load('projects'); if (now && now.at > p.at) p = now; else keep('projects', p); } // пока читали, отметка могла уйти: старый снимок её бы спрятал
      }
      catch (e) { if (!p || e.code === 'key') throw e; p.error = e.message; }
    }
    return marked(p);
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
      share: left < 0 ? 1 : have > 0 ? Math.min(1, left / have) : 0, week: Array.from({ length: 7 }, (_, i) => dayAt(serial(day) - 6 + i)).map(date => ({ date, sum: days.get(date) || 0 })), cats: [...cats].filter(c => c[1] > 0).sort((a, b) => b[1] - a[1]) };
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
    for (let m = from, all = d.data.initialSavings; m <= month; m = shift(m, 1)) months.push({ month: m, sum: by.get(m) || 0, total: (all += by.get(m) || 0) });
    return { month, sum, change: by.get(month) || 0, usd: d.rate ? sum / d.rate : 0, rate: d.rate, interest: Math.max(0, sum) * RATE / 12, next: shift(day.slice(0, 7), 1), months, ops: ops.reverse().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)) };
  }
  /** Доходы и траты блога по месяцам: как строки листов «Реклама», «Мобилограф» и «Расходы блога» (blog-sheet.js). */
  function blog(d, day) {
    const by = new Map(), ads = [], now = period(day);
    for (const t of all(d)) {
      if (t.type === 'income' && same(t.cat) === 'блог') ads.push({ date: t.date, sum: t.amount, name: title(t.advertiser || 'Без названия') + (t.sub ? ', ' + ({ reels: 'рилс', stories: 'история' }[same(t.sub)] || t.sub.toLowerCase()) : '') });
      if (t.activity !== 'blog' && !(t.account === 'savings' && ['блог', 'расходы с блога', 'мобилограф'].includes(same(t.cat)))) continue;
      const i = t.type === 'income' && t.cat !== 'Проценты с банка' ? 0 : t.type === 'expense' ? 1 : -1;
      if (i < 0) continue;
      const m = period(t.date), x = by.get(m) || [0, 0];
      x[i] += t.amount; by.set(m, x);
    }
    const months = [];
    let sum = 0;
    if (by.size) for (let m = [...by.keys()].sort()[0]; m <= [now, ...by.keys()].sort().at(-1); m = shift(m, 1)) { const [plus, minus] = by.get(m) || [0, 0]; months.push({ month: m, plus, minus, sum: (sum += plus - minus) }); }
    ads.reverse().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    return { months, ads, now: months.find(x => x.month === now) || { month: now, plus: 0, minus: 0, sum }, plus: total(months, x => x.plus), minus: total(months, x => x.minus) };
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

  /* ---------- Рисование: вид прежних виджетов Claude, владелец просил его сохранить (25.12.2026) ---------- */
  /** Все размеры — точки прежнего рисунка, где малый виджет 162×162: k растягивает рисунок под экран. Шрифты и места сняты со скриншотов владельца.
      Размер виджета Scriptable не сообщает, поэтому таблица по ширине экрана: малый, ширина среднего, высота большого. Самый высокий = два больших минус малый. Для незнакомого экрана — доли с запасом. */
  const screen = Device.screenSize(), [side, long] = [screen.width || 420, screen.height || 912].sort((a, b) => a - b);
  const SIZE = { 375: [155, 329, 345], 390: [158, 338, 354], 393: [158, 338, 354], 402: [162, 342, 358], 414: [169, 360, 379], 420: [172, 366, 381.6], 428: [170, 364, 382], 430: [170, 364, 382], 440: [170, 364, 382] };
  const known = long > side * 2 && SIZE[side], [tiny, wide, big, high] = known ? [...known, 2 * known[2] - known[0]] : [0.386, 0.827, 0.864, 1.33].map(n => side * n), k = tiny / 162, Z = n => n * k;
  /** Что рисуем сейчас: размер, сам виджет, цвет фона, ширина между полями, низ содержимого и сколько высоты уже занято. */
  let shape = 'medium', page, soil, W = 0, end = 0, y = 0;
  const begin = (w, fam, look) => { shape = fam; page = w; soil = look.ground; y = 0; W = (fam === 'small' ? tiny : wide) / k - 40; end = { small: tiny, medium: tiny, large: big, tall: high }[fam] / k - 20; w.setPadding(0, Z(20), Z(20), Z(20)); };
  const took = (to, h) => { if (to === page) y += h; };

  /* Цвет — один или [светлая, тёмная] */
  const alphaOf = s => (s.length > 7 ? parseInt(s.slice(7), 16) / 255 : 1);
  const hex = s => new Color(s.slice(0, 7), alphaOf(s)), tone = c => (Array.isArray(c) ? Color.dynamic(hex(c[0]), hex(c[1])) : hex(c));
  const say = (to, s, size, weight, color, scale) => { const t = to.addText(String(s)); t.font = Font[weight + 'SystemFont'](Z(size)); t.textColor = tone(color); t.lineLimit = 1; if (scale) t.minimumScaleFactor = scale; return t; };
  const line = (to, space = 0) => { const s = to.addStack(); s.centerAlignContent(); s.spacing = Z(space); return s; };
  const column = to => { const s = to.addStack(); s.layoutVertically(); return s; };
  const gap = (to, n) => { if (n > 0.01) { to.addSpacer(Z(n)); took(to, n); } };
  /** Вниз, чтобы до нижнего поля осталось h. */
  const drop = (h = 0) => gap(page, end - y - h);
  /** Строка точной высоты: надпись стоит посередине, место соседей от шрифта не зависит. */
  const band = (to, h, space) => { const s = line(to, space); s.size = new Size(0, Z(h)); took(to, h); return s; };
  const text = (to, h, s, size, weight, color, scale = 0.7) => { const b = band(to, h); say(b, s, size, weight, color, scale); return b; };
  /** Ячейка точного размера, содержимое по центру. Распорка внутри забирает у надписи не меньше 8 точек. */
  const cell = (to, w, h, draw) => { const s = line(to); s.size = new Size(Z(w), Z(h)); if (draw) draw(s); return s; };
  const left = (to, w, h, draw) => cell(to, w, h, s => { draw(s); s.addSpacer(); }), right = (to, w, h, draw) => cell(to, w, h, s => { s.addSpacer(); draw(s); });
  const blank = (to, w, h) => { if (h > 0.01) cell(to, w, h, s => s.addSpacer()); };
  const block = (to, w, h, color, r = 3) => { const s = cell(to, w, h, q => q.addSpacer()); Object.assign(s, { cornerRadius: Z(Math.min(r, h / 2)), backgroundColor: tone(color) }); };
  /** Полоса на всю ширину: доли подряд, [[доля, цвет], …]. */
  function bar(to, h, parts) {
    const s = band(to, h), g = new LinearGradient(), colors = [], places = [];
    let from = 0;
    for (const [share, color] of parts.filter(x => x[0] > 0.0001)) { const till = Math.min(1, from + share); colors.push(tone(color), tone(color)); places.push(from, till); from = till; }
    places[places.length - 1] = 1;
    Object.assign(g, { colors, locations: places, startPoint: new Point(0, 0.5), endPoint: new Point(1, 0.5) });
    Object.assign(s, { cornerRadius: Z(h / 2), backgroundGradient: g });
    s.addSpacer();
  }

  /** Значки прежних виджетов (Phosphor Icons, лицензия MIT): линии с круглыми концами на сетке 256. Остальные — из набора Apple. */
  const ART = { again: [Array.from({ length: 41 }, (_, i) => { const a = (46.5 + i * 6.7125) / 180 * Math.PI; return [128 + 88 * Math.cos(a), 128 + 88 * Math.sin(a)]; }).flat(), [190.2, 65.8, 232, 104], [184, 104, 232, 104, 232, 56]], plus: [[40, 128, 216, 128], [128, 40, 128, 216]], right: [[96, 48, 176, 128, 96, 208]], left: [[160, 48, 80, 128, 160, 208]], check: [[40, 144, 96, 200, 224, 72]], erase: [[216, 48, 68, 48, 20, 128, 68, 208, 216, 208, 224, 200, 224, 56, 216, 48], [112, 104, 160, 152], [160, 104, 112, 152]] };
  function art(name, size, color, thick) {
    const c = new DrawContext(), u = size / 256, d = thick * u;
    Object.assign(c, { size: new Size(size, size), opaque: false, respectScreenScale: true });
    c.setStrokeColor(color); c.setFillColor(color); c.setLineWidth(d);
    for (const list of ART[name]) {
      const p = new Path(), dots = list.flatMap((x, i) => (i % 2 ? [] : [new Point(x * u, list[i + 1] * u)]));
      p.move(dots[0]); dots.slice(1).forEach(x => p.addLine(x)); c.addPath(p); c.strokePath();
      for (const x of dots) c.fillEllipse(new Rect(x.x - d / 2, x.y - d / 2, d, d));
    }
    return c.getImage();
  }
  const symbol = names => { for (const n of names.split(' ')) { const s = SFSymbol.named(n); if (s) return s.image; } };
  const icon = (to, name, size, color, thick = 16, dim = 1) => {
    const [day, night] = [color].flat().map(s => hex(s.slice(0, 7)));
    let image; try { image = ART[name] ? art(name, Z(size), day, thick) : symbol(name); } catch (e) { logError(e); image = symbol({ again: 'arrow.clockwise', right: 'chevron.right', left: 'chevron.left', check: 'checkmark', erase: 'delete.left' }[name] || 'plus'); }
    const i = to.addImage(image); i.imageSize = new Size(Z(size), Z(size)); i.tintColor = night ? Color.dynamic(day, night) : day; i.imageOpacity = alphaOf([color].flat()[0]) * dim;
  };

  /** Кнопка прямо в виджете: Scriptable 1.8, iOS 17. id — «размер:вид:действие:что». */
  const canPress = typeof new ListWidget().addStack().setAction === 'function';
  const press = (to, label, ...id) => {
    if (!canPress) return to;
    if (!to.backgroundColor) to.backgroundColor = tone(soil.map(c => c + '03')); // фон цвета виджета, глазу не виден: без него пустые места внутри кнопки касание пропускают
    to.setAction(label, { id: [shape, ...id].map(encodeURIComponent).join(':') });
    return to;
  };
  /** Кнопка-контур: значок и слово в тонкой рамке. */
  const quiet = (to, name, word, color) => { const b = line(to); Object.assign(b, { size: new Size(0, Z(32)), cornerRadius: Z(16), borderWidth: 1, borderColor: tone('#FFFFFF33') }); b.setPadding(0, Z(12.6), 0, Z(15.7)); icon(b, name, 19, color, 24); gap(b, 6.7); say(b, word, 17, 'semibold', color); return b; };
  /** Плитка точного размера, подпись по центру. */
  const tile = (to, w, h, ground, label, size, color, { r = 10, two = false } = {}) => cell(to, w, h, b => { Object.assign(b, { cornerRadius: Z(r), backgroundColor: tone(ground) }); if (typeof label === 'function') return label(b); const t = say(b, label, size, 'semibold', color, 0.7); if (two) { t.lineLimit = 2; t.centerAlignText(); } });

  const BLUE = { ground: ['#1C3A6E', '#14284F'], ink: '#FFFFFF', gray: '#D2DCEB', fill: '#8FB3F5', well: '#FFFFFF2E', bad: '#FF9A8F', ok: '#7FE3A8', big: '#F0CF7A' };
  /** Фон бюджета как у карточки «Осталось на месяц» на сайте («Ночной стадион», 30.12.2026). */
  const NIGHT = ['#14284F', '#1C3A6E', '#2C2D58'];
  /** Фон целиком: тот же переход цвета и бледная «10» в углу, как водяной знак на карточке сайта. Цифры — линиями: текста в рисунке нет. */
  function night(width, height) {
    const c = new DrawContext(), mix = (a, b, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
    Object.assign(c, { size: new Size(width, height), opaque: true, respectScreenScale: true });
    const n = 60;
    for (let i = 0; i < n; i++) { const t = i / (n - 1), col = t < 0.55 ? mix(NIGHT[0], NIGHT[1], t / 0.55) : mix(NIGHT[1], NIGHT[2], (t - 0.55) / 0.45); c.setFillColor(new Color(col)); c.fillRect(new Rect(width * i / n, 0, width / n + 1, height)); }
    const h = height * 0.95, d = h * 0.15, top = height * 0.3, x0 = width - h * 0.98;
    c.setStrokeColor(new Color('#FFFFFF', 0.06)); c.setFillColor(new Color('#FFFFFF', 0.06)); c.setLineWidth(d);
    const one = new Path(); one.move(new Point(x0, top + h * 0.2)); one.addLine(new Point(x0 + h * 0.2, top)); one.addLine(new Point(x0 + h * 0.2, top + h)); c.addPath(one); c.strokePath();
    const zero = new Path(), cx = x0 + h * 0.62, rx = h * 0.24, ry = h * 0.43;
    for (let i = 0; i <= 48; i++) { const a = i / 48 * 2 * Math.PI, pt = new Point(cx + rx * Math.sin(a), top + h / 2 - ry * Math.cos(a)); i ? zero.addLine(pt) : zero.move(pt); }
    c.addPath(zero); c.strokePath();
    return c.getImage();
  }
  const GREEN = { ground: ['#0F5132', '#0B3A25'], ink: '#FFFFFF', gray: '#FFFFFFC4', up: '#7FE3A8', down: '#FFA69C', well: '#FFFFFF2E', bad: '#FFA69C', ok: '#7FE3A8' };
  const VIOLET = { ground: ['#4A3323', '#3A2719'], ink: '#FFFFFF', gray: '#FFFFFFC9', gold: '#FFD166', lilac: '#E3C9A4', bad: '#FFA69C', well: '#FFFFFF2E', ok: '#7FE3A8' }; // коричневый по просьбе владельца 30.12.2026
  const WHITE = { ground: ['#FFFFFF', '#16202E'], ink: ['#14294D', '#EFEFEF'], gray: ['#5B6B85', '#B4BECC'], up: ['#14804A', '#6FD3A0'], down: ['#C93B45', '#FF9A8F'], now: ['#E3ECFF', '#2A3D66'], line: ['#14294D26', '#EFEFEF33'], blue: ['#2563EB', '#8AB8FF'], tile: ['#E3ECFF', '#26375C'], key: ['#EEF1F6', '#26313F'], bad: ['#C93B45', '#FF9A8F'], ok: ['#14804A', '#6FD3A0'] };
  const plain = { ink: '#FFFFFF', gray: '#FFFFFF99' }; // экран блокировки красит сам

  const site = (part = '') => LIFE.link.replace(/#[^~]*/, '#' + part);
  const run = q => { const u = URLScheme.forRunningScript(); return u + (u.includes('?') ? '&' : '?') + Object.entries(q).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&'); };
  /** Нет связи: показываем, на какое время цифры. */
  const asOf = x => { if (Date.now() - x.at < HOUR) return ''; const t = new Date(x.at + ZONE).toISOString(); return 'на ' + (t.slice(0, 10) === today() ? t.slice(11, 16) : shortDay(t.slice(0, 10))); };

  /* ---------- Что выбрано в виджетах: набранная сумма, открытый проект, месяц. Забывается через 10 минут ---------- */
  const PAUSE = 6e5, UNDO = 9e5, all_ = load('state') || {}, state = Date.now() - (all_.at || 0) < PAUSE ? all_ : { entry: { last: all_.entry && all_.entry.last } };
  const of = kind => (state[kind] ||= {});

  /** Ответ на касание «Обновить» — минуту вместо подписи. Цифры чаще всего прежние, и без ответа кажется, что кнопка не работает (25.12.2026). */
  const MINUTE = 6e4, QUARTER = 15 * MINUTE, clock = at => new Date(at + ZONE).toISOString().slice(11, 16);
  const reply = kind => { const s = state[kind]; return !s || Date.now() - (s.told || 0) >= MINUTE ? null : s.note ? { text: s.note, tint: 'bad' } : s.fresh ? { text: (shape === 'small' ? '✓ ' : 'Обновлено в ') + clock(s.told), tint: 'ok' } : null; };

  /* ---------- Общие части ---------- */
  const TOP = 40.7; // верхнее поле и первая строка
  /** Первая строка: подпись и «Обновить» в углу. Кнопка занимает и верхнее поле: попасть легче. */
  const first = (to, kind, label, color, size = 17, room = 22) => {
    const s = band(to, TOP), r_ = kind && reply(kind); s.bottomAlignContent(); say(s, r_ ? r_.text : label, size, r_ ? 'semibold' : 'regular', r_ ? KINDS[kind].look[r_.tint] : color, 0.7); s.addSpacer();
    if (!kind || !canPress) return blank(s, 1, TOP);
    const b = column(s); b.size = new Size(Z(19 + room), Z(TOP)); b.addSpacer(); const r = line(b); gap(r, room); icon(r, 'again', 19, color); gap(b, 0.9); press(b, 'Обновить', kind, 'refresh');
  };
  /** Две строки: название и что дальше. */
  const names = (to, a, b, color, ink = '#FFFFFF', space = 4.3) => { const v = column(to); text(v, 17.9, a, 15, 'semibold', ink); gap(v, space); text(v, 17.9, b, 15, 'regular', color); };
  const hero = (to, s, color, size = 35.3, before = 2.1) => { gap(to, before); text(to, size * 1.193, s, size, 'bold', color, 0.6); };
  /** Листание длинного списка: стрелки справа в заголовке, как раньше. Возвращает строки страницы. */
  const pages = (s, kind, list, size, color, w = 32) => {
    const n = canPress ? Math.ceil(list.length / size) : 1; if (n < 2) return list.slice(0, size);
    const at = Math.min(of(kind).page || 0, n - 1);
    for (const [name, label, to] of [['left', 'Назад по списку', at - 1], ['right', 'Дальше', at + 1]]) { const can = to >= 0 && to < n, b = cell(s, w, 32, q => icon(q, name, 19, color, 16, can ? 1 : 0.4)); if (can) press(b, label, kind, 'page', to); }
    return list.slice(at * size, at * size + size);
  };
  /** Заголовок высотой 32 со стрелками и n строк до нижнего поля. */
  const table = (kind, n, list, c, head, draw, most = 99) => {
    const h = band(page, 32); head(h); const part = pages(h, kind, list, n, c.gray), rh = Math.min(most, (end - y) / n);
    for (const x of part) draw(band(page, rh), x);
    drop();
  };
  /** Пусто: значок и слово посередине свободного места, ниже можно поставить кнопку. */
  const calm = (name, word, color, more) => {
    const row = (h, draw) => { const b = band(page, h); b.addSpacer(); draw(b); b.addSpacer(); };
    gap(page, (end - y - 56.3 - (more ? 38 : 0)) / 2); row(30, b => icon(b, name, 30, color)); gap(page, 6); row(20.3, b => say(b, word, shape === 'small' ? 14 : 17, 'regular', color, 0.8));
    if (more) { gap(page, 6); row(32, more); }
    drop();
  };
  /** Прирост накоплений по месяцам: вверх прибавилось, вниз убавилось. */
  function steps(to, list, now, h, words) {
    const c = GREEN, most = Math.max(0, ...list.map(x => x.sum)), least = Math.max(0, ...list.map(x => -x.sum)), text = words ? 17 : 0, foot = words ? 24 : 18, z = (h - foot - (most ? text : 0) - (least ? text : 0)) / Math.max(1, most + least);
    const up = most * z + (most ? text : 0), low = h - foot - up, col = W / list.length, g = band(to, h);
    for (const x of list) {
      const v = column(g), n = Math.max(3, Math.abs(x.sum) * z), color = x.sum < 0 ? c.down : c.up, stick = () => cell(v, col, n, q => block(q, Math.min(30, col * 0.72), n, color)), word = () => words && cell(v, col, text, q => say(q, signed(Math.round(x.sum / 1e6), n => (n < 0 ? '−' : '') + Math.abs(n)), 13, 'semibold', color, 0.7));
      if (x.sum < 0) { blank(v, col, up); stick(); word(); blank(v, col, low - n - text); } else { blank(v, col, up - n - text); word(); stick(); blank(v, col, low); }
      blank(v, col, foot - 15.5); cell(v, col, 15.5, q => say(q, at(MON, x.month), 13, x.month === now ? 'semibold' : 'regular', x.month === now ? c.ink : c.gray));
    }
  }
  /** Месяцы блога: вверх заработано, вниз снято. words — суммы и названия, below — названия снизу; месяц можно нажать. */
  function columns(to, list, on, w, h, { words = true, below = false } = {}) {
    const c = WHITE, col = w / list.length, text = words ? 17 : 0, head = words ? (below ? 23 : 20) : 0, best = Math.max(1, ...list.map(x => x.plus)), least = Math.max(0, ...list.map(x => x.minus)), z = (h - head - text * 2 - 5) / (best + least);
    const up = best * z + text, low = Math.max(3, h - head - 1 - up - (words ? text + 2 : 0)), thick = Math.min(26, col * 0.62), g = band(to, h);
    for (const x of list) {
      const v = column(g), now = words && x.month === on, a = x.plus ? Math.max(3, x.plus * z) : 0, b = x.minus ? Math.min(low, Math.max(3, x.minus * z)) : 0;
      v.size = new Size(Z(col), Z(h)); if (now) Object.assign(v, { backgroundColor: tone(c.now), cornerRadius: Z(10) });
      if (words) press(v, at(NAME, x.month), 'blog', 'month', x.month);
      const word = (s, color) => cell(v, col, text, q => say(q, s, 13, 'semibold', color, 0.7)), name = h => cell(v, col, h, q => say(q, at(MON, x.month), 13, now ? 'semibold' : 'regular', now ? c.ink : c.gray));
      if (words && !below) name(head);
      blank(v, col, up - a - (a ? text : 0)); if (words && a) word(signed(x.plus, mln), c.up); if (a) cell(v, col, a, q => block(q, thick, a, c.up));
      block(v, col, 1, c.line, 0);
      if (b) cell(v, col, b, q => block(q, thick, b, c.down)); blank(v, col, low - b);
      if (words) { if (b) word(mln(-x.minus), c.down); else blank(v, col, text); }
      if (below) { blank(v, col, head - 17.5); name(15.5); blank(v, col, 2); }
    }
  }

  /* ---------- Виджеты ---------- */
  const PEOPLE = ['Муж', 'Жена', 'Дочь', 'Общее'], KEYS = { medium: ['1', '2', '3', '4', '5', 'del', '6', '7', '8', '9', '0', '000'], large: ['1', '2', '3', 'del', '4', '5', '6', '000', '7', '8', '9', '0'] };
  const WEEK = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'], STAGES = ['Сценарий', 'Съёмка', 'Согласование', 'Публикация', 'Ждёт оплаты'], MANY = ['проект', 'проекта', 'проектов'];
  const nameOf = x => x.who + (x.kind ? ', ' + x.kind.toLowerCase() : ''), idOf = x => [x.row, x.who, x.sum].join('|');
  const find = (p, id) => { const [row, who, sum] = String(id || '').split('|'), like = p.items.filter(x => x.who === who && x.sum === +sum); return like.find(x => x.row === +row) || (like.length === 1 ? like[0] : null); }; // строку могли сдвинуть
  /** Кто должен оплатить: крупные суммы первыми, что не влезло — «+2». */
  const payers = (f, room, sums) => {
    const by = new Map(), shown = []; for (const x of f.items) if (x.paid) by.set(x.who, (by.get(x.who) || 0) + x.sum);
    const all = [...by].sort((a, b) => b[1] - a[1]).map(([who, sum]) => who + (sums ? ' ' + usd(sum) : ''));
    for (const one of all) { const rest = all.length - shown.length - 1; if (shown.length && [...shown, one].join(', ').length + (rest ? 3 : 0) > room) break; shown.push(one); }
    return shown.join(', ') + (all.length > shown.length ? ' +' + (all.length - shown.length) : '');
  };
  const KINDS = {
    budget: {
      param: 'бюджет', look: BLUE, link: () => site(), read: base, title: 'Остаток бюджета', facts: budget,
      draw(w, fam, f, d) {
        const c = BLUE, old = asOf(d), word = f.over ? 'Перерасход' : 'Осталось', color = f.over ? c.bad : c.ink, pace = f.over ? 'Бюджет закончился' : short(f.perDay) + ' в день';
        const strip = h => bar(w, h, [[f.share, f.over ? c.bad : c.fill], [1 - f.share, c.well]]);
        { const g = new LinearGradient(); Object.assign(g, { colors: NIGHT.map(x => tone(x)), locations: [0, 0.55, 1], startPoint: new Point(0, 0), endPoint: new Point(1, 1) }); w.backgroundGradient = g; }
        if (fam === 'medium') { try { w.backgroundImage = night(wide, tiny); } catch (e) { logError(e); } }
        if (fam === 'medium') {
          // Как карточка «Осталось на месяц» на сайте: золотая сумма, справа «Можно в день», полоса потраченного, внизу «Потрачено X из Y».
          first(w, 'budget', (f.over ? 'Перерасход' : 'Осталось на месяц') + (old ? ' · ' + old : ''), c.gray); gap(w, 2.1);
          const h = band(w, 42.1), a = line(h); a.bottomAlignContent(); say(a, money(f.left), 29, 'bold', f.over ? c.bad : c.big, 0.55); gap(a, 5); say(a, 'сум', 15, 'regular', c.gray); h.addSpacer();
          const r = column(h); right(r, 100, 15.6, q => say(q, 'Можно в день', 13, 'regular', c.gray, 0.8)); gap(r, 2); right(r, 100, 24, q => say(q, f.over ? '0' : f.perDay >= 1e6 ? short(f.perDay) : money(f.perDay), 19, 'bold', c.ink, 0.6));
          gap(w, 9.2); const spent = f.over ? 1 : Math.min(1, Math.max(0, f.all > 0 ? f.spent / f.all : 0)); bar(w, 10, [[spent, f.over ? c.bad : c.fill], [1 - spent, c.well]]); gap(w, 18);
          const b = band(w, 20.3); say(b, 'Потрачено', 15, 'regular', c.gray, 0.7); gap(b, 4); say(b, money(f.spent), 15, 'semibold', c.ink, 0.7); gap(b, 4); say(b, 'из', 15, 'regular', c.gray, 0.7); gap(b, 4); say(b, money(f.all), 15, 'semibold', c.ink, 0.7); b.addSpacer();
          return;
        }
        if (fam === 'small') {
          first(w, '', word, c.gray); hero(w, short(f.left), color, 30); gap(w, 1.5); text(w, 17.9, old ? 'Данные ' + old : 'из ' + short(f.all), 15, 'regular', c.gray);
          drop(37.9); strip(14); gap(w, 6); text(w, 17.9, pace, 15, 'regular', c.gray);
          return;
        }
        first(w, 'budget', word + ' из ' + short(f.all) + (old ? ' · ' + old : ''), c.gray); hero(w, money(f.left) + ' сум', color); gap(w, 7.2); strip(20); gap(w, 10);
        const s = band(w, 20.3); say(s, pace, 17, 'semibold', c.ink, 0.8); s.addSpacer(); say(s, many(f.rest, 'день', 'дня', 'дней') + ' до 5-го', 17, 'regular', c.gray, 0.8);
        if (fam === 'medium') return;
        if (fam === 'tall') {
          const most = Math.max(1, ...f.week.map(x => x.sum)), col = W / 7;
          gap(w, 15.8); const h = band(w, 20.3); say(h, 'Траты за 7 дней', 17, 'semibold', c.ink); h.addSpacer(); say(h, money(total(f.week, x => x.sum)), 17, 'semibold', c.ink);
          gap(w, 8); const g = band(w, 71.9);
          f.week.forEach((x, i) => { const v = column(g), n = Math.max(20, x.sum / most * 50); blank(v, col, 50 - n); cell(v, col, n, q => block(q, 20, n, x.sum > 0 ? c.fill : c.well, 10)); gap(v, 4); cell(v, col, 17.9, q => say(q, WEEK[new Date(x.date + 'T00:00:00Z').getUTCDay()], 15, i === 6 ? 'semibold' : 'regular', i === 6 ? c.ink : c.gray)); });
        }
        gap(w, fam === 'tall' ? 8 : 4);
        const head = h => { say(h, 'Потрачено ' + money(f.spent), 17, 'semibold', c.ink); h.addSpacer(); };
        if (!f.cats.length) { head(band(w, 32)); return calm('wallet.bifold creditcard', 'Трат ещё нет', c.gray); }
        table('budget', fam === 'tall' ? 8 : 5, f.cats, c, head, (r, [name, sum]) => { say(r, name, 17, 'regular', c.ink, 0.7); r.addSpacer(); say(r, money(sum), 17, 'semibold', c.ink); });
      },
      lock: f => ({ round: [Math.round(f.share * (f.over ? 0 : 100)) + '%', 'бюджет'], lines: ['Остаток бюджета', money(f.left) + ' сум', f.over ? 'Бюджет закончился' : short(f.perDay) + ' в день'], one: 'Бюджет: ' + short(f.left) }),
    },
    savings: {
      param: 'накопления', look: GREEN, link: () => site('savings'), read: base, title: 'Накопления', facts: savings,
      draw(w, fam, f, d) {
        const c = GREEN, tall = fam === 'tall', old = asOf(d), dollars = f.usd ? '≈ ' + usd(f.usd) : '', mark = n => (n < 0 ? c.down : c.up), change = signed(f.change, short) + ' за ' + at(MON, f.month);
        if (fam === 'small') {
          first(w, 'savings', 'Накопления', c.gray, 17, 4); hero(w, short(f.sum), c.ink, 29, 1.5); gap(w, 1); text(w, 17.9, old ? 'Данные ' + old : dollars || 'всего', 15, old ? 'regular' : 'semibold', old ? c.gray : c.ink);
          drop(40.5); text(w, 15.5, 'Проценты за ' + at(MON, f.next), 13, 'regular', c.gray); text(w, 25, '+' + short(f.interest), 21, 'bold', c.up);
          return;
        }
        first(w, 'savings', 'Накопления' + (old ? ' · ' + old : f.rate ? ' · $1 = ' + group(f.rate) : ' всего'), c.gray); hero(w, money(f.sum) + ' сум', c.ink);
        if (fam === 'medium') {
          // Две равные колонки, низ у них общий.
          gap(w, 8.8); const s = band(w, 48.7), a = column(s), b = column(s), half = (W + 12) / 2;
          left(a, half, 15.6, q => say(q, 'Проценты за ' + at(NAME, f.next), 13, 'regular', c.gray, 0.8)); gap(a, 4.4); left(a, half, 28.7, q => say(q, '+' + money(f.interest), 24, 'bold', c.up, 0.7));
          gap(b, 4.6); text(b, 15.6, dollars || 'Прирост', 13, 'semibold', c.ink); gap(b, 6.4); text(b, 20.3, change, 17, 'semibold', mark(f.change)); gap(b, 1.8);
          return;
        }
        gap(w, 3); const s = band(w, 20.3); if (dollars) { say(s, dollars, 17, 'semibold', c.ink); gap(s, 8); } say(s, change, 17, 'semibold', mark(f.change), 0.7);
        gap(w, 5); const p = band(w, 20.3); say(p, 'Проценты за ' + at(NAME, f.next), 17, 'regular', c.gray); gap(p, 8); say(p, '+' + money(f.interest), 17, 'bold', c.up, 0.7);
        gap(w, tall ? 14 : 6); text(w, 15.5, 'Прирост по месяцам' + (tall ? ', млн' : ''), 13, 'regular', c.gray); gap(w, 4); steps(w, f.months.slice(-7), f.month, tall ? 88 : 34, tall);
        if (tall) {
          const best = Math.max(1, ...f.months.slice(-8).map(x => x.total)); gap(w, 10); text(w, 20.3, 'Всего на конец месяца', 17, 'semibold', c.ink); gap(w, 5.7);
          for (const x of f.months.slice(-3).reverse()) { const r = band(w, 24); left(r, 48, 24, q => say(q, at(MON, x.month), 15, 'regular', c.gray)); block(r, Math.max(12, (W - 144) * Math.max(0, x.total) / best), 10, c.up, 5); r.addSpacer(); say(r, short(x.total), 15, 'semibold', c.ink); }
        }
        gap(w, 4); const head = h => { say(h, 'Последние операции', 17, 'semibold', c.ink); h.addSpacer(); };
        if (!f.ops.length) { head(band(w, 32)); return calm('wallet.bifold creditcard', 'Операций пока нет', c.gray); }
        table('savings', 4, f.ops.slice(0, 20), c, head, (r, x) => { left(r, 60, 17.9, q => say(q, shortDay(x.date), 15, 'regular', c.gray)); say(r, x.name, 15, 'regular', c.ink, 0.7); r.addSpacer(); say(r, signed(x.sum), 15, 'semibold', mark(x.sum)); });
      },
      lock: f => ({ round: [String(Math.round(f.sum / 1e6)), 'млн'], lines: ['Накопления', money(f.sum) + ' сум', f.usd ? '≈ ' + usd(f.usd) : signed(f.change, short) + ' за месяц'], one: 'Накопления: ' + short(f.sum) }),
    },
    promo: {
      param: 'реклама', look: VIOLET, link: () => site('blog'), read: projects, title: 'Доход с рекламы',
      facts(p, day) {
        const f = board(p, day), stage = x => x.done.slice(1, 5).lastIndexOf(true) + 1, items = f.items.map(x => ({ ...x, stage: stage(x) }));
        return { ...f, items, course: p.course, stages: STAGES.map((name, i) => { const own = items.filter(x => x.stage === i); return { name, last: i === 4, n: own.length, sum: total(own, x => x.sum) }; }).filter(x => x.n).reverse() };
      },
      draw(w, fam, f, d) {
        const c = VIOLET, old = asOf(d), sums = f.course ? '≈ ' + short(f.sum * f.course) + ' сум' : many(f.items.length, ...MANY), parts = f.sum ? [[f.due / f.sum, c.gold], [f.work / f.sum, c.lilac]] : [[1, c.well]];
        const color = x => (x.late ? c.bad : x.paid ? c.gold : c.gray), when = x => (x.late ? 'срок был ' + shortDay(x.due) : x.due ? 'до ' + shortDay(x.due) : 'без срока');
        if (fam === 'small') {
          first(w, 'promo', 'Ждём с рекламы', c.gray, 13, 3); hero(w, usd(f.sum), c.ink, 28, 1.5); gap(w, 0.5); text(w, 15.5, old ? 'Данные ' + old : sums, 13, 'regular', c.gray);
          drop(f.due ? 46 : 27.5); bar(w, 8, parts); gap(w, 4); text(w, 15.5, f.due ? usd(f.due) + ' к оплате' : f.sum ? 'Всё в работе' : 'Всё оплачено', 13, 'semibold', f.due ? c.gold : c.ink);
          if (f.due) { gap(w, 3); text(w, 15.5, payers(f, 16), 13, 'regular', c.ink); }
          return;
        }
        const tight = fam === 'medium' && f.due > 0;
        first(w, 'promo', 'Ждём с рекламы · ' + (old || sums), c.gray, 17, 9); hero(w, usd(f.sum), c.ink, tight ? 34 : 35.3, tight ? 1.5 : 2.1);
        gap(w, tight ? 5.6 : 7.2); bar(w, tight ? 12 : 20, parts); gap(w, tight ? 5 : 10);
        const s = band(w, tight ? 19.1 : 20.3), z = tight ? 16 : 17; say(s, 'К оплате ' + usd(f.due), z, 'semibold', c.gold, 0.7); s.addSpacer(); say(s, 'В работе ' + usd(f.work), z, 'semibold', c.lilac, 0.7);
        if (tight) { gap(w, 2.5); text(w, 15.5, payers(f, 38, true), 13, 'regular', c.ink); }
        if (fam === 'medium') return;
        if (!f.items.length) return calm('check', 'Всё оплачено', c.gray);
        const head = h => { say(h, many(f.items.length, ...MANY), 17, 'semibold', c.ink); h.addSpacer(); };
        if (fam === 'large') { gap(w, 4); return table('promo', 5, f.items, c, head, (r, x) => { say(r, nameOf(x), 15, 'semibold', c.ink, 0.7); r.addSpacer(); say(r, x.paid ? 'к оплате' : when(x), 15, 'regular', color(x), 0.8); right(r, 58, 17.9, q => say(q, usd(x.sum), 15, 'semibold', c.ink, 0.8)); }); }
        const most = Math.max(...f.stages.map(x => x.sum), 1); gap(w, 14); text(w, 20.3, 'По этапам', 17, 'semibold', c.ink); gap(w, 5.7);
        for (const x of f.stages) { const r = band(w, 24); left(r, 116, 24, q => say(q, x.name, 15, 'regular', c.gray, 0.8)); block(r, Math.max(10, (W - 188) * x.sum / most), 10, x.last ? c.gold : c.lilac, 5); r.addSpacer(); say(r, usd(x.sum), 15, 'semibold', c.ink); }
        gap(w, 8); table('promo', f.stages.length > 4 ? 4 : 5, f.items, c, head, (r, x) => { names(r, nameOf(x), x.paid ? 'Опубликовано, ждёт оплаты' : STAGES[x.stage] + ' · ' + when(x), color(x)); r.addSpacer(); say(r, usd(x.sum), 15, 'semibold', c.ink); });
      },
      lock: f => ({ round: [usd(f.sum), 'реклама'], lines: ['Ждём с рекламы', usd(f.sum), 'к оплате ' + usd(f.due)], one: 'Реклама: ' + usd(f.sum) }),
    },
    board: {
      param: 'проекты', look: VIOLET, link: () => run({ do: 'projects' }), read: projects, title: 'Проекты рекламы', facts: board,
      draw(w, fam, f, d) {
        const c = VIOLET, s = of('board'), tall = fam === 'tall', old = asOf(d), color = x => (x.late ? c.bad : x.paid ? c.gold : c.gray), step = x => Math.max(0, x.done.indexOf(false)), when = x => (x.paid || !x.due ? '' : (x.late ? ' · срок был ' : ' · до ') + shortDay(x.due));
        const touch = (r, x) => (canPress ? press(r, nameOf(x), 'board', 'open', idOf(x)) : (r.url = run({ do: 'project', id: idOf(x) }))), plus = to => { quiet(to, 'plus', 'Проект', c.ink).url = run({ do: 'new' }); };
        if (fam === 'small') {
          // Проекты по одному, листаются стрелками.
          gap(w, 20.4); const h = band(w, 32); say(h, usd(f.sum), 21, 'bold', c.ink, 0.6); h.addSpacer(); const [x] = pages(h, 'board', f.items, 1, c.gray, 25);
          if (!x) return calm('check', old ? 'Данные ' + old : 'Всё оплачено', c.gray);
          for (const [s, size, weight, ink] of [[nameOf(x), 17, 'semibold', c.ink], [x.late ? 'срок был ' + shortDay(x.due) : NEXT[step(x)], 15, 'regular', color(x)]]) { const t = say(w, s, size, weight, ink, 0.8); t.lineLimit = 2; w.addSpacer(Z(4)); }
          w.addSpacer(); if (old) say(w, 'Данные ' + old, 13, 'regular', c.gray, 0.8);
          return;
        }
        // Открытый проект: касание шага ставит или снимает отметку в таблице. Оплаченный остаётся открытым, чтобы отметку можно было снять.
        const open = s.open && find(d, s.open), stuck = d.error && waiting().length ? 'Нет связи, отметка отправится позже' : '';
        if (open) {
          const late = !open.done[4] && !!open.due && open.due < today(), tint = (on, i) => (on ? (i === 5 ? c.gold : c.lilac) : c.gray), meta = s.note || stuck || usd(open.sum) + (open.due ? (late ? ' · срок был ' : ' · срок ') + shortDay(open.due) : ' · без срока');
          const tick = (r, on, i, size) => cell(r, size, size, q => icon(q, on ? 'checkmark.circle.fill' : 'circle', size - 2.4, tint(on, i)));
          if (fam === 'medium') {
            gap(w, 20.4); const h = band(w, 32), b = cell(h, 32, 32, q => icon(q, 'left', 19, c.ink, 24)); Object.assign(b, { cornerRadius: Z(10), backgroundColor: tone(c.well) }); press(b, 'Назад', 'board', 'close');
            gap(h, 8); say(h, s.note || nameOf(open), 17, 'semibold', s.note ? c.bad : c.ink, 0.6); h.addSpacer(); say(h, usd(open.sum), 17, 'bold', c.ink); gap(w, 3.6);
            for (const at of [0, 1, 2]) { const r = band(w, 28.8); for (const i of [at, at + 3]) { const q = left(r, W / 2, 28.8, q => { tick(q, open.done[i], i, 19); gap(q, 6); say(q, STEPS[i], 13, 'semibold', open.done[i] ? c.ink : c.gray, 0.8); }); press(q, STEPS[i], 'board', 'mark', i, open.done[i] ? 0 : 1, idOf(open)); } }
            return;
          }
          gap(w, 20.4); const h = band(w, 32); h.addSpacer(); press(quiet(h, 'left', 'Проекты', c.ink), 'Назад', 'board', 'close'); h.addSpacer();
          gap(w, 6); text(w, 35.8, nameOf(open), 30, 'bold', c.ink, 0.6); gap(w, 2); text(w, 20.3, meta, tall ? 17 : 16, 'regular', s.note || stuck || late ? c.bad : c.gray); gap(w, (tall ? 132.4 : 116.8) - y);
          const rh = (end - y) / 6; STEPS.forEach((name, i) => { const on = open.done[i], r = band(w, rh); tick(r, on, i, 23.4); gap(r, 8); say(r, name, 17, 'semibold', c.ink, 0.8); r.addSpacer(); say(r, on ? 'Да' : 'Нет', 17, 'regular', tint(on, i)); press(r, name, 'board', 'mark', i, on ? 0 : 1, idOf(open)); });
          return;
        }
        if (fam === 'medium') {
          gap(w, 20.4); const h = band(w, 32), r_ = reply('board'); say(h, r_ ? r_.text : 'Ждём ' + usd(f.sum), r_ ? 15 : 19, 'bold', r_ ? c[r_.tint] : c.ink, 0.6); h.addSpacer(); if (old) { say(h, old, 13, 'regular', c.gray); gap(h, 6); }
          const list = pages(h, 'board', f.items, 3, c.gray); if (canPress) press(right(h, 32, 32, q => icon(q, 'again', 19, c.gray)), 'Обновить', 'board', 'refresh');
          if (!list.length) return calm('check', 'Всё оплачено', c.gray);
          for (const x of list) { const r = band(w, 30); touch(r, x); say(r, nameOf(x), 17, 'semibold', c.ink, 0.7); r.addSpacer(); x.done.forEach((on, i) => { if (i) gap(r, 2.4); block(r, 9, 9, on ? (x.late ? c.bad : x.paid ? c.gold : c.lilac) : c.well, 5); }); right(r, 66, 20.3, q => say(q, usd(x.sum), 17, 'semibold', c.ink, 0.8)); }
          return;
        }
        first(w, 'board', stuck || 'Ждём с рекламы' + (old ? ' · ' + old : f.due ? ' · ' + usd(f.due) + ' к оплате' : ''), stuck ? c.bad : c.gray, 17, 9); hero(w, usd(f.sum), c.ink, tall ? 35.3 : 30);
        if (!f.items.length) return calm('check', 'Всё оплачено', c.gray, plus);
        gap(w, tall ? 8.05 : 3.4);
        table('board', tall ? 7 : 4, f.items, c, h => { if (tall) say(h, many(f.items.length, ...MANY), 17, 'semibold', c.ink); else plus(h); h.addSpacer(); if (tall) plus(h); }, (r, x) => {
          touch(r, x); names(r, nameOf(x), NEXT[step(x)] + when(x), color(x)); r.addSpacer(); say(r, usd(x.sum), 15, 'semibold', c.ink); gap(r, 9.7); icon(r, 'right', 19, c.gray);
        }, 58.4);
      },
      lock: f => KINDS.promo.lock(f),
    },
    blog: {
      param: 'блог', look: WHITE, link: () => site('blog'), read: base, title: 'Заработок блога', facts: blog,
      draw(w, fam, f, d) {
        const c = WHITE, old = asOf(d);
        if (fam === 'small') {
          first(w, 'blog', 'Блог, доход', c.gray, 17, 4); hero(w, mln(f.plus) + ' млн', c.ink, 29, 1.5); gap(w, 1); text(w, 16.7, 'Снято ' + mln(f.minus) + ' млн', 14, 'semibold', c.down); gap(w, 2);
          const s = band(w, 16.7); if (old) say(s, 'Данные ' + old, 14, 'regular', c.gray, 0.8); else { say(s, at(MON, f.now.month), 14, 'regular', c.gray); gap(s, 6); say(s, signed(f.now.plus, mln), 14, 'semibold', c.up); gap(s, 6); if (f.now.minus) say(s, mln(-f.now.minus), 14, 'semibold', c.down); }
          drop(24); columns(w, f.months.slice(-6), f.now.month, W, 24, { words: false });
          return;
        }
        if (fam === 'medium') {
          const s = band(w, end); s.topAlignContent(); const a = column(s), b = column(s), R = W - 112, sum = (name, n, color) => { left(a, 112, 20.3, q => say(q, name, 17, 'regular', c.gray, 0.8)); gap(a, 2); left(a, 112, 26.3, q => say(q, mln(n) + ' млн', 22, 'bold', color, 0.7)); };
          gap(a, 20.4); sum('Доход блога', f.plus, c.ink); gap(a, end - 117.6); sum('Снято', f.minus, c.down);
          b.size = new Size(Z(R), 0); first(b, 'blog', old ? 'По месяцам ' + old : 'По месяцам, млн', c.gray); gap(b, end - TOP - 90.4); columns(b, f.months.slice(-5), f.now.month, R, 90.4, { below: true });
          return;
        }
        const on = f.months.find(x => x.month === of('blog').month) || f.now, m = on.month, tall = fam === 'tall';
        first(w, 'blog', 'Заработано с блога' + (old ? ' · ' + old : ''), c.gray); hero(w, money(f.plus) + ' сум', c.ink); gap(w, 1.5); text(w, 21.5, 'Снято ' + money(f.minus) + ' сум', 18, 'semibold', c.down);
        gap(w, 8); columns(w, f.months.slice(-7), m, W, tall ? 130 : end - y - 80); gap(w, 8);
        const fact = (name, value, color) => { const s = band(w, 24); say(s, name, 15.5, 'regular', c.gray, 0.8); s.addSpacer(); say(s, value, 15.5, 'semibold', color, 0.8); };
        fact('Поступило в ' + at(IN, m), signed(on.plus), on.plus ? c.up : c.ink); fact('Снято в ' + at(IN, m), money(-on.minus), on.minus ? c.down : c.ink); fact('Накоплено к концу ' + at(OF, m), money(on.sum), c.ink);
        if (!tall) return;
        gap(w, 8); table('blog', 5, f.ads.slice(0, 20), c, h => { say(h, 'Последняя реклама', 17, 'semibold', c.ink); h.addSpacer(); }, (r, x) => { say(r, x.name, 14, 'regular', c.ink, 0.7); r.addSpacer(); say(r, shortDay(x.date), 14, 'regular', c.gray); right(r, 100, 16.7, q => say(q, '+' + money(x.sum), 14, 'semibold', c.up, 0.8)); });
      },
      lock: f => ({ round: [mln(f.plus), 'блог'], lines: ['Блог: ' + mln(f.plus) + ' млн', 'Снято ' + mln(f.minus) + ' млн', at(MON, f.now.month) + ' ' + signed(f.now.plus, mln) + '  ' + mln(-f.now.minus) + ' млн'], one: 'Блог ' + signed(f.now.plus, mln) + ' ' + mln(-f.now.minus) + ' млн' }),
    },
    entry: {
      param: 'расход', look: WHITE, link: () => run({ do: 'add' }), read: base, title: 'Запись расхода', facts: (d, day) => ({ ...budget(d, day), often: habits(d, day) }),
      draw(w, fam, f, d) {
        const c = WHITE, s = of('entry'), sum = s.sum || 0, last = s.last && Date.now() - s.last.at < UNDO ? s.last : null, old = asOf(d), left_ = (f.over ? 'Перерасход ' : 'Осталось ') + short(Math.abs(f.left)), tall = fam === 'tall';
        if (fam === 'small') {
          first(w, 'entry', 'Сегодня', c.gray, 17, 4); hero(w, short(f.today), c.ink, 29); drop(43.7);
          text(w, 20.3, old ? 'Данные ' + old : f.over ? 'Перерасход' : 'Осталось', 17, 'regular', c.gray); gap(w, 0.7); text(w, 22.7, short(Math.abs(f.left)), 19, 'semibold', f.over ? c.down : c.ink);
          return;
        }
        const grid = (cols, cells, h) => { const size = (W - 8 * (cols - 1)) / cols; for (let i = 0; i < cells.length; i += cols) { if (i) gap(w, 8); const r = band(w, h, 8); cells.slice(i, i + cols).forEach(draw => draw(r, size, h)); } };
        const tiles = (cols, lines, h) => {
          const n = lines * cols - 1, count = Math.max(1, Math.ceil(f.often.length / n)), from = ((s.page || 0) % count) * n, list = f.often.slice(from, from + n), size = cols > 2 ? 14 : 15;
          grid(cols, [...Array.from({ length: n }, (_, i) => (r, w, h) => { const t = list[i]; if (!t) return blank(r, w, h); const b = tile(r, w, h, c.tile, t.name, size, c.blue, { two: true }); if (canPress) press(b, t.name, 'entry', 'save', t.cat + '|' + t.sub); else b.url = run({ do: 'add', cat: t.cat, sub: t.sub, person: t.person }); }),
            (r, w, h) => { const b = tile(r, w, h, c.key, canPress ? 'Ещё' : 'Другое', size, c.gray); if (canPress) press(b, 'Ещё категории', 'entry', 'more'); else b.url = run({ do: 'add' }); }], h);
        };
        const r_ = reply('entry'), fresh = !!r_ && r_.tint === 'ok' && !sum, said = s.note || (fresh ? r_.text : last && !sum ? 'Записано: ' + last.name + ', ' + money(last.sum) : ''), tint = s.note ? c.down : fresh || (last && !sum) ? c.up : f.over ? c.down : c.gray;
        if (!canPress) { gap(w, 20.4); text(w, 20.3, 'Сегодня ' + short(f.today) + ' · ' + left_.toLowerCase(), 17, 'semibold', f.over ? c.down : c.ink); gap(w, 8); const n = { medium: 2, large: 6, tall: 10 }[fam]; return tiles(3, n, (end - y - 8 * (n - 1)) / n); }
        const keys = (cols, h) => grid(cols, KEYS[cols > 4 ? 'medium' : 'large'].map(k => (r, w, h) => press(tile(r, w, h, c.key, k === 'del' ? q => icon(q, 'erase', 22, c.ink) : k, 19, c.ink), k === 'del' ? 'Стереть цифру' : k, 'entry', 'key', k)), h);
        const pill = (to, w, word, ground, ink, label, ...id) => press(tile(to, w, 32, ground, word, 17, ink, { r: 16 }), label, 'entry', ...id), reload = to => press(cell(to, 32, 32, q => icon(q, 'again', 19, c.gray)), 'Обновить', 'entry', 'refresh');
        const who = to => pill(to, 92, PEOPLE[Number(s.who) || 0], c.key, c.ink, 'Для кого', 'who'), undo = to => pill(to, 104, 'Отменить', c.key, c.blue, 'Отменить запись', 'undo'), amount = (to, size) => { say(to, money(sum), size, 'bold', sum ? c.ink : c.gray, 0.6); to.addSpacer(); };
        gap(w, 20.4);
        if (fam === 'medium') {
          if (s.step && sum) {
            const h = band(w, 36), b = tile(h, 32, 32, c.key, q => icon(q, 'left', 19, c.ink, 24)); press(b, 'Назад к сумме', 'entry', 'back'); gap(h, 8);
            if (s.note) { say(h, s.note, 13, 'semibold', c.down, 0.6); h.addSpacer(); } else amount(h, 30); who(h); drop(80); tiles(3, 2, 36);
            return;
          }
          const h = band(w, 38);
          if (sum) { amount(h, 30); press(tile(h, 92, 36, c.blue, 'Далее', 17, ['#FFFFFF', '#14294D'], { r: 18 }), 'Далее', 'entry', 'next'); }
          else {
            if (!said) { icon(h, 'wallet.bifold creditcard', 30, c.blue); gap(h, 12); }
            names(h, s.note || (fresh ? r_.text : last ? last.name : 'Сегодня ' + short(f.today)), last && !s.note && !fresh ? 'Записано ' + money(last.sum) : left_ + (old ? ' · ' + old : ''), last || !f.over ? c.gray : c.down, s.note ? c.down : fresh || last ? c.up : c.ink, 2.2); h.addSpacer(); (last ? undo : reload)(h);
          }
          drop(76); keys(6, 34);
          return;
        }
        const h = band(w, 42, 4); amount(h, 35.3); (last && !sum ? undo : who)(h); reload(h);
        text(w, 20.3, said || (sum ? 'Записать ' + money(sum) + ' в категорию:' : 'Сегодня ' + short(f.today) + ' · ' + left_.toLowerCase() + (old ? ' · ' + old : '')), 16, said || sum ? 'semibold' : 'regular', said ? tint : sum ? c.blue : f.over ? c.down : c.gray);
        const kh = tall ? 56 : 34, lines = tall ? 5 : 3, th = tall ? 43 : 36, rest = (end - y - kh * 3 - 16 - th * lines - 8 * (lines - 1)) / 2; gap(w, rest); keys(4, kh); drop(th * lines + 8 * (lines - 1)); tiles(tall ? 2 : 3, lines, th);
      },
      lock: f => ({ round: ['+', 'расход'], lines: ['Записать расход', 'Сегодня ' + money(f.today), 'Осталось ' + short(f.left)], one: 'Сегодня ' + short(f.today) }),
    },
  };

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
  /** Отметка шага: сразу в памяти телефона, в таблицу уходит следом. Ждать сеть нельзя: два запроса — это пять секунд на каждую галочку (25.12.2026). */
  async function mark(id, step, on) {
    const x = find(await projects(Infinity), id);
    if (!x) throw new Error('Проект уже убран с листа');
    files.writeString(files.joinPath(shelf, MARK + (args.widgetAction ? born : Date.now()) + '-' + UUID.string() + '.json'), JSON.stringify({ id: idOf(x), step, on }));
    x.done[step] = on;
    return x;
  }
  /** Отправить отметки. Строку каждый раз сверяем: после оплаты строки сдвигаются. Пишем точное «Да» или «Нет», поэтому повтор безвреден.
      Отправляет кто-то один, иначе опоздавшее «Да» легло бы поверх свежего «Нет»: замок держим 25 секунд, и кто его потерял, больше ничего не пишет.
      Возвращает свежий лист, если отправлял. */
  const HOLD = 25000, me = UUID.string(); let writing = false; // writing — запись уже в пути
  async function flush(after) {
    const lock = () => load('sending'), hold = () => keep('sending', { by: me, at: Date.now() }), free = l => !l || !l.by || Date.now() - l.at > HOLD, still = () => { const l = lock(); return !!l && l.by === me && !free(l); };
    if (!waiting().length || !free(lock())) return null;
    const began = Date.now(); let p = null, count = 0; hold();
    try {
      for (let n = 0; n < 9 && waiting().length; n++) {
        hold(); p = await pull(load('projects'), { still }); if (!still()) return null;
        const list = waiting(), cells = []; // вместе с теми, что нажали, пока читали лист; у каждого шага важно последнее касание
        for (const m of new Map(list.map(m => [m.id + '|' + m.step, m])).values()) { const x = find(p, m.id); if (x && x.done[m.step] !== m.on) { x.done[m.step] = m.on; cells.push(put(p, x.row, p.steps[m.step], text_(m.on ? 'Да' : 'Нет'))); } }
        hold(); if (cells.length) { writing = true; await sheet('update_spreadsheet', { requests: cells }, UUID.string(), { still }); writing = false; } // даты публикации и оплаты лист ставит сам
        if (!still()) return null;
        count += cells.length; p.at = Date.now(); keep('projects', p); forget(list);
      }
      lately({ что: 'отметки в таблице: ' + count, после: after, мс: Date.now() - began });
      return p;
    } catch (e) { if (e.code !== 'busy') lately({ что: 'отметки не ушли', после: after, мс: Date.now() - began, ошибка: e.message }); throw e; }
    finally { if (still()) keep('sending', null); }
  }
  /** Новая версия этого файла. Загрузчик берёт её раз в час или по ▶, а сосед (courier) — если копии больше 10 минут: так исправления доходят сами, и никто их не ждёт. */
  async function renew() {
    const file = files.joinPath(shelf, 'life-os-widget.js'); if (!files.fileExists(file) || Date.now() - files.modificationDate(file) < 6e5) return;
    const r = new Request(LIFE.link.split('#')[0] + 'widget.js?' + Date.now()); r.timeoutInterval = 8;
    const code = await r.loadString(); if (/\/\/ конец\s*$/.test(code)) files.writeString(file, code);
  }
  /** Ответив на касание, iPhone обрывает скрипт, и до таблицы отметка не доходила до следующего обновления (25.12.2026: 25 минут). Поэтому отметки и замеры отправляет соседний виджет:
      после касания iPhone перерисовывает их все по очереди, а того, что идёт за нажатым, человек не ждёт. Новое касание важнее: бросаем за 0,1 секунды, дошлёт следующий.
      Если запись уже в пути, следующий начнёт через 10 секунд, чтобы она не легла поверх новой. */
  async function courier() {
    if ((load('courier') || {}).off) return;
    const from = Date.now(), tapped = (load('state') || {}).at, job = Promise.all([flush('касания').catch(() => {}), report(5000), renew().catch(() => {})]); let ticks = 0;
    await new Promise(done => {
      const t = Timer.schedule(100, true, () => {
        ticks++; if ((load('state') || {}).at === tapped && Date.now() - from < 9000) return;
        t.invalidate(); if ((load('sending') || {}).by === me) keep('sending', writing ? { by: 'в пути', at: Date.now() - HOLD + 1e4 } : null);
        done();
      });
      job.then(() => { t.invalidate(); done(); });
    });
    if (!ticks && Date.now() - from > 1000) { keep('courier', { off: true }); seen('сосед выключен: таймер не идёт'); } // без таймера он задержал бы следующее касание
  }
  const DO = {
    entry: {
      key(s, k) { const n = s.sum || 0, next = k === 'del' ? Math.floor(n / 10) : k === '000' ? n * 1000 : n * 10 + Number(k); if (next <= 999999999) s.sum = next; if (next) s.last = null; },
      who(s) { s.who = ((Number(s.who) || 0) + 1) % PEOPLE.length; },
      next(s) { s.step = 1; s.page = 0; }, back(s) { s.step = 0; }, more(s) { s.page = (s.page || 0) + 1; },
      async save(s, what, done) {
        if (!s.sum) { s.note = 'Сначала наберите сумму'; return; }
        const [cat, sub = ''] = what.split('|'), { name } = habits(await base(Infinity), today()).find(x => x.cat === cat && x.sub === sub) || { name: sub || cat }, o = await record({ cat, sub, person: PEOPLE[Number(s.who) || 0] }, s.sum);
        Object.assign(s, { sum: 0, step: 0, page: 0, last: { id: o.id, name, sum: o.amount, at: Date.now() } });
        done(); // второе касание той же плитки уже ничего не запишет
        if ((await base(0)).error) s.note = 'Записано на телефоне: нет связи';
      },
      async undo(s) { const l = s.last; if (!l) return; if (await cancel(l.id)) Object.assign(s, { last: null, note: 'Запись отменена' }); else Object.assign(s, { last: null, note: 'Уже на сайте, удалите там' }); },
    },
    board: { open(s, id) { s.open = id; }, close(s) { s.open = ''; }, show(s, id) { s.open = id === 'нет' ? '' : id; }, async mark(s, what) { const [i, on, ...id] = what.split(':'), { isOn } = args.widgetAction; s.open = idOf(await mark(id.join(':') || s.open, +i, typeof isOn === 'boolean' ? isOn : on === '1')); } }, // show и isOn — кнопки с картинок, нарисованных 25.12.2026, когда шаги стояли в списке
    blog: { month(s, m) { s.month = m; } },
  };
  /** Касание кнопки в виджете. Ошибку показывает сам виджет. */
  async function act(id) {
    const [, kind, name, ...more] = id.split(':').map(decodeURIComponent), s = of(kind), save = () => { state.at = Date.now(); keep('state', state); };
    let early = false; const done = () => { save(); early = true; };
    s.note = ''; s.fresh = false;
    try { await (name === 'refresh' ? KINDS[kind].read(0).then(d => { s.note = d.error || ''; s.fresh = !d.error; }) : name === 'page' ? (s.page = Number(more[0]) || 0) : DO[kind][name](s, more.join(':'), done)); }
    catch (e) { logError(e); s.note = e.message; }
    s.told = Date.now();
    if (early) { Object.assign(state, load('state')); Object.assign(of(kind), { note: s.note, told: s.told }); } // пока шла отправка, человек мог набрать следующую сумму
    save();
  }

  /* ---------- Сборка ---------- */
  /** Вид по слову: хватает первых трёх букв. Незнакомое слово — пусто. */
  const kindOf = s => { const x = same(s); return (x && Object.keys(KINDS).find(k => KINDS[k].param.startsWith(x.slice(0, 3)))) || (/^(зап|тра)/.test(x) ? 'entry' : ''); };
  /** Виджет из одних слов: ошибка или подсказка. */
  const notice = (look, head, words, lock) => { const c = lock ? plain : look, w = new ListWidget(); if (!lock) w.backgroundColor = tone(look.ground); say(w, head, 13 / k, 'regular', c.gray, 0.7); const t = say(w, words, (lock ? 12 : 15) / k, 'semibold', c.ink, 0.7); t.lineLimit = lock ? 3 : 7; return w; };
  async function build(name, fam, max = 60000) {
    const kind = KINDS[name], w = new ListWidget(), lock = /^accessory/.test(fam);
    let d, f;
    try { d = await kind.read(max); f = kind.facts(d, today()); }
    catch (e) {
      logError(e);
      return Object.assign(notice(kind.look, kind.title, e.message, lock), { refreshAfterDate: new Date(Date.now() + 5 * 6e4) });
    }
    if (lock) {
      const x = kind.lock(f);
      if (fam === 'accessoryInline') w.addText(x.one);
      else if (fam === 'accessoryCircular') { w.addAccessoryWidgetBackground = true; for (const [i, s] of x.round.entries()) { const b = line(w); b.addSpacer(); say(b, s, (i ? 10 : 17) / k, i ? 'regular' : 'semibold', i ? plain.gray : plain.ink, 0.5); b.addSpacer(); } }
      else x.lines.forEach((s, i) => say(w, s, (i === 1 ? 16 : 13) / k, i === 2 ? 'regular' : 'semibold', i === 2 ? plain.gray : plain.ink, 0.6));
    } else {
      w.backgroundColor = tone(kind.look.ground); begin(w, /Portrait$|^tall$/.test(fam) ? 'tall' : /^extra/.test(fam) ? 'large' : fam, kind.look); kind.draw(w, shape, f, d);
    }
    w.url = kind.link();
    // Чаще 15 минут iPhone всё равно не обновляет; в полночь меняется «в день».
    const night = (serial(today()) + 1) * DAY - ZONE + 6e4, next = Date.now() + (kind.read === projects && waiting().length && !d.error ? 0.25 : reply(name) ? 1 : d.error ? 5 : 15) * MINUTE; // неотправленную отметку дошлём первым же обновлением
    w.refreshAfterDate = new Date(Math.min(next, night));
    return w;
  }

  /* ---------- Что уже сработало на телефоне ---------- */
  /** Какие виджеты и кнопки хоть раз сработали и сколько заняли последние касания: строка sync/widgets в «Базе», чтобы проверять без скриншотов. Ни сумм, ни ключей в ней нет. */
  const seen = (what, more) => { const x = load('seen') || { all: {} }; if (x.all[what]) return; x.all[what] = { at: new Date().toISOString(), ...more }; keep('seen', { ...x, send: true }); };
  function lately(entry) { const x = load('seen') || { all: {} }; x.all.последние = [...(x.all.последние || []), { at: new Date().toISOString(), ...entry }].slice(-14); keep('seen', { ...x, send: true }); }
  /** Перерисовка после касания: через сколько iPhone её начал (показ), сколько она заняла (кадр) и сколько других виджетов он нарисовал раньше.
      true — нажатый уже нарисован, а это сосед, который идёт за ним. */
  function redrawn(kind, began) {
    const x = load('seen'), last = x && (x.all.последние || []).filter(e => e.вид).at(-1); if (!last) return false;
    if (last.показ !== undefined) return last.вид !== kind;
    if (last.вид === kind) Object.assign(last, { показ: began - Date.parse(last.at), кадр: Date.now() - began }); else last.раньше = (last.раньше || 0) + 1;
    keep('seen', { ...x, send: true }); return false;
  }
  /** Отправляем вместе с обычным обновлением или когда касание уже показано: человек этого не ждёт. */
  async function report(gap = MINUTE) {
    const x = load('seen'); if (!x || !x.send || Date.now() - (x.sent || 0) < gap) return;
    const was = JSON.stringify(x.all);
    try { await ask('api', [{ op: 'set', path: 'sync/widgets', data: x.all }], { tries: 1, wait: 5 }); const now = load('seen'); keep('seen', { all: now.all, sent: Date.now(), send: JSON.stringify(now.all) !== was }); }
    catch (e) { /* в другой раз */ }
  }

  /* ---------- Отдельный скрипт на каждый вид ---------- */
  const SCRIPTS = { budget: ['Бюджет', 'blue', 'wallet'], board: ['Проекты', 'purple', 'tasks'], savings: ['Накопления', 'green', 'piggy-bank'], blog: ['Блог', 'teal', 'chart-bar'], promo: ['Реклама', 'deep-purple', 'bullhorn'], entry: ['Расход', 'red', 'plus-circle'] };
  /** Папки, где Scriptable хранит скрипты: iCloud (если включён) и сам телефон. */
  const homes = () => ['iCloud', 'local'].flatMap(place => { try { const f = FileManager[place](), dir = f.documentsDirectory(); return [{ place, f, at: name => f.joinPath(dir, name + '.js') }]; } catch (e) { return []; } });
  /** Копии загрузчика с именами видов: в настройке виджета вид выбирают из списка Script, слово в Parameter не нужно (25.12.2026 с ним у владельца не вышло).
      Делаем один раз на личную ссылку, поэтому лишние можно удалить. Чужой скрипт с таким же именем не трогаем. */
  function scripts(again) {
    const was = load('scripts'), self = Script.name();
    if (!again && was && was.link === LIFE.link) return was;
    for (const { place, f, at } of homes()) {
      try {
        if (!f.fileExists(at(self))) continue;
        const code = f.readString(at(self)).replace(/^(\/\/ (Variables used by Scriptable|These must be at the very top|icon-color:|share-sheet-inputs:).*\n)+/, '');
        const free = file => { try { return !f.fileExists(file) || f.readString(file).includes('life-os-widget.js'); } catch (e) { return false; } };
        for (const [name, color, glyph] of Object.values(SCRIPTS)) if (name !== self && free(at(name))) f.writeString(at(name), `// Variables used by Scriptable.\n// These must be at the very top of the file. Do not edit.\n// icon-color: ${color}; icon-glyph: ${glyph};\n${code}`);
        const now = { link: LIFE.link, told: !!again }; keep('scripts', now); seen('скрипты созданы', { где: place });
        return now;
      } catch (e) { logError(e); }
    }
    return null;
  }
  /** Загрузчики, вставленные до вечера 25.12.2026, принимали касание кнопки за запуск из приложения и перед каждым касанием заново скачивали этот файл:
      около секунды, а при плохой связи до восьми. Правим их прямо на телефоне: тот, что запущен, и копии с именами видов. Незнакомый текст не трогаем. */
  const MEND = [['const files = FileManager.local(), path', 'const began = Date.now(), files = FileManager.local(), path'], ['const tapped = Object', 'const tapped = !!args.widgetAction || Object'],
    ['try { await life()(LIFE); }\nfinally { if (Date.now()', 'let quick = false;\ntry { quick = await life()({ ...LIFE, loader: 2, began }); }\nfinally { if (!quick && Date.now()']];
  function mend() {
    const tries = load('mend') || 0; if (LIFE.loader >= 2 || tries > 40) return; // файл скрипта не нашёлся — не искать его вечно
    keep('mend', tries + 1);
    for (const { f, at } of homes()) for (const name of new Set([Script.name(), ...Object.values(SCRIPTS).map(x => x[0])])) {
      try {
        const file = at(name), old = f.fileExists(file) ? f.readString(file) : ''; if (!MEND.every(([a]) => old.split(a).length === 2)) continue;
        const text = MEND.reduce((s, [a, b]) => s.replace(a, () => b), old); f.writeString(file, text);
        if (f.readString(file) === text) seen('загрузчик исправлен: ' + name); else f.writeString(file, old);
      } catch (e) { logError(e); }
    }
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
    let x = find(await projects(QUARTER), id) || find(await projects(0), id), sending = Promise.resolve();
    if (!x) return tell('Проекта нет в списке', 'Наверное, он уже оплачен.');
    for (;;) {
      const i = await pick(nameOf(x) + ' · ' + usd(x.sum), x.due ? 'Срок ' + shortDay(x.due) : '', STEPS.map((s, n) => (x.done[n] ? '✓  ' : '○  ') + s));
      if (i < 0) break;
      x = await mark(idOf(x), i, !x.done[i]); sending = sending.then(() => flush('окна')).catch(() => {}); // следующее окно отправку не ждёт
      if (i === 5 && x.done[5]) { await tell('Оплачено ✓', 'Доход добавится в накопления, когда откроете сайт.'); break; }
    }
    await sending; if (waiting().length) await tell('Нет связи', 'Отметка сохранена на телефоне и отправится сама.');
  }
  /** Новый проект: в первую свободную строку, только значения. Отметки «Нет», даты и сумму в сумах считают формулы листа. */
  async function create() {
    let due = null;
    for (let problem = '', was = ['', '', '', '']; ;) {
      const a = new Alert(); a.title = 'Новый проект'; a.message = problem;
      a.addTextField('Рекламодатель', was[0]); a.addTextField('Стоимость, $', was[1]).setNumberPadKeyboard(); a.addTextField('Источник (можно пусто)', was[2]); a.addTextField('Подписчики (можно пусто)', was[3]).setNumberPadKeyboard();
      a.addAction('Добавить рилс'); a.addAction('Добавить историю'); a.addCancelAction('Отмена');
      const i = await a.presentAlert(); if (i < 0) return;
      was = [0, 1, 2, 3].map(n => String(a.textFieldValue(n) || '').trim());
      const who = title(was[0]), sum = Number(was[1].replace(/\D/g, '')), subs = Number(was[3].replace(/\D/g, ''));
      if (!who || !sum) { problem = who ? 'Укажите стоимость цифрами' : 'Укажите рекламодателя'; continue; }
      if (due === null) due = '';
      if (!due && !problem.startsWith('Нет связи') && await tell('Есть срок публикации?', '', 'Выбрать дату', 'Без срока') === 0) { const c = new DatePicker(); c.minimumDate = new Date(); const on = await c.pickDate().catch(() => null); if (on) due = new Date(on.getTime() + ZONE).toISOString().slice(0, 10); }
      const now = await projects(0).catch(e => ({ error: e.message })), { cols, free } = now;
      if (now.error) { problem = 'Нет связи. Проект не добавлен, нажмите ещё раз.'; continue; }
      const cells = [[cols.who, text_(who)], [cols.kind, text_(i ? 'История' : 'Рилс')], [cols.sum, number_(sum)], ...(was[2] ? [[cols.from, text_(was[2])]] : []), ...(subs ? [[cols.subs, number_(subs)]] : []), ...(due ? [[cols.due, number_(serial(due) + 25569)]] : [])];
      await sheet('update_spreadsheet', { requests: cells.map(([c, v]) => put(now, free, c, v)) }, UUID.string());
      now.items.push({ row: free, who, kind: i ? 'История' : 'Рилс', sum, due, done: STEPS.map(() => false) }); keep('projects', { ...now, at: Date.now(), free: free + 1 });
      return tell('Проект добавлен ✓', who + ' · ' + usd(sum) + (due ? ' · до ' + shortDay(due) : ''));
    }
  }
  async function list() {
    for (let max = QUARTER; ;) { // список открывается сразу, каким его показывает виджет; свежий — по кнопке
      const p = await projects(max), f = board(p, today()), n = f.items.length, i = await pick('Проекты · ' + usd(f.sum), p.error || '', [...f.items.map(x => nameOf(x) + ' · ' + usd(x.sum)), '+ Новый проект', 'Обновить список']);
      if (i < 0) return;
      if (i <= n) return i < n ? project(idOf(f.items[i])) : create();
      max = 0;
    }
  }
  async function menu() {
    const d = await base(0), f = budget(d, today()), names = Object.keys(KINDS);
    const i = await pick('Life OS', (d.error ? 'Нет связи, цифры ' + (asOf(d) || 'недавние') + '.\n' : '') + 'Осталось на месяц ' + money(f.left) + ' сум', ['Записать расход', 'Проекты рекламы', 'Посмотреть виджеты', 'Как поставить на экран']);
    if (i === 0) return add({});
    if (i === 1) return list();
    if (i === 2) { const n = await pick('Какой виджет?', '', names.map(x => KINDS[x].title)); if (n < 0) return; const z = await pick('Какой размер?', '', ['Средний', 'Самый высокий', 'Большой', 'Маленький']); if (z >= 0) await (await build(names[n], ['medium', 'tall', 'large', 'small'][z]))['present' + ['Medium', 'ExtraLargePortrait', 'Large', 'Small'][z]](); return; }
    if (i === 3) return how(scripts(true));
  }
  const how = made => tell('Как поставить виджет', '1. Подержите палец на пустом месте экрана → «Изменить» → «Добавить виджет» → Scriptable. Размеры листаются вбок.\n\n2. Подержите палец на новом виджете → «Изменить виджет» → Script. '
    + (made ? 'Выберите по имени:\n' + Object.values(SCRIPTS).map(x => x[0]).join(', ') + '.\nParameter оставьте пустым.' : 'Выберите ' + Script.name() + ', а в Parameter впишите одно слово:\n' + Object.values(KINDS).map(x => x.param).join(', ') + '.'));

  if (!server) throw new Error('Нет личной ссылки. Скопируйте код на сайте: «Настройки» → «Виджеты».');
  mend();
  const tap = args.widgetAction && args.widgetAction.id, [fam, kind] = String(tap || '').split(':'), made = scripts(), own = kindOf(Script.name());
  if (config.runsInWidget || tap) {
    const began = Date.now(), size = config.widgetFamily || fam || 'medium', since = LIFE.began || began;
    if (tap) await act(tap);
    const acted = Date.now();
    // Вид задаёт имя скрипта, а если оно общее — слово в Parameter.
    const word = String(args.widgetParameter || '').trim(), name = kind || own || kindOf(word);
    if (!name && word) return Script.setWidget(notice(BLUE, 'Life OS', 'Не понял «' + word + '». Впишите: ' + Object.values(KINDS).map(x => x.param).join(', '), /^accessory/.test(config.widgetFamily || '')));
    // Сразу после касания показываем то, что уже есть на телефоне: сеть ответила бы только через пару секунд.
    const show = name || 'budget', idle = Date.now() - (state.at || 0), quick = idle < 1e4, calm_ = idle > 9e4, due = waiting().length > 0 && !quick, own_ = KINDS[show].read === projects;
    if (!tap) seen('виджет: ' + size + ' ' + show, { скрипт: Script.name(), экран: screen.width + '×' + screen.height });
    const [w] = await Promise.all([build(show, size, due && own_ ? 0 : calm_ ? 60000 : Infinity), calm_ && report(), due && !own_ && flush('обновления').catch(() => {})]);
    Script.setWidget(w);
    if (!tap) { if (quick && redrawn(show, since)) await courier(); return quick; } // после касания загрузчик не должен качать новую версию: человек смотрит на экран
    const what = tap.split(':').slice(0, 3).join(' '), spent = acted - began;
    lately({ что: what, вид: kind, ...(LIFE.began ? { запуск: began - since } : { загрузчик: 'старый, качает код' }), мс: spent, рисунок: Date.now() - acted, где: config.runsInApp ? 'приложение' : 'виджет' });
    seen('касание: ' + what, { мс: spent, ответ: of(kind).note || 'без ошибок' });
    return Script.complete(); // дальше iPhone перерисовывает виджеты, а отметки отправит сосед (courier): после ответа скрипт обрывается, сеть уже не ответит
  }
  const q = args.queryParameters || {}, sent = report();
  try {
    if (made && !made.told && !q.do) { keep('scripts', { ...made, told: true }); await how(made); }
    await (q.do === 'add' ? add(q) : q.do === 'project' ? project(q.id) : q.do === 'projects' ? list() : q.do === 'new' ? create() : own === 'board' ? list() : own === 'entry' ? add({}) : menu());
  }
  catch (e) { await tell('Не получилось', e.message); }
  await sent;
};
// конец
