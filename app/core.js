/* core.js — чистая логика «Деньги под контролем». Без DOM и localStorage.
   Тестируется в tests/tests.html. */

"use strict";

const MC = (function () {

  const STORAGE_KEY = "money-control-v1";

  const CATEGORIES = [
    "Продукты", "Кафе и рестораны", "Маркетплейсы", "Транспорт", "ЖКХ",
    "Связь и интернет", "Здоровье и аптеки", "Одежда", "Дом и быт",
    "Развлечения", "Подписки", "Переводы", "Доход", "Прочее"
  ];

  // --- Утилиты ---

  function todayISO() {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + m + "-" + day;
  }

  function monthKeyOf(dateISO) {
    return String(dateISO).slice(0, 7); // "YYYY-MM"
  }

  function daysInMonth(year, month1) { // month1: 1..12
    return new Date(year, month1, 0).getDate();
  }

  function parseMoney(str) {
    // "1 234,56", "-1 234,56", "1234.56", "1 234" → число или null
    if (typeof str !== "string") return null;
    const cleaned = str.replace(/[\s\u00a0₽]/g, "").replace(",", ".");
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }

  function parseDateRu(str) {
    // "01.10.2026", "01.10.2026 12:34:56", "2026-10-01"
    if (!str) return null;
    const s = String(str).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    if (!m) return null;
    const d = String(m[1]).padStart(2, "0");
    const mo = String(m[2]).padStart(2, "0");
    return m[3] + "-" + mo + "-" + d;
  }

  function formatMoney(n) {
    const neg = n < 0;
    const abs = Math.abs(n);
    const parts = abs.toFixed(2).split(".");
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    return (neg ? "−" : "") + parts.join(",") + " ₽";
  }

  // --- Состояние и операции ---

  function emptyState() {
    return {
      ops: [],
      settings: { payday: 25, salary: 0 },
      version: 1
    };
  }

  function normalizeState(raw) {
    if (!raw || typeof raw !== "object") return emptyState();
    const st = {
      ops: Array.isArray(raw.ops) ? raw.ops.filter(isValidOp) : [],
      settings: {
        payday: clampDay(raw.settings && raw.settings.payday),
        salary: numOr(raw.settings && raw.settings.salary, 0)
      },
      version: 1
    };
    return st;
  }

  function isValidOp(op) {
    return op && typeof op === "object" &&
      typeof op.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(op.date) &&
      Number.isFinite(op.amount) && op.amount !== 0 &&
      typeof op.category === "string";
  }

  function clampDay(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 1 || n > 31) return 25;
    return Math.floor(n);
  }

  function numOr(v, def) {
    const n = Number(v);
    return Number.isFinite(n) ? n : def;
  }

  function nextId(state) {
    let max = 0;
    for (const op of state.ops) {
      if (Number.isInteger(op.id) && op.id > max) max = op.id;
    }
    return max + 1;
  }

  function addOperation(state, { date, amount, category, note }) {
    const cleanDate = parseDateRu(date) || todayISO();
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt === 0) return state;
    const cat = CATEGORIES.includes(category) ? category : "Прочее";
    const op = {
      id: nextId(state),
      date: cleanDate,
      amount: Math.round(amt * 100) / 100,
      category: cat,
      note: String(note || "").slice(0, 120),
      source: "manual"
    };
    return { ...state, ops: [...state.ops, op] };
  }

  function addOperations(state, ops) {
    let s = state;
    for (const op of ops) {
      const { ops: list } = s;
      const id = nextId(s);
      s = { ...s, ops: [...list, { ...op, id }] };
    }
    return s;
  }

  function removeOperation(state, id) {
    return { ...state, ops: state.ops.filter(o => o.id !== id) };
  }

  function opsOfMonth(state, mk) {
    return state.ops.filter(o => monthKeyOf(o.date) === mk);
  }

  function monthStats(state, mk) {
    let expense = 0, income = 0;
    for (const o of state.ops) {
      if (monthKeyOf(o.date) !== mk) continue;
      if (o.amount > 0) income += o.amount;
      else expense += Math.abs(o.amount);
    }
    return {
      expense: round2(expense),
      income: round2(income),
      expenseOps: state.ops.filter(o => monthKeyOf(o.date) === mk && o.amount < 0).length,
      incomeOps: state.ops.filter(o => monthKeyOf(o.date) === mk && o.amount > 0).length
    };
  }

  function round2(n) { return Math.round(n * 100) / 100; }

  function sumByCategory(state, mk) {
    const map = {};
    for (const o of state.ops) {
      if (monthKeyOf(o.date) !== mk || o.amount >= 0) continue;
      const key = o.category;
      if (!map[key]) map[key] = { category: key, total: 0, count: 0 };
      map[key].total += Math.abs(o.amount);
      map[key].count++;
    }
    const list = Object.values(map).map(c => ({ ...c, total: round2(c.total) }));
    list.sort((a, b) => b.total - a.total);
    return list;
  }

  function topExpenses(state, mk, n) {
    const list = state.ops
      .filter(o => monthKeyOf(o.date) === mk && o.amount < 0)
      .map(o => ({ id: o.id, date: o.date, amount: Math.abs(o.amount), category: o.category, note: o.note }))
      .sort((a, b) => b.amount - a.amount);
    return list.slice(0, n);
  }

  const LEAK_CATEGORIES = ["Кафе и рестораны", "Развлечения", "Подписки", "Маркетплейсы"];

  function findLeaks(state, mk, { maxPerOp = 500, minCount = 3 } = {}) {
    const groups = {};
    for (const o of state.ops) {
      if (monthKeyOf(o.date) !== mk || o.amount >= 0) continue;
      if (!LEAK_CATEGORIES.includes(o.category)) continue;
      if (Math.abs(o.amount) > maxPerOp) continue;
      if (!groups[o.category]) groups[o.category] = { category: o.category, total: 0, count: 0 };
      groups[o.category].total += Math.abs(o.amount);
      groups[o.category].count++;
    }
    const list = Object.values(groups)
      .filter(g => g.count >= minCount)
      .map(g => ({ ...g, total: round2(g.total) }))
      .sort((a, b) => b.total - a.total);
    const total = round2(list.reduce((s, g) => s + g.total, 0));
    return { total, items: list };
  }

  // --- Бюджет ---

  function expensesSincePayday(state, payday, todayISOstr) {
    const today = todayISOstr || todayISO();
    const t = new Date(today + "T00:00:00");
    const year = t.getFullYear(), month = t.getMonth() + 1, day = t.getDate();
    let since;
    if (day >= payday) {
      since = year + "-" + String(month).padStart(2, "0") + "-" + String(payday).padStart(2, "0");
    } else {
      const prevMonth = month === 1 ? 12 : month - 1;
      const prevYear = month === 1 ? year - 1 : year;
      since = prevYear + "-" + String(prevMonth).padStart(2, "0") + "-" + String(payday).padStart(2, "0");
    }
    let sum = 0;
    for (const o of state.ops) {
      if (o.date >= since && o.date <= today && o.amount < 0) sum += Math.abs(o.amount);
    }
    return round2(sum);
  }

  function daysUntilPayday(payday, todayISOstr) {
    const today = todayISOstr || todayISO();
    const t = new Date(today + "T00:00:00");
    const year = t.getFullYear(), month = t.getMonth() + 1, day = t.getDate();
    if (day < payday) return payday - day;
    const dim = daysInMonth(year, month);
    return dim - day + payday;
  }

  function budgetInfo(state, todayISOstr) {
    const { payday, salary } = state.settings;
    if (!salary || salary <= 0) return null;
    const today = todayISOstr || todayISO();
    const spent = expensesSincePayday(state, payday, today);
    const daysLeft = daysUntilPayday(payday, today);
    const moneyLeft = round2(salary - spent);
    const dailyLimit = round2(moneyLeft / Math.max(daysLeft, 1));
    const spentPct = salary > 0 ? Math.min(100, Math.round((spent / salary) * 100)) : 0;
    return {
      payday, salary, spent, daysLeft,
      moneyLeft: round2(Math.max(moneyLeft, -salary * 100)),
      dailyLimit: round2(Math.max(dailyLimit, -salary * 100)),
      spentPct
    };
  }

  // --- Категоризация по описанию ---

  const KEYWORD_RULES = [
    ["Продукты", ["пятерочка", "пятёрочка", "перекресток", "перекрёсток", "магнит", "лента", "дикси", "вкусвилл", "ашан", "окей", "spar", "globus", "metro", "супермаркет", "продукт", "магазин", "евроспар", "чижик", "светофор", "верный", "billa"]],
    ["Кафе и рестораны", ["mcdonald", "вкусно", "kfc", "rostic", "burger", "бургер", "додо", "суши", "sushi", "coffee", "кофе", "ресторан", "кафе", "пицца", "pizza", "деливери", "delivery", "самокат", "я.еда", "еда", "столовая", "шаурма", "чайхона"]],
    ["Маркетплейсы", ["ozon", "wildberries", "яндекс маркет", "yandex market", "мегамаркет", "сбермегамаркет", "kazanexpress", "алиэкспресс", "aliexpress", "вб ", "wb ", "беру", "купер"]],
    ["Транспорт", ["яндекс такси", "яндекс.го", "yandex taxi", "такси", "uber", "ситимобил", "газпромнефть", "лукойл", "роснефть", "азс", "заправка", "метрополитен", "метро спб", "тройка", "автобус", "электричка", "ржд", "поезд", "парковка", "каршеринг", "делимобиль", "белка", "энергия топлива", "tank"]],
    ["ЖКХ", ["жкх", "квартплата", "тсж", "водоканал", "энергосбыт", "теплосеть", "управляющая компания", "газпром межрегионгаз", "вывоз мусора", "электроснабжение", "жку", "капремонт"]],
    ["Связь и интернет", ["мтс", "билайн", "мегафон", "теле2", "tele2", "ростелеком", "интернет", "yota", "йота", "связь", "дом.ру", "домру", "ттк", "сим-карта"]],
    ["Здоровье и аптеки", ["аптека", "аптеки", "горздрав", "ригла", "медицина", "клиника", "стоматолог", "поликлиника", "здоровье", "фарм", "лаб", "анализ", "фитнес", "спортзал", "apteka", "ozon fresh", "eapteka"]],
    ["Одежда", ["одежда", "обувь", "hm ", "zara", "uniqlo", "ostin", "gloria", "sportmaster", "спортмастер", "adidas", "nike", "одеж", "платье", "sneaker"]],
    ["Дом и быт", ["дом", "ремонт", "строительный", "leroy", "леруа", "obi", "петрович", "мебель", "хозяйственный", "бытовая техника", "мвидео", "эльдорадо", "dns", "ситилинк", "фикспрайс", "fix price", "детский мир", "зоомагазин", "четыре лапы"]],
    ["Развлечения", ["steam", "стим", "playstation", "ps store", "xbox", "кино", "театр", "ivi", "иви", "кинопоиск", "okko", "окко", "wink", "винк", "youtube", "ютуб", "spotify", "яндекс музыка", "музыка", "нетфликс", "netflix", "игры", "боулинг", "квест", "концерт", "книжный", "читай", "литрес"]],
    ["Подписки", ["подписка", "subscription", "автоплатеж", "автоплатёж", "абонемент", "месячная оплата", "списание по договору"]],
    ["Переводы", ["перевод", "сбп", "на карту", "отправителю", "получателю", "перевод на карту", "перевод с карты"]],
    ["Доход", ["зарплата", "заработная плата", "стипендия", "пособие", "проценты", "кэшбэк", "кешбэк", "возврат", "начисление", "пополнение", "процент на остаток", "вклад", "дивиденды"]]
  ];

  function categorizeByText(text) {
    const t = String(text || "").toLowerCase();
    if (!t.trim()) return "Прочее";
    for (const [cat, words] of KEYWORD_RULES) {
      for (const w of words) {
        if (t.includes(w)) return cat;
      }
    }
    return "Прочее";
  }

  // --- Маппинг категорий банков ---

  const BANK_CATEGORY_MAP = [
    ["Продукты", ["супермаркет", "продукт", "магазин", "магазины у дома", "еда", "grocer", "супермаркеты"]],
    ["Кафе и рестораны", ["фастфуд", "ресторан", "кафе", "доставка еды", "fast food", "кофейн"]],
    ["Маркетплейсы", ["маркетплейс", "онлайн-покупки", "интернет-магазин", "e-commerce"]],
    ["Транспорт", ["транспорт", "такси", "авто", "автоуслуги", "гсм", "топливо", "парковк", "метро", "общественный транспорт"]],
    ["ЖКХ", ["жкх", "коммунальн", "жилищн", "квартплата"]],
    ["Связь и интернет", ["связь", "телеком", "интернет", "мобильная связь", "телефон"]],
    ["Здоровье и аптеки", ["аптек", "медицин", "здоровье", "лекарств", "врач", "клиник"]],
    ["Одежда", ["одежда", "обувь", "аксессуар"]],
    ["Дом и быт", ["дом", "ремонт", "бытов", "мебель", "строительн", "хозяйственн", "дети", "детск", "зоотовар", "питомц"]],
    ["Развлечения", ["развлечен", "кино", "театр", "игры", "музыка", "книг", "хобби", "спорт"]],
    ["Подписки", ["подписк"]],
    ["Переводы", ["перевод", "переводы"]],
    ["Доход", ["пополнен", "зарплат", "доход", "начислен", "процент", "кэшбэк", "стипенди", "пособи"]]
  ];

  function mapBankCategory(bankCat) {
    const t = String(bankCat || "").toLowerCase();
    for (const [cat, words] of BANK_CATEGORY_MAP) {
      for (const w of words) {
        if (t.includes(w)) return cat;
      }
    }
    return null; // не опознали → категоризируем по описанию
  }

  // --- CSV ---

  function splitLine(line, delim) {
    const out = [];
    let cur = "", inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === delim && !inQ) {
        out.push(cur); cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out.map(s => s.trim());
  }

  function pickDelimiter(firstLine) {
    const semi = (firstLine.match(/;/g) || []).length;
    const comma = (firstLine.match(/,/g) || []).length;
    return semi >= comma ? ";" : ",";
  }

  function findCol(header, names) {
    const h = header.map(x => String(x).toLowerCase());
    for (const name of names) {
      const idx = h.indexOf(name);
      if (idx >= 0) return idx;
    }
    return -1;
  }

  function parseCsv(text) {
    if (typeof text !== "string" || !text.trim()) {
      return { error: "Файл пустой." };
    }
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (lines.length < 2) {
      return { error: "В файле нет строк с операциями." };
    }
    const delim = pickDelimiter(lines[0]);
    const header = splitLine(lines[0], delim).map(h => String(h).replace(/"/g, ""));
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const cells = splitLine(lines[i], delim);
      if (cells.length > header.length) {
        // склейка лишних колонок (запятая внутри описания)
        const extra = cells.splice(header.length - 1);
        cells.push(extra.join(","));
      }
      rows.push(cells);
    }

    const h = header.join(";").toLowerCase();
    let format, ops;
    if (h.includes("сумма операции") && h.includes("mcc")) {
      format = "Т-Банк";
      ops = parseTBank(header, rows);
    } else if (h.includes("списание") && h.includes("зачисление")) {
      format = "Сбербанк";
      ops = parseSber(header, rows);
    } else if (findCol(header, ["дата"]) >= 0 && findCol(header, ["сумма"]) >= 0) {
      format = "Универсальный";
      ops = parseGeneric(header, rows);
    } else {
      return { error: "Формат выписки не распознан. Поддерживаются CSV Т-Банка и Сбербанка." };
    }

    const skipped = rows.length - ops.length;
    return { format, ops, skipped };
  }

  function makeOp(dateISO, amount, category, note, source) {
    const d = parseDateRu(dateISO);
    const amt = parseMoney(String(amount == null ? "" : amount));
    if (!d || amt == null || amt === 0) return null;
    let cat = category && category.trim() ? mapBankCategory(category) : null;
    if (!cat) cat = categorizeByText((category || "") + " " + (note || ""));
    const positive = amt > 0;
    if (positive && cat === "Прочее") cat = "Доход";
    return {
      date: d,
      amount: Math.round(amt * 100) / 100,
      category: cat,
      note: String(note || "").slice(0, 120),
      source: "csv"
    };
  }

  function parseTBank(header, rows) {
    const cDate = findCol(header, ["дата операции", "дата платежа", "дата"]);
    const cSum = findCol(header, ["сумма операции", "сумма платежа", "сумма"]);
    const cCat = findCol(header, ["категория"]);
    const cDesc = findCol(header, ["описание", "наименование", "операция"]);
    if (cDate < 0 || cSum < 0) return [];
    const ops = [];
    for (const r of rows) {
      const op = makeOp(r[cDate], r[cSum], cCat >= 0 ? r[cCat] : "", cDesc >= 0 ? r[cDesc] : "");
      if (op) ops.push(op);
    }
    return ops;
  }

  function parseSber(header, rows) {
    const cDate = findCol(header, ["дата операции", "дата обработки", "дата"]);
    const cOut = findCol(header, ["списание", "расход"]);
    const cIn = findCol(header, ["зачисление", "приход"]);
    const cCat = findCol(header, ["категория"]);
    const cDesc = findCol(header, ["описание", "операция", "наименование"]);
    if (cDate < 0 || (cOut < 0 && cIn < 0)) return [];
    const ops = [];
    for (const r of rows) {
      let amount = 0;
      if (cOut >= 0 && r[cOut] && parseMoney(r[cOut])) amount = -Math.abs(parseMoney(r[cOut]));
      else if (cIn >= 0 && r[cIn] && parseMoney(r[cIn])) amount = Math.abs(parseMoney(r[cIn]));
      if (amount === 0) continue;
      const op = makeOp(r[cDate], String(amount), cCat >= 0 ? r[cCat] : "", cDesc >= 0 ? r[cDesc] : "");
      if (op) ops.push(op);
    }
    return ops;
  }

  function parseGeneric(header, rows) {
    const cDate = findCol(header, ["дата", "дата операции"]);
    const cSum = findCol(header, ["сумма", "сумма операции"]);
    const cCat = findCol(header, ["категория"]);
    const cDesc = findCol(header, ["описание", "наименование", "операция"]);
    if (cDate < 0 || cSum < 0) return [];
    const ops = [];
    for (const r of rows) {
      const op = makeOp(r[cDate], r[cSum], cCat >= 0 ? r[cCat] : "", cDesc >= 0 ? r[cDesc] : "");
      if (op) ops.push(op);
    }
    return ops;
  }

  // --- Экспорт ---

  function exportJson(state) {
    return JSON.stringify(state, null, 2);
  }

  function importJson(text) {
    try {
      const data = JSON.parse(text);
      const st = normalizeState(data);
      if (!st.ops.length && (!data || !Array.isArray(data.ops))) {
        return { error: "В файле нет операций." };
      }
      return { state: st };
    } catch (e) {
      return { error: "Файл повреждён или это не копия данных." };
    }
  }

  return {
    STORAGE_KEY, CATEGORIES,
    todayISO, monthKeyOf, daysInMonth, parseMoney, parseDateRu, formatMoney,
    clampDay,
    emptyState, normalizeState, isValidOp, addOperation, addOperations,
    removeOperation, opsOfMonth, monthStats, sumByCategory, topExpenses,
    findLeaks, expensesSincePayday, daysUntilPayday, budgetInfo,
    categorizeByText, mapBankCategory, parseCsv, exportJson, importJson
  };
})();

// Экспорт для тестов (браузер): MC доступен как глобальная переменная.
if (typeof module !== "undefined" && module.exports) module.exports = MC;
