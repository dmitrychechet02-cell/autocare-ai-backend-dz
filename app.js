(() => {
  const TOKEN_KEY = 'autoritm-api-token';
  const $ = selector => document.querySelector(selector);
  const number = value => new Intl.NumberFormat('ru-RU').format(Number(value));
  const money = value => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 }).format(Number(value));
  const today = () => new Date().toLocaleDateString('sv-SE');
  const formatDate = value => new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${value}T00:00:00`));
  const isNonNegativeNumber = value => value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;

  let state = { car: null, tasks: [], expenses: [], user: null };
  let token = localStorage.getItem(TOKEN_KEY);
  let pendingDeletion = null;
  let deletionTrigger = null;
  let pendingCompletion = null;
  let completionTrigger = null;

  function announce(message) {
    const status = $('#app-status');
    status.textContent = message;
    status.hidden = false;
  }

  function showAlert(message) {
    const alert = $('#app-alert');
    alert.textContent = message;
    alert.hidden = false;
  }

  function clearAlert() {
    $('#app-alert').hidden = true;
    $('#app-alert').textContent = '';
  }

  function setIcon(element, name) {
    element.replaceChildren();
    const icon = document.createElement('i');
    icon.dataset.lucide = name;
    icon.setAttribute('aria-hidden', 'true');
    element.append(icon);
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons({ attrs: { 'aria-hidden': 'true' } });
    }
  }

  function startMotion() {
    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || !window.gsap) return;
    window.gsap.from('.intro > *, .auth-card', { opacity: 0, y: 12, duration: 0.45, stagger: 0.08, ease: 'power2.out' });
  }

  async function api(path, { method = 'GET', body } = {}) {
    const response = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const content = response.status === 204 ? null : await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && token) setSession(null);
      throw new Error(content.error || 'Сервис временно недоступен. Повторите попытку.');
    }
    return content;
  }

  function setSession(nextToken, user = null) {
    token = nextToken;
    state.user = user;
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    const authenticated = Boolean(token);
    $('#auth-card').hidden = authenticated;
    document.querySelectorAll('[data-auth-required]').forEach(element => { element.hidden = !authenticated; });
    $('#logout').hidden = !authenticated;
    $('#account-label').textContent = authenticated && user ? `Вход: ${user.email}` : 'Защищённое хранение';
    if (!authenticated) {
      state = { car: null, tasks: [], expenses: [], user: null };
      render();
    }
  }

  async function loadDashboard() {
    const dashboard = await api('/dashboard');
    state = { ...state, ...dashboard };
    const carForm = $('#car-form');
    carForm.reset();
    if (state.car) Object.entries(state.car).forEach(([key, value]) => {
      const field = carForm.elements.namedItem(key);
      if (field && value !== null) field.value = value;
    });
    render();
  }

  function text(tag, value, className) {
    const element = document.createElement(tag);
    element.textContent = value;
    if (className) element.className = className;
    return element;
  }

  function clearErrors(form) {
    form.querySelectorAll('[aria-invalid="true"]').forEach(input => input.removeAttribute('aria-invalid'));
    form.querySelectorAll('[data-error-for]').forEach(error => { error.textContent = ''; });
  }

  function showFieldError(form, errorKey, fieldNames, message) {
    const target = form.querySelector(`[data-error-for="${errorKey}"]`);
    if (target) target.textContent = message;
    fieldNames.forEach(name => {
      const field = form.elements.namedItem(name);
      if (field) field.setAttribute('aria-invalid', 'true');
    });
  }

  function focusFirstInvalid(form, fields) {
    const first = fields.find(name => form.elements.namedItem(name));
    if (first) form.elements.namedItem(first).focus();
  }

  function taskStatus(task) {
    const carMileage = state.car && isNonNegativeNumber(state.car.mileage) ? Number(state.car.mileage) : null;
    const hasMileage = task.dueMileage !== null && task.dueMileage !== undefined;
    const dueByMileage = hasMileage && carMileage !== null && Number(task.dueMileage) <= carMileage;
    const dueByDate = Boolean(task.dueDate) && task.dueDate <= today();
    const isDue = dueByMileage || dueByDate;
    const details = [];
    if (task.dueDate) details.push(dueByDate ? `Срок наступил по дате: ${formatDate(task.dueDate)}` : `До ${formatDate(task.dueDate)}`);
    if (hasMileage) {
      const remaining = carMileage === null ? null : Number(task.dueMileage) - carMileage;
      details.push(remaining === null ? `При ${number(task.dueMileage)} км` : remaining <= 0 ? `Срок наступил по пробегу: порог ${number(task.dueMileage)} км` : `Через ${number(remaining)} км`);
    }
    let dueTitle = '';
    if (dueByDate && dueByMileage) dueTitle = 'Срок наступил по дате и пробегу';
    else if (dueByDate) dueTitle = 'Срок наступил по дате';
    else if (dueByMileage) dueTitle = 'Срок наступил по пробегу';
    const dateDistance = task.dueDate ? Math.max(0, Math.ceil((new Date(`${task.dueDate}T00:00:00`) - new Date(`${today()}T00:00:00`)) / 86400000)) * 1000 : Infinity;
    const mileageDistance = hasMileage && carMileage !== null ? Math.max(0, Number(task.dueMileage) - carMileage) : Infinity;
    return { isDue, dueTitle, details: details.join(' · '), order: isDue ? -1 : Math.min(dateDistance, mileageDistance) };
  }

  function renderControl() {
    const card = $('#control');
    const icon = $('#control-icon');
    const kicker = $('#control-kicker');
    const title = $('#control-title');
    const message = $('#control-message');
    const action = $('#control-action');
    card.classList.remove('is-due');
    if (!state.car) {
      setIcon(icon, 'calendar-clock');
      kicker.textContent = 'КОНТРОЛЬ ОБСЛУЖИВАНИЯ';
      title.textContent = 'Добавьте автомобиль';
      message.textContent = 'Укажите марку, модель, год и текущий пробег, чтобы вести историю и планировать обслуживание.';
      action.textContent = 'Открыть паспорт автомобиля';
      action.href = '#vehicle';
      action.dataset.focusTarget = 'car-make';
      return;
    }
    if (!state.tasks.length) {
      setIcon(icon, 'calendar-clock');
      kicker.textContent = 'КОНТРОЛЬ ОБСЛУЖИВАНИЯ';
      title.textContent = 'Пока нет запланированных работ';
      message.textContent = 'Добавьте первую работу и срок по дате, пробегу или обоим критериям.';
      action.textContent = 'Добавить в план';
      action.href = '#maintenance';
      action.dataset.focusTarget = 'task-title';
      return;
    }
    const next = [...state.tasks].map(task => ({ task, status: taskStatus(task) })).sort((a, b) => a.status.order - b.status.order)[0];
    if (next.status.isDue) {
      card.classList.add('is-due');
      setIcon(icon, 'triangle-alert');
      kicker.textContent = 'ТРЕБУЕТ ВНИМАНИЯ';
      title.textContent = next.status.dueTitle;
      message.textContent = `${next.task.title}. ${next.status.details}.`;
      action.textContent = 'Записать выполненную работу';
      action.href = '#maintenance';
      action.dataset.focusTarget = `complete-${next.task.id}`;
      return;
    }
    setIcon(icon, 'calendar-clock');
    kicker.textContent = 'БЛИЖАЙШАЯ РАБОТА';
    title.textContent = next.task.title;
    message.textContent = `${next.status.details}. Срок задан вами — сверяйте интервалы с руководством автомобиля.`;
    action.textContent = 'Добавить в план';
    action.href = '#maintenance';
    action.dataset.focusTarget = 'task-title';
  }

  function openDelete(type, entry, trigger) {
    pendingDeletion = { type, entry };
    deletionTrigger = trigger;
    const dialog = $('#delete-dialog');
    $('#delete-title').textContent = type === 'tasks' ? 'Удалить работу из плана?' : 'Удалить запись?';
    $('#delete-message').textContent = `«${entry.title}» будет удалена без возможности восстановления.`;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else if (window.confirm(`Удалить «${entry.title}»?`)) confirmDeletion();
  }

  function openComplete(entry, trigger) {
    pendingCompletion = entry;
    completionTrigger = trigger;
    const form = $('#complete-form');
    form.reset();
    $('#complete-title').textContent = `Завершить: ${entry.title}`;
    $('#complete-message').textContent = 'Расход будет добавлен в историю, а задача исчезнет из плана.';
    form.elements.date.value = today();
    if (state.car) form.elements.mileage.value = state.car.mileage;
    const dialog = $('#complete-dialog');
    if (typeof dialog.showModal === 'function') dialog.showModal();
  }

  function renderItem(container, entry, type, detail, isDue = false) {
    const row = document.createElement('div');
    row.className = `item${isDue ? ' is-due' : ''}`;
    const content = document.createElement('div');
    content.className = 'item-main';
    const title = document.createElement('div');
    title.className = 'item-title';
    if (isDue) title.append(text('span', '⚠', 'status-mark'));
    title.append(text('strong', entry.title));
    content.append(title, text('small', detail));
    const actions = document.createElement('div');
    actions.className = 'item-actions';
    if (type === 'tasks') {
      const complete = text('button', 'Выполнить', 'button-secondary');
      complete.type = 'button';
      complete.id = `complete-${entry.id}`;
      complete.addEventListener('click', () => openComplete(entry, complete));
      actions.append(complete);
    }
    const remove = text('button', 'Удалить', 'item-delete');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Удалить: ${entry.title}`);
    remove.addEventListener('click', () => openDelete(type, entry, remove));
    actions.append(remove);
    row.append(content, actions);
    container.append(row);
  }

  function renderTasks() {
    const tasks = $('#tasks');
    tasks.replaceChildren();
    if (!state.tasks.length) return tasks.append(text('p', 'Пока нет запланированных работ. Добавьте первую работу и срок.', 'empty-state'));
    [...state.tasks].map(task => ({ task, status: taskStatus(task) })).sort((a, b) => a.status.order - b.status.order)
      .forEach(({ task, status }) => renderItem(tasks, task, 'tasks', status.details, status.isDue));
  }

  function renderExpenses() {
    const expenses = $('#expenses');
    expenses.replaceChildren();
    if (!state.expenses.length) expenses.append(text('p', 'История пока пуста. После выполненной работы добавьте запись — она появится здесь.', 'empty-state'));
    state.expenses.forEach(entry => {
      const detail = `${money(entry.amount)} · ${formatDate(entry.date)}${entry.mileage !== null && entry.mileage !== undefined ? ` · ${number(entry.mileage)} км` : ''}`;
      renderItem(expenses, entry, 'expenses', detail);
    });
    $('#total').textContent = money(state.expenses.reduce((sum, entry) => sum + Number(entry.amount), 0));
  }

  function renderVehicle() {
    const summary = $('#vehicle-summary');
    if (!state.car) { summary.hidden = true; summary.textContent = ''; return; }
    const { make, model, year, mileage, modification, region } = state.car;
    summary.textContent = `Сохранено: ${make} ${model}, ${year} · ${number(mileage)} км${modification ? ` · ${modification}` : ''}${region ? ` · ${region}` : ''}`;
    summary.hidden = false;
  }

  function render() {
    if (!token) return;
    renderControl();
    renderVehicle();
    renderTasks();
    renderExpenses();
    refreshIcons();
  }

  function validateCar(form, data) {
    clearErrors(form);
    const invalid = [];
    const currentYear = new Date().getFullYear() + 1;
    if (!data.make) { showFieldError(form, 'make', ['make'], 'Укажите марку автомобиля.'); invalid.push('make'); }
    if (!data.model) { showFieldError(form, 'model', ['model'], 'Укажите модель автомобиля.'); invalid.push('model'); }
    if (!Number.isInteger(Number(data.year)) || Number(data.year) < 1950 || Number(data.year) > currentYear) { showFieldError(form, 'year', ['year'], `Укажите год от 1950 до ${currentYear}.`); invalid.push('year'); }
    if (!isNonNegativeNumber(data.mileage)) { showFieldError(form, 'mileage', ['mileage'], 'Укажите текущий пробег без отрицательного значения.'); invalid.push('mileage'); }
    if (invalid.length) focusFirstInvalid(form, invalid);
    return !invalid.length;
  }

  function validateTask(form, data) {
    clearErrors(form);
    const invalid = [];
    if (!data.title) { showFieldError(form, 'title', ['title'], 'Укажите работу.'); invalid.push('title'); }
    const badMileage = data.dueMileage !== '' && !isNonNegativeNumber(data.dueMileage);
    if ((data.dueMileage === '' && !data.dueDate) || badMileage) {
      showFieldError(form, 'due', ['dueMileage', 'dueDate'], badMileage ? 'Укажите пробег без отрицательного значения.' : 'Укажите дату, пробег или оба срока.');
      invalid.push('dueMileage');
    }
    if (invalid.length) focusFirstInvalid(form, invalid);
    return !invalid.length;
  }

  function validateExpense(form, data) {
    clearErrors(form);
    const invalid = [];
    if (!data.title) { showFieldError(form, 'title', ['title'], 'Укажите название работы или расхода.'); invalid.push('title'); }
    if (!isNonNegativeNumber(data.amount) || Number(data.amount) === 0) { showFieldError(form, 'amount', ['amount'], 'Укажите сумму больше нуля.'); invalid.push('amount'); }
    if (!data.date) { showFieldError(form, 'date', ['date'], 'Укажите дату выполненной работы.'); invalid.push('date'); }
    if (data.mileage !== '' && !isNonNegativeNumber(data.mileage)) { showFieldError(form, 'mileage', ['mileage'], 'Укажите пробег без отрицательного значения.'); invalid.push('mileage'); }
    if (invalid.length) focusFirstInvalid(form, invalid);
    return !invalid.length;
  }

  function formData(form) {
    const data = Object.fromEntries(new FormData(form));
    Object.keys(data).forEach(key => { if (typeof data[key] === 'string') data[key] = data[key].trim(); });
    return data;
  }

  async function confirmDeletion() {
    if (!pendingDeletion) return;
    try {
      clearAlert();
      const { type, entry } = pendingDeletion;
      await api(`/${type === 'tasks' ? 'tasks' : 'expenses'}/${entry.id}`, { method: 'DELETE' });
      $('#delete-dialog').close();
      await loadDashboard();
      announce(type === 'tasks' ? `Работа «${entry.title}» удалена из плана.` : `Запись «${entry.title}» удалена.`);
    } catch (error) { showAlert(error.message); }
  }

  function restoreDeletionFocus() {
    if (deletionTrigger && deletionTrigger.isConnected) deletionTrigger.focus();
    pendingDeletion = null;
    deletionTrigger = null;
  }

  function restoreCompletionFocus() {
    if (completionTrigger && completionTrigger.isConnected) completionTrigger.focus();
    pendingCompletion = null;
    completionTrigger = null;
  }

  const carForm = $('#car-form');
  const taskForm = $('#task-form');
  const expenseForm = $('#expense-form');
  expenseForm.elements.date.value = today();

  $('#auth-form').addEventListener('submit', async event => {
    event.preventDefault();
    const action = event.submitter?.dataset.authAction || 'login';
    const data = formData(event.currentTarget);
    if (!data.email || !data.password) return showAlert('Укажите email и пароль.');
    try {
      clearAlert();
      const result = await api(`/auth/${action}`, { method: 'POST', body: data });
      setSession(result.token, result.user);
      await loadDashboard();
      announce(action === 'register' ? 'Аккаунт создан. Данные доступны только после входа.' : 'Вы вошли в аккаунт.');
    } catch (error) { showAlert(error.message); }
  });

  carForm.addEventListener('submit', async event => {
    event.preventDefault();
    const data = formData(carForm);
    if (!validateCar(carForm, data)) return;
    try {
      clearAlert();
      await api('/cars/current', { method: 'PUT', body: data });
      await loadDashboard();
      announce(`Автомобиль ${data.make} ${data.model} сохранён.`);
    } catch (error) { showAlert(error.message); }
  });

  taskForm.addEventListener('submit', async event => {
    event.preventDefault();
    const data = formData(taskForm);
    if (!state.car) return showFieldError(taskForm, 'title', ['title'], 'Сначала сохраните автомобиль.');
    if (!validateTask(taskForm, data)) return;
    try {
      clearAlert();
      await api('/tasks', { method: 'POST', body: data });
      taskForm.reset();
      await loadDashboard();
      announce(`Работа «${data.title}» добавлена в план.`);
    } catch (error) { showAlert(error.message); }
  });

  expenseForm.addEventListener('submit', async event => {
    event.preventDefault();
    const data = formData(expenseForm);
    if (!validateExpense(expenseForm, data)) return;
    try {
      clearAlert();
      await api('/expenses', { method: 'POST', body: data });
      expenseForm.reset();
      expenseForm.elements.date.value = today();
      await loadDashboard();
      announce(`Запись «${data.title}» сохранена.`);
      $('#expense-title').focus();
    } catch (error) { showAlert(error.message); }
  });

  $('#complete-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!pendingCompletion) return;
    const data = formData(event.currentTarget);
    data.title = pendingCompletion.title;
    if (!validateExpense(event.currentTarget, data)) return;
    try {
      clearAlert();
      await api(`/tasks/${pendingCompletion.id}/complete`, { method: 'POST', body: data });
      $('#complete-dialog').close();
      await loadDashboard();
      announce(`Работа «${data.title}» завершена и добавлена в историю.`);
    } catch (error) { showAlert(error.message); }
  });

  $('#control-action').addEventListener('click', () => {
    const target = document.getElementById($('#control-action').dataset.focusTarget);
    if (target) setTimeout(() => target.focus(), 0);
  });
  $('#confirm-delete').addEventListener('click', confirmDeletion);
  $('#cancel-delete').addEventListener('click', () => $('#delete-dialog').close());
  $('#delete-dialog').addEventListener('close', restoreDeletionFocus);
  $('#cancel-complete').addEventListener('click', () => $('#complete-dialog').close());
  $('#complete-dialog').addEventListener('close', restoreCompletionFocus);
  $('#logout').addEventListener('click', () => { setSession(null); announce('Вы вышли из аккаунта.'); });

  (async () => {
    startMotion();
    if (!token) return refreshIcons();
    try {
      const result = await api('/auth/me');
      setSession(token, result.user);
      await loadDashboard();
    } catch (_) {
      setSession(null);
      showAlert('Сессия завершена. Войдите, чтобы продолжить.');
    }
  })();
})();
