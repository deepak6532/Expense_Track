const API_BASE_URL = (window.APP_CONFIG && window.APP_CONFIG.API_BASE_URL) || 'http://localhost:5000';

const STORAGE_KEYS = {
  persistentSession: 'personal_money_manager_session_persistent',
  temporarySession: 'personal_money_manager_session_temporary',
  theme: 'personal_money_manager_theme'
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let authToken = '';
let currentUser = null;
let salaries = [];
let familyTransfers = [];
let expenses = [];
let pieChart = null;
let barChart = null;

const CATEGORY_ICONS = {
  'PG Rent': 'bi-building',
  'Home Transfer': 'bi-house-door',
  'Food': 'bi-egg-fried',
  'Travel': 'bi-signpost-split',
  'Shopping': 'bi-bag',
  'Electricity': 'bi-lightning-charge',
  'Mobile Recharge': 'bi-phone',
  'Internet': 'bi-wifi',
  'Medicine': 'bi-capsule',
  'Entertainment': 'bi-film',
  'Other': 'bi-three-dots'
};

function readSessionFrom(storage, key) {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function readStoredSession() {
  return (
    readSessionFrom(localStorage, STORAGE_KEYS.persistentSession) ||
    readSessionFrom(sessionStorage, STORAGE_KEYS.temporarySession)
  );
}

function persistSession(token, user, rememberMe) {
  clearSession();
  authToken = token;
  currentUser = user;

  const payload = JSON.stringify({ token, user });
  if (rememberMe) {
    localStorage.setItem(STORAGE_KEYS.persistentSession, payload);
  } else {
    sessionStorage.setItem(STORAGE_KEYS.temporarySession, payload);
  }
}

function clearSession() {
  authToken = '';
  currentUser = null;
  localStorage.removeItem(STORAGE_KEYS.persistentSession);
  sessionStorage.removeItem(STORAGE_KEYS.temporarySession);
}

function setAuthMessage(message, type = 'error') {
  const messageEl = document.getElementById('authMessage');
  if (!message) {
    messageEl.hidden = true;
    messageEl.textContent = '';
    messageEl.dataset.state = '';
    return;
  }

  messageEl.hidden = false;
  messageEl.textContent = message;
  messageEl.dataset.state = type;
}

function setFieldError(fieldId, message) {
  const errorEl = document.getElementById(`${fieldId}Error`);
  const shellEl = document.getElementById(`${fieldId}Shell`);

  if (errorEl) {
    errorEl.textContent = message || '';
  }

  if (shellEl) {
    shellEl.classList.toggle('has-error', Boolean(message));
  }
}

function clearFieldError(fieldId) {
  setFieldError(fieldId, '');
}

function clearAuthFieldErrors() {
  [
    'loginEmail',
    'loginPassword',
    'signupFullName',
    'signupEmail',
    'signupPassword',
    'signupConfirmPassword'
  ].forEach(clearFieldError);
}

function switchAuthPanel(targetId, { preserveMessage = false } = {}) {
  document.querySelectorAll('.auth-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.authTarget === targetId);
  });

  document.querySelectorAll('.auth-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === targetId);
    panel.hidden = panel.id !== targetId;
  });

  clearAuthFieldErrors();
  if (!preserveMessage) {
    setAuthMessage('');
  }
}

function getCurrentUserName() {
  return currentUser ? (currentUser.full_name || currentUser.name || 'Your account') : 'Your account';
}

function setAppVisibility(isAuthenticated) {
  document.getElementById('authShell').hidden = isAuthenticated;
  document.getElementById('appShell').hidden = !isAuthenticated;

  if (isAuthenticated && currentUser) {
    document.getElementById('userName').textContent = getCurrentUserName();
    document.getElementById('userEmail').textContent = currentUser.email;
  }
}

function getCurrentMonthValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function formatINR(amount) {
  const n = Number(amount) || 0;
  return '\u20B9' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function formatMonthLabel(monthStr) {
  const [year, month] = monthStr.split('-');
  const date = new Date(Number(year), Number(month) - 1, 1);
  return date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function formatDateLabel(dateStr) {
  const date = new Date(`${dateStr}T00:00:00`);
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function escapeHtml(value) {
  const div = document.createElement('div');
  div.textContent = value;
  return div.innerHTML;
}

function validateEmail(value) {
  return EMAIL_REGEX.test(value);
}

function setButtonLoading(button, isLoading, loadingLabel) {
  if (!button) return;

  if (isLoading) {
    if (!button.dataset.originalHtml) {
      button.dataset.originalHtml = button.innerHTML;
    }

    button.disabled = true;
    button.classList.add('is-loading');
    button.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span><span>${loadingLabel}</span>`;
    return;
  }

  button.disabled = false;
  button.classList.remove('is-loading');
  if (button.dataset.originalHtml) {
    button.innerHTML = button.dataset.originalHtml;
  }
}

function validateLoginForm() {
  clearAuthFieldErrors();
  setAuthMessage('');

  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const rememberMe = document.getElementById('rememberMe').checked;
  let valid = true;

  if (!email) {
    setFieldError('loginEmail', 'Email is required.');
    valid = false;
  } else if (!validateEmail(email)) {
    setFieldError('loginEmail', 'Enter a valid email address.');
    valid = false;
  }

  if (!password) {
    setFieldError('loginPassword', 'Password is required.');
    valid = false;
  }

  return { valid, data: { email, password, rememberMe } };
}

function validateSignupForm() {
  clearAuthFieldErrors();
  setAuthMessage('');

  const full_name = document.getElementById('signupFullName').value.trim();
  const email = document.getElementById('signupEmail').value.trim();
  const password = document.getElementById('signupPassword').value;
  const confirmPassword = document.getElementById('signupConfirmPassword').value;
  let valid = true;

  if (!full_name) {
    setFieldError('signupFullName', 'Full name is required.');
    valid = false;
  } else if (full_name.length < 2) {
    setFieldError('signupFullName', 'Full name must be at least 2 characters.');
    valid = false;
  }

  if (!email) {
    setFieldError('signupEmail', 'Email is required.');
    valid = false;
  } else if (!validateEmail(email)) {
    setFieldError('signupEmail', 'Enter a valid email address.');
    valid = false;
  }

  if (!password) {
    setFieldError('signupPassword', 'Password is required.');
    valid = false;
  } else if (password.length < 8) {
    setFieldError('signupPassword', 'Password must be at least 8 characters long.');
    valid = false;
  }

  if (!confirmPassword) {
    setFieldError('signupConfirmPassword', 'Please confirm your password.');
    valid = false;
  } else if (confirmPassword !== password) {
    setFieldError('signupConfirmPassword', 'Passwords do not match.');
    valid = false;
  }

  return { valid, data: { full_name, email, password } };
}

function bindPasswordToggles() {
  document.querySelectorAll('[data-password-target]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.passwordTarget);
      const icon = button.querySelector('i');
      const isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';
      button.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
      if (icon) {
        icon.className = isPassword ? 'bi bi-eye-slash' : 'bi bi-eye';
      }
    });
  });
}

function bindAuthFieldReset() {
  [
    'loginEmail',
    'loginPassword',
    'signupFullName',
    'signupEmail',
    'signupPassword',
    'signupConfirmPassword'
  ].forEach((fieldId) => {
    const input = document.getElementById(fieldId);
    input.addEventListener('input', () => {
      clearFieldError(fieldId);
      if (document.getElementById('authMessage').dataset.state !== 'success') {
        setAuthMessage('');
      }
    });
  });
}

async function apiRequest(path, options = {}) {
  const requestOptions = { ...options };
  const headers = new Headers(options.headers || {});

  if (requestOptions.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    requestOptions.body = JSON.stringify(requestOptions.body);
  }

  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  requestOptions.headers = headers;

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, requestOptions);
    const data = await response.json().catch(() => ({}));

    if (response.status === 401 && !path.startsWith('/api/auth/')) {
      resetTrackerState();
      clearSession();
      setAppVisibility(false);
      switchAuthPanel('loginFormPanel');
      setAuthMessage('Your session expired. Please log in again.');
      return { error: data.error || 'Session expired' };
    }

    if (!response.ok) {
      return { error: data.error || `Request failed with status ${response.status}` };
    }

    return data;
  } catch (_) {
    return { error: `Could not reach the API at ${API_BASE_URL}` };
  }
}

const API = {
  signup: (body) => apiRequest('/api/auth/signup', { method: 'POST', body }),
  login: (body) => apiRequest('/api/auth/login', { method: 'POST', body }),
  getProfile: () => apiRequest('/api/auth/me'),

  getSalaries: () => apiRequest('/api/salaries'),
  addSalary: (body) => apiRequest('/api/salaries', { method: 'POST', body }),
  updateSalary: (id, body) => apiRequest(`/api/salaries/${id}`, { method: 'PUT', body }),
  deleteSalary: (id) => apiRequest(`/api/salaries/${id}`, { method: 'DELETE' }),

  getFamilyTransfers: () => apiRequest('/api/family-transfers'),
  addFamilyTransfer: (body) => apiRequest('/api/family-transfers', { method: 'POST', body }),
  updateFamilyTransfer: (id, body) => apiRequest(`/api/family-transfers/${id}`, { method: 'PUT', body }),
  deleteFamilyTransfer: (id) => apiRequest(`/api/family-transfers/${id}`, { method: 'DELETE' }),

  getExpenses: () => apiRequest('/api/expenses'),
  addExpense: (body) => apiRequest('/api/expenses', { method: 'POST', body }),
  updateExpense: (id, body) => apiRequest(`/api/expenses/${id}`, { method: 'PUT', body }),
  deleteExpense: (id) => apiRequest(`/api/expenses/${id}`, { method: 'DELETE' })
};

async function refreshData() {
  const [salaryData, familyTransferData, expenseData] = await Promise.all([
    API.getSalaries(),
    API.getFamilyTransfers(),
    API.getExpenses()
  ]);

  const failedResponse = [salaryData, familyTransferData, expenseData].find(
    (response) => response && response.error
  );

  if (failedResponse) {
    throw new Error(failedResponse.error);
  }

  salaries = salaryData;
  familyTransfers = familyTransferData;
  expenses = expenseData;
}

function resetTrackerState() {
  salaries = [];
  familyTransfers = [];
  expenses = [];
  exitSalaryEditMode();
  exitFamilyTransferEditMode();
  exitExpenseEditMode();
  renderAll();
}

async function handleAuthenticatedState(token, user, rememberMe) {
  persistSession(token, user, rememberMe);
  setAppVisibility(true);
  setAuthMessage('');

  try {
    await refreshData();
    renderAll();
  } catch (error) {
    console.error('Failed to load account data:', error);
    alert(`Could not load your data.\n${error.message}\n\nMake sure both frontend and backend are running with:\n  npm start`);
  }
}

async function restoreSession() {
  const session = readStoredSession();
  if (!session || !session.token) {
    clearSession();
    setAppVisibility(false);
    switchAuthPanel('loginFormPanel');
    return;
  }

  authToken = session.token;
  const profileResponse = await API.getProfile();

  if (profileResponse.error) {
    clearSession();
    setAppVisibility(false);
    switchAuthPanel('loginFormPanel');
    setAuthMessage('Please log in to continue.');
    return;
  }

  currentUser = profileResponse.user;
  setAppVisibility(true);

  try {
    await refreshData();
    renderAll();
  } catch (error) {
    console.error('Failed to restore data:', error);
    alert(`Could not load your data.\n${error.message}\n\nMake sure both frontend and backend are running with:\n  npm start`);
  }
}

function initAuth() {
  document.querySelectorAll('.auth-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchAuthPanel(tab.dataset.authTarget));
  });

  document.getElementById('openSignupLink').addEventListener('click', () => {
    switchAuthPanel('signupFormPanel');
  });

  document.getElementById('openLoginLink').addEventListener('click', () => {
    switchAuthPanel('loginFormPanel');
  });

  document.getElementById('forgotPasswordLink').addEventListener('click', () => {
    setAuthMessage('Forgot password is not connected yet. Please use your existing password or add reset flow later.', 'success');
  });

  bindPasswordToggles();
  bindAuthFieldReset();

  document.getElementById('signupForm').addEventListener('submit', async (event) => {
    event.preventDefault();

    const submitButton = document.getElementById('signupSubmitBtn');
    const { valid, data } = validateSignupForm();
    if (!valid) return;

    setButtonLoading(submitButton, true, 'Creating account...');
    const response = await API.signup(data);
    setButtonLoading(submitButton, false);

    if (response.error) {
      if (response.error.toLowerCase().includes('email')) {
        setFieldError('signupEmail', response.error);
      } else {
        setAuthMessage(response.error);
      }
      return;
    }

    document.getElementById('signupForm').reset();
    document.getElementById('loginEmail').value = data.email;
    document.getElementById('loginPassword').value = '';
    switchAuthPanel('loginFormPanel', { preserveMessage: true });
    setAuthMessage('Account created successfully. Please log in to continue.', 'success');
  });

  document.getElementById('loginForm').addEventListener('submit', async (event) => {
    event.preventDefault();

    const submitButton = document.getElementById('loginSubmitBtn');
    const { valid, data } = validateLoginForm();
    if (!valid) return;

    setButtonLoading(submitButton, true, 'Signing in...');
    const response = await API.login({ email: data.email, password: data.password });
    setButtonLoading(submitButton, false);

    if (response.error) {
      if (response.error.toLowerCase().includes('email')) {
        setFieldError('loginEmail', response.error);
      }
      if (response.error.toLowerCase().includes('password') || response.error.toLowerCase().includes('invalid')) {
        setFieldError('loginPassword', 'Invalid email or password.');
      }
      if (!response.error.toLowerCase().includes('email') && !response.error.toLowerCase().includes('password') && !response.error.toLowerCase().includes('invalid')) {
        setAuthMessage(response.error);
      }
      return;
    }

    document.getElementById('loginForm').reset();
    await handleAuthenticatedState(response.token, response.user, data.rememberMe);
  });

  document.getElementById('logoutBtn').addEventListener('click', () => {
    resetTrackerState();
    clearSession();
    setAppVisibility(false);
    switchAuthPanel('loginFormPanel');
    setAuthMessage('You have been logged out.', 'success');
  });
}

function initNavigation() {
  const navItems = document.querySelectorAll('.nav-item');
  const pages = document.querySelectorAll('.page');
  const pageTitle = document.getElementById('pageTitle');

  navItems.forEach((item) => {
    item.addEventListener('click', () => {
      const target = item.dataset.target;

      navItems.forEach((navItem) => navItem.classList.remove('active'));
      item.classList.add('active');

      pages.forEach((page) => page.classList.toggle('active', page.id === target));
      pageTitle.textContent = item.textContent.trim();

      document.getElementById('sidebar').classList.remove('open');

      if (target === 'dashboard') {
        renderCharts();
      }
    });
  });

  document.getElementById('hamburger').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
  });
}

function initSalaryForm() {
  const form = document.getElementById('salaryForm');
  const cancelBtn = document.getElementById('salaryCancelBtn');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const id = document.getElementById('salaryId').value;
    const month = document.getElementById('salaryMonth').value;
    const amount = parseFloat(document.getElementById('salaryAmount').value);

    if (!month || Number.isNaN(amount) || amount <= 0) return;

    const response = id
      ? await API.updateSalary(id, { month, amount })
      : await API.addSalary({ month, amount });

    if (response.error) {
      alert(`Error ${id ? 'updating' : 'saving'} salary: ${response.error}`);
      return;
    }

    exitSalaryEditMode();
    await refreshData();
    renderAll();
  });

  cancelBtn.addEventListener('click', exitSalaryEditMode);
}

function enterSalaryEditMode(id) {
  const salary = salaries.find((item) => item.id === id);
  if (!salary) return;

  document.getElementById('salaryId').value = salary.id;
  document.getElementById('salaryMonth').value = salary.month;
  document.getElementById('salaryAmount').value = salary.amount;
  document.getElementById('salaryFormTitle').textContent = 'Edit Salary';
  document.getElementById('salarySubmitBtn').innerHTML = '<i class="bi bi-check-circle"></i> Update Salary';
  document.getElementById('salaryCancelBtn').style.display = 'inline-flex';
}

function exitSalaryEditMode() {
  const form = document.getElementById('salaryForm');
  if (!form) return;

  document.getElementById('salaryId').value = '';
  document.getElementById('salaryFormTitle').textContent = 'Add Salary';
  document.getElementById('salarySubmitBtn').innerHTML = '<i class="bi bi-check-circle"></i> Add Salary';
  document.getElementById('salaryCancelBtn').style.display = 'none';
  form.reset();
}

async function deleteSalary(id) {
  const response = await API.deleteSalary(id);
  if (response.error) {
    alert(`Error deleting salary: ${response.error}`);
    return;
  }

  if (document.getElementById('salaryId').value === id) {
    exitSalaryEditMode();
  }

  await refreshData();
  renderAll();
}

function renderSalaryTable() {
  const tbody = document.getElementById('salaryTableBody');
  tbody.innerHTML = '';

  const sorted = [...salaries].sort((a, b) => b.month.localeCompare(a.month));

  sorted.forEach((salary) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${formatMonthLabel(salary.month)}</td>
      <td class="amount-cell positive">${formatINR(salary.amount)}</td>
      <td class="row-actions">
        <button class="icon-btn edit" title="Edit" onclick="enterSalaryEditMode('${salary.id}')">
          <i class="bi bi-pencil"></i>
        </button>
        <button class="icon-btn delete" title="Delete" onclick="deleteSalary('${salary.id}')">
          <i class="bi bi-trash3"></i>
        </button>
      </td>`;
    tbody.appendChild(tr);
  });
}

function initFamilyTransferForm() {
  const form = document.getElementById('familyTransferForm');
  const cancelBtn = document.getElementById('familyTransferCancelBtn');

  document.getElementById('ftMonth').value = getCurrentMonthValue();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const id = document.getElementById('familyTransferId').value;
    const month = document.getElementById('ftMonth').value;
    const amount = parseFloat(document.getElementById('ftAmount').value);
    const notes = document.getElementById('ftNotes').value.trim();

    if (!month || Number.isNaN(amount) || amount <= 0) return;

    const response = id
      ? await API.updateFamilyTransfer(id, { month, amount, notes })
      : await API.addFamilyTransfer({ month, amount, notes });

    if (response.error) {
      alert(`Error ${id ? 'updating' : 'saving'} family transfer: ${response.error}`);
      return;
    }

    exitFamilyTransferEditMode();
    await refreshData();
    renderAll();
  });

  cancelBtn.addEventListener('click', exitFamilyTransferEditMode);
}

function enterFamilyTransferEditMode(id) {
  const transfer = familyTransfers.find((item) => item.id === id);
  if (!transfer) return;

  document.getElementById('familyTransferId').value = transfer.id;
  document.getElementById('ftMonth').value = transfer.month;
  document.getElementById('ftAmount').value = transfer.amount;
  document.getElementById('ftNotes').value = transfer.notes || '';
  document.getElementById('familyTransferFormTitle').innerHTML = '<i class="bi bi-arrow-down-circle" style="color:var(--teal-dark);margin-right:6px;"></i>Edit Family Transfer (Received)';
  document.getElementById('familyTransferSubmitBtn').innerHTML = '<i class="bi bi-check-circle"></i> Update Family Transfer';
  document.getElementById('familyTransferCancelBtn').style.display = 'inline-flex';
}

function exitFamilyTransferEditMode() {
  const form = document.getElementById('familyTransferForm');
  if (!form) return;

  document.getElementById('familyTransferId').value = '';
  document.getElementById('familyTransferFormTitle').innerHTML = '<i class="bi bi-arrow-down-circle" style="color:var(--teal-dark);margin-right:6px;"></i>Family Transfer (Received)';
  document.getElementById('familyTransferSubmitBtn').innerHTML = '<i class="bi bi-plus-circle"></i> Add Family Transfer';
  document.getElementById('familyTransferCancelBtn').style.display = 'none';
  form.reset();
  document.getElementById('ftMonth').value = getCurrentMonthValue();
}

async function deleteFamilyTransfer(id) {
  const response = await API.deleteFamilyTransfer(id);
  if (response.error) {
    alert(`Error deleting family transfer: ${response.error}`);
    return;
  }

  if (document.getElementById('familyTransferId').value === id) {
    exitFamilyTransferEditMode();
  }

  await refreshData();
  renderAll();
}

function renderFamilyTransferTable() {
  const tbody = document.getElementById('familyTransferTableBody');
  tbody.innerHTML = '';

  const sorted = [...familyTransfers].sort((a, b) => b.month.localeCompare(a.month));

  sorted.forEach((transfer) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${formatMonthLabel(transfer.month)}</td>
      <td class="amount-cell positive">${formatINR(transfer.amount)}</td>
      <td>${escapeHtml(transfer.notes || '-')}</td>
      <td class="row-actions">
        <button class="icon-btn edit" title="Edit" onclick="enterFamilyTransferEditMode('${transfer.id}')">
          <i class="bi bi-pencil"></i>
        </button>
        <button class="icon-btn delete" title="Delete" onclick="deleteFamilyTransfer('${transfer.id}')">
          <i class="bi bi-trash3"></i>
        </button>
      </td>`;
    tbody.appendChild(tr);
  });
}

function initExpenseForm() {
  const form = document.getElementById('expenseForm');
  const cancelBtn = document.getElementById('expenseCancelBtn');

  document.getElementById('expenseDate').valueAsDate = new Date();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const id = document.getElementById('expenseId').value;
    const date = document.getElementById('expenseDate').value;
    const category = document.getElementById('expenseCategory').value;
    const name = document.getElementById('expenseName').value.trim();
    const amount = parseFloat(document.getElementById('expenseAmount').value);
    const notes = document.getElementById('expenseNotes').value.trim();

    if (!date || !category || !name || Number.isNaN(amount) || amount <= 0) return;

    const response = id
      ? await API.updateExpense(id, { date, category, name, amount, notes })
      : await API.addExpense({ date, category, name, amount, notes });

    if (response.error) {
      alert(`Error ${id ? 'updating' : 'saving'} expense: ${response.error}`);
      return;
    }

    exitExpenseEditMode();
    await refreshData();
    renderAll();
  });

  cancelBtn.addEventListener('click', exitExpenseEditMode);
}

function enterEditMode(id) {
  const expense = expenses.find((item) => item.id === id);
  if (!expense) return;

  document.getElementById('expenseId').value = expense.id;
  document.getElementById('expenseDate').value = expense.date;
  document.getElementById('expenseCategory').value = expense.category;
  document.getElementById('expenseName').value = expense.name;
  document.getElementById('expenseAmount').value = expense.amount;
  document.getElementById('expenseNotes').value = expense.notes || '';

  document.getElementById('expenseFormTitle').textContent = 'Edit Expense';
  document.getElementById('expenseSubmitBtn').innerHTML = '<i class="bi bi-check-circle"></i> Update Expense';
  document.getElementById('expenseCancelBtn').style.display = 'inline-flex';

  document.querySelector('.nav-item[data-target="add-expense"]').click();
}

function exitExpenseEditMode() {
  const form = document.getElementById('expenseForm');
  if (!form) return;

  document.getElementById('expenseId').value = '';
  document.getElementById('expenseFormTitle').textContent = 'Add Expense';
  document.getElementById('expenseSubmitBtn').innerHTML = '<i class="bi bi-plus-circle"></i> Add Expense';
  document.getElementById('expenseCancelBtn').style.display = 'none';
  form.reset();
  document.getElementById('expenseDate').valueAsDate = new Date();
}

async function deleteExpense(id) {
  const response = await API.deleteExpense(id);
  if (response.error) {
    alert(`Error deleting expense: ${response.error}`);
    return;
  }

  if (document.getElementById('expenseId').value === id) {
    exitExpenseEditMode();
  }

  await refreshData();
  renderAll();
}

function getTotals() {
  const totalSalary = salaries.reduce((sum, item) => sum + item.amount, 0);
  const totalHomeReceived = familyTransfers.reduce((sum, item) => sum + item.amount, 0);
  const otherIncome = 0;
  const byCategory = {};
  const expenseByCategory = {};

  expenses.forEach((expense) => {
    byCategory[expense.category] = (byCategory[expense.category] || 0) + expense.amount;
    if (expense.category !== 'Home Transfer') {
      expenseByCategory[expense.category] = (expenseByCategory[expense.category] || 0) + expense.amount;
    }
  });

  const homeTransferSent = byCategory['Home Transfer'] || 0;
  const totalExpense = expenses
    .filter((item) => item.category !== 'Home Transfer')
    .reduce((sum, item) => sum + item.amount, 0);
  const balance = totalSalary + totalHomeReceived + otherIncome - totalExpense - homeTransferSent;

  return {
    totalSalary,
    totalHomeReceived,
    otherIncome,
    totalExpense,
    homeTransferSent,
    balance,
    byCategory,
    expenseByCategory
  };
}

function renderDashboardCards() {
  const { totalSalary, totalHomeReceived, totalExpense, homeTransferSent, balance, byCategory } = getTotals();

  document.getElementById('statTotalSalary').textContent = formatINR(totalSalary);
  document.getElementById('statHomeReceived').textContent = formatINR(totalHomeReceived);
  document.getElementById('statTotalExpense').textContent = formatINR(totalExpense);
  document.getElementById('statBalance').textContent = formatINR(balance);
  document.getElementById('statHomeTransfer').textContent = formatINR(homeTransferSent);
  document.getElementById('statPgRent').textContent = formatINR(byCategory['PG Rent'] || 0);
  document.getElementById('statFood').textContent = formatINR(byCategory['Food'] || 0);
  document.getElementById('statTravel').textContent = formatINR(byCategory['Travel'] || 0);
  document.getElementById('statShopping').textContent = formatINR(byCategory['Shopping'] || 0);
  document.getElementById('topBalance').textContent = formatINR(balance);
}

function getFilteredExpenses() {
  const search = document.getElementById('searchInput').value.trim().toLowerCase();
  const category = document.getElementById('filterCategory').value;
  const month = document.getElementById('filterMonth').value;
  const min = parseFloat(document.getElementById('filterMin').value);
  const max = parseFloat(document.getElementById('filterMax').value);

  return expenses.filter((expense) => {
    if (search) {
      const haystack = `${expense.category} ${expense.name} ${expense.date}`.toLowerCase();
      if (!haystack.includes(search)) return false;
    }

    if (category && expense.category !== category) return false;
    if (month && !expense.date.startsWith(month)) return false;
    if (!Number.isNaN(min) && expense.amount < min) return false;
    if (!Number.isNaN(max) && expense.amount > max) return false;
    return true;
  }).sort((a, b) => b.date.localeCompare(a.date));
}

function renderExpenseTable() {
  const tbody = document.getElementById('expenseTableBody');
  const emptyState = document.getElementById('emptyState');
  const filtered = getFilteredExpenses();

  tbody.innerHTML = '';
  emptyState.style.display = filtered.length ? 'none' : 'block';

  filtered.forEach((expense) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${formatDateLabel(expense.date)}</td>
      <td><span class="cat-pill"><i class="bi ${CATEGORY_ICONS[expense.category] || 'bi-tag'}"></i> ${expense.category}</span></td>
      <td>${escapeHtml(expense.name)}</td>
      <td class="amount-cell">${formatINR(expense.amount)}</td>
      <td>${escapeHtml(expense.notes || '-')}</td>
      <td class="row-actions">
        <button class="icon-btn edit" title="Edit" onclick="enterEditMode('${expense.id}')"><i class="bi bi-pencil"></i></button>
        <button class="icon-btn delete" title="Delete" onclick="deleteExpense('${expense.id}')"><i class="bi bi-trash3"></i></button>
      </td>`;
    tbody.appendChild(tr);
  });
}

function chartTextColor() {
  return getComputedStyle(document.body).getPropertyValue('--text').trim() || '#1A2531';
}

function renderPieChart() {
  const ctx = document.getElementById('pieChart');
  const { expenseByCategory } = getTotals();
  const labels = Object.keys(expenseByCategory);
  const data = Object.values(expenseByCategory);
  const palette = ['#0F8B8D', '#C9974C', '#E15554', '#3C6E71', '#8E6C88', '#4B7BAB', '#D68C45', '#5E9C76', '#B85C7C', '#7A8B99', '#C1A85A'];

  if (pieChart) pieChart.destroy();
  pieChart = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: labels.length ? labels : ['No expenses yet'],
      datasets: [{
        data: data.length ? data : [1],
        backgroundColor: labels.length ? palette : ['#E3E7EC'],
        borderWidth: 2,
        borderColor: getComputedStyle(document.body).getPropertyValue('--card') || '#FFFFFF'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            color: chartTextColor(),
            boxWidth: 12,
            padding: 12,
            font: { size: 11 }
          }
        }
      }
    }
  });
}

function renderBarChart() {
  const ctx = document.getElementById('barChart');
  const monthTotals = {};

  expenses.forEach((expense) => {
    if (expense.category === 'Home Transfer') return;

    const monthKey = expense.date.slice(0, 7);
    monthTotals[monthKey] = (monthTotals[monthKey] || 0) + expense.amount;
  });

  const sortedMonths = Object.keys(monthTotals).sort().slice(-12);
  const labels = sortedMonths.map(formatMonthLabel);
  const data = sortedMonths.map((monthKey) => monthTotals[monthKey]);

  if (barChart) barChart.destroy();
  barChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels.length ? labels : ['No data'],
      datasets: [{
        label: 'Expenses',
        data: data.length ? data : [0],
        backgroundColor: '#E15554',
        borderRadius: 6,
        maxBarThickness: 36
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: {
          ticks: { color: chartTextColor(), font: { size: 11 } },
          grid: { display: false }
        },
        y: {
          ticks: { color: chartTextColor(), font: { size: 11 } },
          grid: { color: 'rgba(128,128,128,0.15)' }
        }
      }
    }
  });
}

function renderCharts() {
  renderPieChart();
  renderBarChart();
}

function renderReport() {
  const month = document.getElementById('reportMonth').value;
  const tbody = document.getElementById('reportCategoryBody');
  tbody.innerHTML = '';

  if (!month) {
    document.getElementById('reportSalary').textContent = formatINR(0);
    document.getElementById('reportHomeReceived').textContent = formatINR(0);
    document.getElementById('reportExpense').textContent = formatINR(0);
    document.getElementById('reportHomeTransfer').textContent = formatINR(0);
    document.getElementById('reportRemaining').textContent = formatINR(0);
    return;
  }

  const monthSalary = salaries.filter((item) => item.month === month).reduce((sum, item) => sum + item.amount, 0);
  const monthHomeReceived = familyTransfers.filter((item) => item.month === month).reduce((sum, item) => sum + item.amount, 0);
  const monthOtherIncome = 0;
  const monthExpenses = expenses.filter((item) => item.date.startsWith(month));
  const monthHomeTransferSent = monthExpenses
    .filter((item) => item.category === 'Home Transfer')
    .reduce((sum, item) => sum + item.amount, 0);
  const monthExpenseTotal = monthExpenses
    .filter((item) => item.category !== 'Home Transfer')
    .reduce((sum, item) => sum + item.amount, 0);
  const remaining = monthSalary + monthHomeReceived + monthOtherIncome - monthExpenseTotal - monthHomeTransferSent;

  document.getElementById('reportSalary').textContent = formatINR(monthSalary);
  document.getElementById('reportHomeReceived').textContent = formatINR(monthHomeReceived);
  document.getElementById('reportExpense').textContent = formatINR(monthExpenseTotal);
  document.getElementById('reportHomeTransfer').textContent = formatINR(monthHomeTransferSent);
  document.getElementById('reportRemaining').textContent = formatINR(remaining);

  const byCategory = {};
  monthExpenses.forEach((expense) => {
    if (expense.category === 'Home Transfer') return;

    byCategory[expense.category] = (byCategory[expense.category] || 0) + expense.amount;
  });

  const entries = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);
  if (!entries.length) {
    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center; color:var(--text-muted);">No expenses recorded for this month.</td></tr>';
    return;
  }

  entries.forEach(([category, amount]) => {
    const share = monthExpenseTotal ? ((amount / monthExpenseTotal) * 100).toFixed(1) : '0.0';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><span class="cat-pill"><i class="bi ${CATEGORY_ICONS[category] || 'bi-tag'}"></i> ${category}</span></td>
      <td class="amount-cell">${formatINR(amount)}</td>
      <td>${share}%</td>`;
    tbody.appendChild(tr);
  });
}

function initReportControls() {
  document.getElementById('reportMonth').addEventListener('change', renderReport);
  document.getElementById('reportMonth').value = getCurrentMonthValue();
}

function renderAll() {
  renderDashboardCards();
  renderSalaryTable();
  renderFamilyTransferTable();
  renderExpenseTable();
  renderCharts();
  renderReport();
}

function initFilters() {
  ['searchInput', 'filterCategory', 'filterMonth', 'filterMin', 'filterMax'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderExpenseTable);
    document.getElementById(id).addEventListener('change', renderExpenseTable);
  });

  document.getElementById('clearFilters').addEventListener('click', () => {
    document.getElementById('searchInput').value = '';
    document.getElementById('filterCategory').value = '';
    document.getElementById('filterMonth').value = '';
    document.getElementById('filterMin').value = '';
    document.getElementById('filterMax').value = '';
    renderExpenseTable();
  });
}

function initExport() {
  document.getElementById('exportExcel').addEventListener('click', exportToExcel);
  document.getElementById('exportPdf').addEventListener('click', exportToPdf);
}

function exportToExcel() {
  const rows = getFilteredExpenses().map((expense) => ({
    Date: formatDateLabel(expense.date),
    Category: expense.category,
    'Expense Name': expense.name,
    'Amount (INR)': expense.amount,
    Notes: expense.notes || ''
  }));

  if (!rows.length) {
    alert('No expenses to export.');
    return;
  }

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Expenses');
  XLSX.writeFile(workbook, 'personal-money-manager-expense-history.xlsx');
}

function exportToPdf() {
  const rows = getFilteredExpenses().map((expense) => [
    formatDateLabel(expense.date),
    expense.category,
    expense.name,
    formatINR(expense.amount),
    expense.notes || ''
  ]);

  if (!rows.length) {
    alert('No expenses to export.');
    return;
  }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();

  doc.setFontSize(16);
  doc.text('Personal Money Manager - Expense History', 14, 16);
  doc.setFontSize(10);
  doc.text(`Generated on ${new Date().toLocaleDateString('en-IN')}`, 14, 22);

  doc.autoTable({
    startY: 28,
    head: [['Date', 'Category', 'Expense Name', 'Amount', 'Notes']],
    body: rows,
    styles: { fontSize: 9 },
    headStyles: { fillColor: [15, 139, 141] }
  });

  doc.save('personal-money-manager-expense-history.pdf');
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const toggle = document.getElementById('themeToggle');

  if (theme === 'dark') {
    toggle.innerHTML = '<i class="bi bi-sun"></i><span>Light mode</span>';
  } else {
    toggle.innerHTML = '<i class="bi bi-moon-stars"></i><span>Dark mode</span>';
  }

  setTimeout(renderCharts, 50);
}

function initTheme() {
  const toggle = document.getElementById('themeToggle');
  const savedTheme = localStorage.getItem(STORAGE_KEYS.theme) || 'light';
  applyTheme(savedTheme);

  toggle.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    localStorage.setItem(STORAGE_KEYS.theme, next);
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  initNavigation();
  initAuth();
  initSalaryForm();
  initFamilyTransferForm();
  initExpenseForm();
  initFilters();
  initExport();
  initReportControls();
  renderAll();
  await restoreSession();
});
