/* app.js — UI «Деньги под контролем». Работает поверх core.js (MC). */

"use strict";

(function () {

  // --- Состояние ---

  let state;
  try {
    state = MC.normalizeState(JSON.parse(localStorage.getItem(MC.STORAGE_KEY)));
  } catch (e) {
    state = MC.emptyState();
  }

  function saveState() {
    localStorage.setItem(MC.STORAGE_KEY, JSON.stringify(state));
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // --- Утилиты ---

  const $ = (id) => document.getElementById(id);

  function currentMonth(monthInputId) {
    const el = $(monthInputId);
    if (el && el.value) return el.value;
    return MC.todayISO().slice(0, 7);
  }

  function monthLabel(mk) {
    const [y, m] = mk.split("-");
    const names = ["январь", "февраль", "март", "апрель", "май", "июнь",
      "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
    return names[Number(m) - 1] + " " + y;
  }

  // --- Вкладки ---

  function initTabs() {
    document.querySelectorAll(".tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
        document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
        btn.classList.add("active");
        $("tab-" + btn.dataset.tab).classList.add("active");
      });
    });
  }

  // --- Рендер ---

  function renderAll() {
    renderDashboard();
    renderCategorySelect();
    renderOps();
    renderAnalysis();
    renderBudget();
    renderSettingsForm();
  }

  function renderDashboard() {
    const mk = currentMonth("ops-month");
    const stats = MC.monthStats(state, mk);
    $("dash-expense").textContent = MC.formatMoney(stats.expense);
    $("dash-expense-ops").textContent = stats.expenseOps + " операций";
    $("dash-income").textContent = MC.formatMoney(stats.income);
    $("dash-income-ops").textContent = stats.incomeOps + " операций";

    const budget = MC.budgetInfo(state);
    if (budget && budget.moneyLeft > 0) {
      $("dash-payday").textContent = "через " + budget.daysLeft + " дн.";
      $("dash-payday-sub").textContent = "осталось " + MC.formatMoney(budget.moneyLeft);
      $("dash-daily").textContent = MC.formatMoney(budget.dailyLimit);
      $("dash-daily-sub").textContent = "можно тратить в день";
    } else if (budget) {
      $("dash-payday").textContent = "через " + budget.daysLeft + " дн.";
      $("dash-payday-sub").textContent = "перерасход " + MC.formatMoney(Math.abs(budget.moneyLeft));
      $("dash-daily").textContent = "0 ₽";
      $("dash-daily-sub").textContent = "бюджет исчерпан";
    } else {
      $("dash-payday").textContent = "—";
      $("dash-payday-sub").textContent = "укажите зарплату в «Бюджет»";
      $("dash-daily").textContent = "—";
      $("dash-daily-sub").textContent = "укажите зарплату в «Бюджет»";
    }
  }

  function renderCategorySelect() {
    const sel = $("op-category");
    sel.innerHTML = "";
    for (const cat of MC.CATEGORIES) {
      if (cat === "Доход") continue;
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      sel.appendChild(opt);
    }
  }

  let selectedOpId = null;

  function renderOps() {
    const mk = currentMonth("ops-month");
    const list = MC.opsOfMonth(state, mk).slice().sort((a, b) => b.date.localeCompare(a.date));
    const tbody = $("ops-tbody");
    tbody.innerHTML = "";
    $("ops-empty").style.display = list.length ? "none" : "block";
    $("ops-table").style.display = list.length ? "" : "none";
    for (const op of list) {
      const tr = document.createElement("tr");
      if (op.id === selectedOpId) tr.classList.add("selected");
      const isIncome = op.amount > 0;
      tr.innerHTML =
        "<td><input type='radio' name='op-select' " + (op.id === selectedOpId ? "checked" : "") + "></td>" +
        "<td>" + escapeHtml(op.date.split("-").reverse().join(".")) + "</td>" +
        "<td>" + escapeHtml(op.category) + "</td>" +
        "<td class='hint'>" + escapeHtml(op.note) + "</td>" +
        "<td class='num " + (isIncome ? "income-amount" : "expense-amount") + "'>" +
        (isIncome ? "+" : "−") + escapeHtml(MC.formatMoney(Math.abs(op.amount))) + "</td>";
      tr.querySelector("input").addEventListener("change", () => {
        selectedOpId = op.id;
        renderOps();
      });
      tbody.appendChild(tr);
    }
  }

  function renderAnalysis() {
    const mk = currentMonth("analysis-month");
    const byCat = MC.sumByCategory(state, mk);
    const totalExpense = byCat.reduce((s, c) => s + c.total, 0);

    const tbody = $("cat-tbody");
    tbody.innerHTML = "";
    if (!byCat.length) {
      $("cat-tbody").innerHTML = "<tr><td colspan='3' class='hint'>Нет данных за этот месяц</td></tr>";
    }
    for (const c of byCat) {
      const pct = totalExpense > 0 ? Math.round((c.total / totalExpense) * 100) : 0;
      const tr = document.createElement("tr");
      tr.innerHTML =
        "<td>" + escapeHtml(c.category) + "</td>" +
        "<td class='num'>" + escapeHtml(MC.formatMoney(c.total)) + "</td>" +
        "<td class='num'>" + pct + "%</td>";
      tbody.appendChild(tr);
    }
    drawChart(byCat, totalExpense);

    // Топ трат
    const top = MC.topExpenses(state, mk, 5);
    const topList = $("top-list");
    topList.innerHTML = "";
    if (!top.length) {
      topList.innerHTML = "<li class='hint'>Нет данных</li>";
    }
    for (const t of top) {
      const li = document.createElement("li");
      li.textContent = MC.formatMoney(t.amount) + " — " + t.category +
        (t.note ? " (" + t.note + ")" : "") + ", " + t.date.split("-").reverse().join(".");
      topList.appendChild(li);
    }

    // Утечки
    const leaks = MC.findLeaks(state, mk);
    const box = $("leaks-box");
    if (leaks.total <= 0) {
      box.innerHTML = "<p class='success-text'>Утечек не найдено — так держать!</p>";
    } else {
      let html = "<p>Итого <b>" + escapeHtml(MC.formatMoney(leaks.total)) + "</b> ушло на мелкие траты:</p><ul class='plain-list'>";
      for (const g of leaks.items) {
        html += "<li>" + escapeHtml(g.category) + ": <b>" + escapeHtml(MC.formatMoney(g.total)) +
          "</b> (" + g.count + " покупок)</li>";
      }
      html += "</ul>";
      box.innerHTML = html;
    }
  }

  function drawChart(byCat, totalExpense) {
    const canvas = $("chart");
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const top = byCat.slice(0, 8);
    if (!top.length || totalExpense <= 0) {
      ctx.fillStyle = "#6b7280";
      ctx.font = "14px system-ui, sans-serif";
      ctx.fillText("Нет данных — добавьте операции", 20, h / 2);
      return;
    }
    const palette = ["#2f6fed", "#1d9e5a", "#d64545", "#e8a33d", "#8e5cd6",
      "#3aa8c1", "#d6608a", "#7d8ba1"];
    const padLeft = 140, padBottom = 30, padTop = 10;
    const chartW = w - padLeft - 10, chartH = h - padBottom - padTop;
    const maxV = top[0].total;
    const barW = Math.min(46, chartW / top.length * 0.7);
    const gap = (chartW - barW * top.length) / (top.length + 1);
    top.forEach((c, i) => {
      const bh = maxV > 0 ? (c.total / maxV) * chartH : 0;
      const x = padLeft + gap + i * (barW + gap);
      const y = padTop + chartH - bh;
      ctx.fillStyle = palette[i % palette.length];
      ctx.fillRect(x, y, barW, bh);
      ctx.fillStyle = "#1c2333";
      ctx.font = "12px system-ui, sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      const label = c.category.length > 16 ? c.category.slice(0, 15) + "…" : c.category;
      ctx.fillText(label, padLeft - 8, y + Math.min(bh, 40) / 2);
      ctx.textAlign = "center";
      ctx.fillStyle = "#6b7280";
      const pct = Math.round((c.total / totalExpense) * 100);
      ctx.fillText(pct + "%", x + barW / 2, y - 8);
    });
    ctx.textAlign = "left";
  }

  function renderBudget() {
    const budget = MC.budgetInfo(state);
    const box = $("budget-status");
    if (!budget || budget.salary <= 0) {
      box.innerHTML = "<p class='hint'>Укажите зарплату и день выплаты — и увидите, сколько осталось до зарплаты.</p>";
      return;
    }
    const over = budget.moneyLeft < 0;
    const html =
      "<p>Зарплата: <b>" + escapeHtml(MC.formatMoney(budget.salary)) + "</b> · выплата " +
      budget.payday + "-го числа</p>" +
      "<p>С зарплаты уже потрачено: <b>" + escapeHtml(MC.formatMoney(budget.spent)) +
      "</b> (" + budget.spentPct + "%)</p>" +
      "<div class='progress'><div class='" + (over ? "over" : "") + "' style='width:" +
      budget.spentPct + "%'></div></div>" +
      "<p>До зарплаты: <b>" + budget.daysLeft + " дн.</b> · остаток: <b class='" +
      (over ? "error-text" : "success-text") + "'>" +
      escapeHtml(MC.formatMoney(budget.moneyLeft)) + "</b></p>" +
      "<p>Можно тратить в день: <b>" + escapeHtml(MC.formatMoney(Math.max(budget.dailyLimit, 0))) +
      "</b>" + (over ? " — вы уже в перерасходе" : "") + "</p>";
    box.innerHTML = html;
  }

  function renderSettingsForm() {
    $("set-salary").value = state.settings.salary || "";
    $("set-payday").value = state.settings.payday;
  }

  // --- События ---

  function initEvents() {
    // Добавление операции
    $("op-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const type = document.querySelector('input[name="op-type"]:checked').value;
      const amount = Number($("op-amount").value);
      if (!Number.isFinite(amount) || amount <= 0) return;
      state = MC.addOperation(state, {
        date: $("op-date").value,
        amount: type === "income" ? Math.abs(amount) : -Math.abs(amount),
        category: $("op-category").value,
        note: $("op-note").value
      });
      saveState();
      $("op-amount").value = "";
      $("op-note").value = "";
      renderAll();
    });

    $("op-date").value = MC.todayISO();

    // Месяц в операциях и анализе
    $("ops-month").value = MC.todayISO().slice(0, 7);
    $("analysis-month").value = MC.todayISO().slice(0, 7);
    $("ops-month").addEventListener("change", () => { renderDashboard(); renderOps(); });
    $("analysis-month").addEventListener("change", renderAnalysis);

    // Удаление выбранной операции
    $("btn-delete-op").addEventListener("click", () => {
      if (selectedOpId == null) return;
      if (!confirm("Удалить выбранную операцию?")) return;
      state = MC.removeOperation(state, selectedOpId);
      selectedOpId = null;
      saveState();
      renderAll();
    });

    // Импорт CSV
    const fileInput = $("csv-file");
    fileInput.addEventListener("change", () => {
      if (fileInput.files.length) handleFile(fileInput.files[0]);
      fileInput.value = "";
    });
    const drop = $("drop-zone");
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("dragover"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("dragover"));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("dragover");
      if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
    });

    // Настройки бюджета
    $("settings-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const salary = Number($("set-salary").value) || 0;
      const payday = Number($("set-payday").value);
      state = {
        ...state,
        settings: {
          salary: Math.max(salary, 0),
          payday: MC.clampDay(payday)
        }
      };
      saveState();
      renderAll();
      $("budget-status").innerHTML = "<p class='success-text'>Сохранено.</p>";
    });

    // Данные
    $("btn-export").addEventListener("click", () => {
      const blob = new Blob([MC.exportJson(state)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "money-control-backup-" + MC.todayISO() + ".json";
      a.click();
      URL.revokeObjectURL(a.href);
    });

    $("json-file").addEventListener("change", () => {
      const f = $("json-file").files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        const res = MC.importJson(reader.result);
        if (res.error) {
          alert(res.error);
        } else {
          if (!confirm("Заменить текущие данные данными из файла?")) return;
          state = res.state;
          saveState();
          renderAll();
          alert("Данные загружены: " + state.ops.length + " операций.");
        }
      };
      reader.readAsText(f);
      $("json-file").value = "";
    });

    $("btn-reset").addEventListener("click", () => {
      if (!confirm("Удалить ВСЕ данные безвозвратно? Сначала скачайте копию.")) return;
      state = MC.emptyState();
      saveState();
      selectedOpId = null;
      renderAll();
    });
  }

  function handleFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const res = MC.parseCsv(reader.result);
      const box = $("import-result");
      if (res.error) {
        box.innerHTML = "<p class='error-text'>Ошибка: " + escapeHtml(res.error) + "</p>";
        return;
      }
      if (!res.ops.length) {
        box.innerHTML = "<p class='error-text'>В файле не найдено ни одной операции.</p>";
        return;
      }
      state = MC.addOperations(state, res.ops);
      saveState();
      renderAll();
      box.innerHTML = "<p class='success-text'>Импортировано " + res.ops.length +
        " операций (" + escapeHtml(res.format) + ")" +
        (res.skipped ? ", пропущено " + res.skipped : "") +
        ". Проверьте вкладку «Операции».</p>";
    };
    reader.readAsText(file);
  }

  // --- Старт ---

  initTabs();
  initEvents();
  renderAll();

  // Самотест интерфейса: открыть index.html?ui-test
  if (location.search.indexOf("ui-test") >= 0) {
    const s = document.createElement("script");
    s.src = "tests/ui-test.js";
    s.onerror = () => { document.title = "UIFAIL: ui-test.js не загрузился"; };
    document.body.appendChild(s);
  }

})();
