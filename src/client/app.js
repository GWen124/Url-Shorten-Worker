/* ============================================================
   020 短链 · front-end logic
   Vanilla JS, no build-time framework, no external requests.
   ============================================================ */
(function () {
  'use strict';

  const THEME_KEY = 'shortlink.theme.v1';
  const HISTORY_KEY = 'shortlink.history.v1';
  const MAX_HISTORY = 6;
  const DEFAULT_MAX_URL_LENGTH = 4096;
  const FOOTER_FOUNDED_YEAR = 2025;
  const DEFAULT_HINT = '支持 http:// 与 https:// 链接';

  const $ = (id) => document.getElementById(id);
  const el = {
    themeToggle: $('themeToggle'),
    headerHistoryCount: $('headerHistoryCount'),
    statusText: $('statusText'),
    shortenForm: $('shortenForm'),
    urlField: $('urlField'),
    urlInput: $('urlInput'),
    clearUrlBtn: $('clearUrlBtn'),
    pasteBtn: $('pasteBtn'),
    urlHint: $('urlHint'),
    aliasInput: $('aliasInput'),
    shortPrefix: $('shortPrefix'),
    publicDefaultLabel: $('publicDefaultLabel'),
    whitelistPolicySuffix: $('whitelistPolicySuffix'),
    expirySelect: $('expirySelect'),
    overwriteToggle: $('overwriteToggle'),
    adminNote: $('adminNote'),
    submitBtn: $('submitBtn'),
    submitLabel: $('submitLabel'),
    submitArrow: $('submitBtn').querySelector('.submit-arrow'),
    spinner: $('submitBtn').querySelector('.spinner'),
    noticeBar: $('noticeBar'),
    noticeText: $('noticeText'),
    resultPanel: $('resultPanel'),
    resultExpiry: $('resultExpiry'),
    shortUrlLink: $('shortUrlLink'),
    copyBtn: $('copyBtn'),
    copyBtnLabel: $('copyBtnLabel'),
    qrBtn: $('qrBtn'),
    openBtn: $('openBtn'),
    clearHistoryBtn: $('clearHistoryBtn'),
    historyList: $('historyList'),
    historyItemTemplate: $('historyItemTemplate'),
    footerYears: $('footerYears'),
    qrDialog: $('qrDialog'),
    qrClose: $('qrClose'),
    qrCanvas: $('qrCanvas'),
    qrUrl: $('qrUrl'),
    qrDownload: $('qrDownload'),
    qrCopy: $('qrCopy'),
    toastRegion: $('toastRegion'),
    themeColorMeta: document.querySelector('meta[name="theme-color"]'),
    themeMenu: $('themeMenu'),
    themeOptions: Array.from(document.querySelectorAll('[data-theme-option]')),
    adminEntryBtn: $('adminEntryBtn'),
    adminEntryLabel: $('adminEntryLabel'),
    adminLoginDialog: $('adminLoginDialog'),
    adminLoginForm: $('adminLoginForm'),
    adminPasswordInput: $('adminPasswordInput'),
    adminPasswordToggle: $('adminPasswordToggle'),
    adminLoginError: $('adminLoginError'),
    adminLoginSubmit: $('adminLoginSubmit'),
    adminLoginClose: $('adminLoginClose'),
    adminLoginCancel: $('adminLoginCancel'),
    adminConsoleDialog: $('adminConsoleDialog'),
    adminConsoleClose: $('adminConsoleClose'),
    adminLogoutBtn: $('adminLogoutBtn'),
    adminCreateForm: $('adminCreateForm'),
    adminUrlInput: $('adminUrlInput'),
    adminCreateBtn: $('adminCreateBtn'),
    adminCreateError: $('adminCreateError'),
    publicTtlForm: $('publicTtlForm'),
    publicTtlSelect: $('publicTtlSelect'),
    publicTtlSaveBtn: $('publicTtlSaveBtn'),
    publicTtlStatus: $('publicTtlStatus'),
    publicLimitForm: $('publicLimitForm'),
    publicCreateEnabledToggle: $('publicCreateEnabledToggle'),
    publicDailyLimit: $('publicDailyLimit'),
    publicMaxUrlLength: $('publicMaxUrlLength'),
    publicIpHourLimit: $('publicIpHourLimit'),
    publicIpDayLimit: $('publicIpDayLimit'),
    adminLimitError: $('adminLimitError'),
    adminLimitSaveBtn: $('adminLimitSaveBtn'),
    publicUsageStatus: $('publicUsageStatus'),
    permanentSearchInput: $('permanentSearchInput'),
    permanentClearBtn: $('permanentClearBtn'),
    permanentCount: $('permanentCount'),
    permanentList: $('permanentList'),
    permanentEmpty: $('permanentEmpty'),
    adminPermanentError: $('adminPermanentError'),
    whitelistPermanentToggle: $('whitelistPermanentToggle'),
    whitelistModeBadge: $('whitelistModeBadge'),
    whitelistDescription: $('whitelistDescription'),
    whitelistForm: $('whitelistForm'),
    whitelistInput: $('whitelistInput'),
    whitelistAddBtn: $('whitelistAddBtn'),
    whitelistList: $('whitelistList'),
    whitelistEmpty: $('whitelistEmpty'),
    blacklistForm: $('blacklistForm'),
    blacklistInput: $('blacklistInput'),
    blacklistAddBtn: $('blacklistAddBtn'),
    blacklistList: $('blacklistList'),
    blacklistEmpty: $('blacklistEmpty'),
  };

  const state = {
    theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    themePreference: 'system',
    info: null,
    history: [],
    currentResult: null,
    qrUrl: '',
    loading: false,
    maxUrlLength: DEFAULT_MAX_URL_LENGTH,
    publicMaxUrlLength: 1024,
    publicCreateDisabled: false,
    publicDefaultExpiry: '259200',
    adminCredential: null,
    adminRules: { whitelist: [], blacklist: [] },
    adminRulesBusy: false,
    adminRulesLoading: false,
    adminCreating: false,
    adminLimits: { enabled: true, daily: 300, ipHour: 10, ipDay: 30, maxUrl: 1024 },
    whitelistPermanentEnabled: true,
    publicWhitelistPermanentEnabled: true,
    permanentLinks: [],
    adminPermanentBusy: false,
    adminPermanentLoading: false,
  };

  let copyResetTimer = 0;
  let permanentConfirmTimer = 0;
  let pasteResetTimer = 0;
  let hintResetTimer = 0;

  /* ---------- storage & theme ---------- */

  function readStorage(key) {
    try {
      return localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (error) {
      return false;
    }
  }

  const THEME_LABELS = { system: '跟随系统', light: '浅色', dark: '深色' };

  function isThemePreference(value) {
    return value === 'system' || value === 'light' || value === 'dark';
  }

  function savedThemePreference() {
    const value = readStorage(THEME_KEY);
    return isThemePreference(value) ? value : null;
  }

  function systemPrefersDark() {
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function resolveTheme(preference) {
    if (preference === 'dark') return 'dark';
    if (preference === 'light') return 'light';
    return systemPrefersDark() ? 'dark' : 'light';
  }

  function applyTheme(preference, persist) {
    const nextPreference = isThemePreference(preference) ? preference : 'system';
    const resolved = resolveTheme(nextPreference);
    state.themePreference = nextPreference;
    state.theme = resolved;
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.dataset.themePreference = nextPreference;
    const label = '主题模式：' + THEME_LABELS[nextPreference];
    el.themeToggle.setAttribute('aria-label', label);
    el.themeToggle.title = label;
    if (el.themeColorMeta) el.themeColorMeta.setAttribute('content', resolved === 'dark' ? '#0b0b0b' : '#f4f4f1');
    el.themeOptions.forEach(function (option) {
      const active = option.dataset.themeOption === nextPreference;
      option.setAttribute('aria-checked', active ? 'true' : 'false');
      option.tabIndex = active ? 0 : -1;
    });
    if (persist) writeStorage(THEME_KEY, nextPreference);
  }

  function openThemeMenu() {
    el.themeMenu.hidden = false;
    el.themeToggle.setAttribute('aria-expanded', 'true');
    const active = el.themeOptions.find(function (option) {
      return option.getAttribute('aria-checked') === 'true';
    }) || el.themeOptions[0];
    if (active) active.focus();
  }

  function closeThemeMenu(returnFocus) {
    if (el.themeMenu.hidden) return;
    el.themeMenu.hidden = true;
    el.themeToggle.setAttribute('aria-expanded', 'false');
    if (returnFocus) el.themeToggle.focus();
  }

  function setupTheme() {
    applyTheme(savedThemePreference() || 'system', false);

    el.themeToggle.addEventListener('click', function () {
      if (el.themeMenu.hidden) openThemeMenu();
      else closeThemeMenu(true);
    });

    el.themeOptions.forEach(function (option) {
      option.addEventListener('click', function () {
        applyTheme(option.dataset.themeOption, true);
        closeThemeMenu(true);
      });
    });

    el.themeMenu.addEventListener('keydown', function (event) {
      const current = el.themeOptions.indexOf(document.activeElement);
      let next = null;
      if (event.key === 'ArrowDown') next = (current + 1 + el.themeOptions.length) % el.themeOptions.length;
      else if (event.key === 'ArrowUp') next = (current - 1 + el.themeOptions.length) % el.themeOptions.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = el.themeOptions.length - 1;
      if (next !== null) {
        event.preventDefault();
        el.themeOptions[next].focus();
      }
    });

    document.addEventListener('pointerdown', function (event) {
      const target = event.target;
      if (!el.themeMenu.hidden && target instanceof Element && !target.closest('.theme-control')) closeThemeMenu(false);
    });

    document.addEventListener('focusin', function (event) {
      const target = event.target;
      if (!el.themeMenu.hidden && target instanceof Element && !target.closest('.theme-control')) closeThemeMenu(false);
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !el.themeMenu.hidden) {
        event.preventDefault();
        closeThemeMenu(true);
      }
    });

    if (window.matchMedia) {
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = function () {
        if (state.themePreference === 'system') applyTheme('system', false);
      };
      if (typeof media.addEventListener === 'function') media.addEventListener('change', onChange);
      else if (typeof media.addListener === 'function') media.addListener(onChange);
    }
  }

  /* ---------- formatting ---------- */

  function isHttpUrl(value) {
    if (typeof value !== 'string') return false;
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch (error) {
      return false;
    }
  }

  function formatCopyrightYears(now) {
    const current = (now || new Date()).getFullYear();
    return current > FOOTER_FOUNDED_YEAR ? FOOTER_FOUNDED_YEAR + '-' + current : String(FOOTER_FOUNDED_YEAR);
  }

  function stripProtocol(value) {
    return String(value || '').replace(/^https?:\/\//i, '');
  }

  function pad(value) {
    return String(value).padStart(2, '0');
  }

  function formatClock(date) {
    return pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function formatDurationShort(milliseconds) {
    const seconds = Math.max(1, Math.ceil(milliseconds / 1000));
    if (seconds < 60) return seconds + ' 秒';
    const minutes = Math.ceil(seconds / 60);
    if (minutes < 60) return minutes + ' 分钟';
    const hours = Math.ceil(minutes / 60);
    if (hours < 24) return hours + ' 小时';
    const days = Math.ceil(hours / 24);
    if (days < 30) return days + ' 天';
    const months = Math.round(days / 30);
    if (months < 12) return months + ' 个月';
    return (days / 365).toFixed(days % 365 === 0 ? 0 : 1) + ' 年';
  }

  function formatResultExpiry(expiresAt) {
    if (expiresAt === null || expiresAt === undefined) return '永久有效';
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) return '已过期';
    const date = new Date(expiresAt);
    const now = new Date();
    const clock = formatClock(date);
    const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
    if (sameDay) return '有效至 ' + clock;
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    if (date.getFullYear() === tomorrow.getFullYear() && date.getMonth() === tomorrow.getMonth() && date.getDate() === tomorrow.getDate()) {
      return '有效至明天 ' + clock;
    }
    if (date.getFullYear() === now.getFullYear()) return '有效至 ' + (date.getMonth() + 1) + ' 月 ' + date.getDate() + ' 日 ' + clock;
    return '有效至 ' + date.getFullYear() + ' 年 ' + (date.getMonth() + 1) + ' 月 ' + date.getDate() + ' 日 ' + clock;
  }

  function formatHistoryExpiry(entry) {
    if (entry.expiresAt === null || entry.expiresAt === undefined) return '永久';
    const remaining = entry.expiresAt - Date.now();
    if (remaining <= 0) return '已过期';
    return formatDurationShort(remaining) + '后';
  }

  function formatHistoryTime(timestamp) {
    const diff = Math.max(0, Date.now() - timestamp);
    if (diff < 60 * 1000) return '刚刚';
    if (diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 24 * 60 * 60 * 1000) return Math.floor(diff / 3600000) + ' 小时前';
    const date = new Date(timestamp);
    const now = new Date();
    const clock = formatClock(date);
    if (date.getFullYear() === now.getFullYear()) return (date.getMonth() + 1) + ' 月 ' + date.getDate() + ' 日 ' + clock;
    return date.getFullYear() + '/' + (date.getMonth() + 1) + '/' + date.getDate();
  }

  function safeText(element, value) {
    element.textContent = value === null || value === undefined ? '' : String(value);
  }

  /* ---------- toast & clipboard ---------- */

  function showToast(message, type) {
    const toast = document.createElement('div');
    toast.className = 'toast' + (type === 'error' ? ' is-error' : '');
    const dot = document.createElement('span');
    dot.className = 'toast-dot';
    dot.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.textContent = message;
    toast.appendChild(dot);
    toast.appendChild(text);
    el.toastRegion.appendChild(toast);
    while (el.toastRegion.children.length > 2) el.toastRegion.firstElementChild.remove();
    window.setTimeout(function () {
      toast.classList.add('is-leaving');
      window.setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 260);
    }, 2500);
  }

  function copyWithSelection(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (error) {
      ok = false;
    }
    area.remove();
    return ok;
  }

  async function copyText(text) {
    if (!text) return false;
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (error) {
        // 权限被拒绝或页面不在安全上下文时，退回 execCommand。
      }
    }
    return copyWithSelection(text);
  }

  /* ---------- composer feedback ---------- */

  function setDefaultHint() {
    window.clearTimeout(hintResetTimer);
    el.urlHint.textContent = DEFAULT_HINT;
    el.urlHint.classList.remove('is-error', 'is-success');
    el.urlField.classList.remove('is-error');
    el.urlInput.removeAttribute('aria-invalid');
  }

  function setHint(message, type) {
    window.clearTimeout(hintResetTimer);
    el.urlHint.textContent = message;
    el.urlHint.classList.toggle('is-error', type === 'error');
    el.urlHint.classList.toggle('is-success', type === 'success');
    el.urlField.classList.toggle('is-error', type === 'error');
    if (type === 'error') el.urlInput.setAttribute('aria-invalid', 'true');
    else el.urlInput.removeAttribute('aria-invalid');
  }

  function shakeUrlField() {
    el.urlField.classList.remove('is-shaking');
    void el.urlField.offsetWidth;
    el.urlField.classList.add('is-shaking');
  }

  function syncClearButton() {
    el.clearUrlBtn.hidden = el.urlInput.value.length === 0;
  }

  function syncExpiryControls() {
    const authenticated = Boolean(state.adminCredential);
    const hasAlias = el.aliasInput.value.trim().length > 0;
    // 自定义后缀有效期只在高级创建填写了后缀后可用；公众默认有效期由后台单独保存。
    const customDisabled = !authenticated || !hasAlias;
    el.expirySelect.disabled = customDisabled;
    el.expirySelect.closest('.select-wrap').classList.toggle('is-disabled', customDisabled);
  }

  function setLoading(loading) {
    state.loading = loading;
    el.submitBtn.disabled = loading || state.publicCreateDisabled;
    el.submitBtn.classList.toggle('is-loading', loading);
    el.submitBtn.setAttribute('aria-busy', loading ? 'true' : 'false');
    el.submitLabel.textContent = loading ? '正在缩短…' : (state.publicCreateDisabled ? '公众创建已暂停' : '生成短链');
    el.submitArrow.hidden = loading;
    el.spinner.hidden = !loading;
  }

  function validateUrl(value, maxLength) {
    if (!value) return '请先输入要缩短的链接。';
    const limit = Number.isFinite(maxLength) ? maxLength : state.maxUrlLength;
    if (value.length > limit) return '链接过长，最多支持 ' + limit + ' 个字符。';
    let parsed;
    try {
      parsed = new URL(value);
    } catch (error) {
      return '链接格式不太对，请输入完整的网址。';
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '仅支持 http:// 或 https:// 开头的链接。';
    if (!parsed.hostname) return '链接缺少有效的域名。';
    if (parsed.username || parsed.password) return '链接中不能包含用户名或密码。';
    const targetHost = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    const currentHost = window.location.hostname.toLowerCase().replace(/\.+$/, '');
    if (targetHost === currentHost) return '不能把当前短链站点自身缩短为短链。';
    return '';
  }

  /* ---------- history ---------- */

  function normalizeHistoryItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (typeof raw.shortUrl !== 'string' || !isHttpUrl(raw.shortUrl)) return null;
    if (typeof raw.url !== 'string' || !isHttpUrl(raw.url)) return null;
    if (typeof raw.key !== 'string' || !raw.key) return null;
    return {
      key: raw.key,
      alias: typeof raw.alias === 'string' && raw.alias ? raw.alias : raw.key.replace(/^\//, ''),
      shortUrl: raw.shortUrl,
      url: raw.url,
      createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
      expiresAt: Number.isFinite(raw.expiresAt) ? raw.expiresAt : null,
    };
  }

  function loadHistory() {
    const raw = readStorage(HISTORY_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const seen = new Set();
      const result = [];
      for (const entry of parsed) {
        const normalized = normalizeHistoryItem(entry);
        if (!normalized || seen.has(normalized.key)) continue;
        seen.add(normalized.key);
        result.push(normalized);
        if (result.length >= MAX_HISTORY) break;
      }
      return result;
    } catch (error) {
      return [];
    }
  }

  function saveHistory() {
    return writeStorage(HISTORY_KEY, JSON.stringify(state.history));
  }

  function addHistory(entry) {
    const normalized = normalizeHistoryItem(entry);
    if (!normalized) return;
    state.history = [normalized].concat(state.history.filter(function (item) { return item.key !== normalized.key; })).slice(0, MAX_HISTORY);
    if (!saveHistory()) showToast('浏览器未允许本地存储，记录仅在当前页面保留。', 'error');
    renderHistory();
  }

  function removeHistory(key) {
    const next = state.history.filter(function (item) { return item.key !== key; });
    if (next.length === state.history.length) return;
    state.history = next;
    saveHistory();
    renderHistory();
    showToast('已从本地记录移除，原短链仍然有效。');
  }

  function buildEmptyHistory() {
    const box = document.createElement('div');
    box.className = 'history-empty';
    const icon = document.createElement('div');
    icon.className = 'history-empty-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
    const copy = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = '这里还空着，等你来开张。';
    const desc = document.createElement('span');
    desc.textContent = '生成的第一条短链会出现在这里，记录只保存在当前浏览器。';
    copy.appendChild(title);
    copy.appendChild(desc);
    box.appendChild(icon);
    box.appendChild(copy);
    return box;
  }

  function renderHistory() {
    el.historyList.replaceChildren();
    safeText(el.headerHistoryCount, state.history.length);
    el.clearHistoryBtn.hidden = state.history.length === 0;

    if (!state.history.length) {
      el.historyList.appendChild(buildEmptyHistory());
      return;
    }

    state.history.forEach(function (entry, index) {
      const fragment = el.historyItemTemplate.content.cloneNode(true);
      const item = fragment.querySelector('.history-item');
      const shortLink = fragment.querySelector('.history-short');
      const original = fragment.querySelector('.history-original');
      const badge = fragment.querySelector('.history-badge-letter');
      const time = fragment.querySelector('.history-time');
      const expiry = fragment.querySelector('.history-expiry');
      const removeButton = fragment.querySelector('.history-remove');
      const actions = fragment.querySelector('.history-actions');
      const expired = entry.expiresAt !== null && entry.expiresAt <= Date.now();

      item.style.animationDelay = Math.min(index, 6) * 45 + 'ms';
      if (expired) item.classList.add('is-expired');

      safeText(shortLink, stripProtocol(entry.shortUrl));
      shortLink.href = entry.shortUrl;
      shortLink.title = entry.shortUrl;
      safeText(original, stripProtocol(entry.url));
      original.title = entry.url;

      let letter = '';
      try {
        letter = new URL(entry.url).hostname.replace(/^www\./i, '').charAt(0);
      } catch (error) {
        letter = '#';
      }
      safeText(badge, letter || '#');
      safeText(time, formatHistoryTime(entry.createdAt));
      safeText(expiry, formatHistoryExpiry(entry));
      expiry.title = entry.expiresAt !== null ? formatResultExpiry(entry.expiresAt) : '永久有效';
      removeButton.setAttribute('aria-label', '从本地记录中移除 ' + stripProtocol(entry.shortUrl));

      removeButton.addEventListener('click', function () {
        removeHistory(entry.key);
      });

      actions.addEventListener('click', async function (event) {
        const button = event.target.closest('[data-action]');
        if (!button) return;
        const action = button.getAttribute('data-action');
        if (action === 'copy') {
          const ok = await copyText(entry.shortUrl);
          showToast(ok ? '短链已复制到剪贴板。' : '复制失败，请手动选择链接。', ok ? 'success' : 'error');
        } else if (action === 'qr') {
          openQr(entry.shortUrl);
        }
      });

      el.historyList.appendChild(fragment);
    });
  }

  /* ---------- result & QR ---------- */

  function handleSuccess(data) {
    const result = {
      key: data.key,
      alias: data.alias || String(data.key).replace(/^\//, ''),
      shortUrl: data.shortUrl,
      url: data.url,
      createdAt: Number.isFinite(data.createdAt) ? data.createdAt : Date.now(),
      expiresAt: Number.isFinite(data.expiresAt) ? data.expiresAt : null,
    };
    state.currentResult = result;

    safeText(el.shortUrlLink, stripProtocol(result.shortUrl));
    el.shortUrlLink.href = result.shortUrl;
    el.shortUrlLink.title = result.shortUrl;
    el.openBtn.href = result.url;
    safeText(el.resultExpiry, formatResultExpiry(result.expiresAt));
    el.resultExpiry.hidden = false;

    window.clearTimeout(copyResetTimer);
    el.copyBtn.classList.remove('is-copied');
    el.copyBtnLabel.textContent = '复制';
    el.copyBtn.setAttribute('aria-label', '复制短链');

    el.resultPanel.hidden = false;
    el.resultPanel.style.animation = 'none';
    void el.resultPanel.offsetWidth;
    el.resultPanel.style.animation = '';

    addHistory(result);
    setHint('生成成功，短链在下方。', 'success');
    showToast('短链生成成功。');

    window.requestAnimationFrame(function () {
      if (typeof el.resultPanel.focus === 'function') el.resultPanel.focus({ preventScroll: true });
      const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.resultPanel.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
    });
  }

  function drawQrCode(text) {
    if (typeof window.qrcode !== 'function') throw new Error('QR renderer is unavailable');
    const qrcode = window.qrcode;
    if (qrcode.stringToBytesFuncs && qrcode.stringToBytesFuncs['UTF-8']) qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    const code = qrcode(0, 'M');
    code.addData(text);
    code.make();

    const count = code.getModuleCount();
    const size = 1024;
    const margin = 4;
    const canvas = el.qrCanvas;
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = false;
    context.fillStyle = '#fffdf5';
    context.fillRect(0, 0, size, size);

    const total = count + margin * 2;
    const scale = Math.floor(size / total);
    const drawn = scale * total;
    const origin = Math.floor((size - drawn) / 2) + margin * scale;
    context.fillStyle = '#161813';
    for (let row = 0; row < count; row += 1) {
      for (let column = 0; column < count; column += 1) {
        if (code.isDark(row, column)) context.fillRect(origin + column * scale, origin + row * scale, scale, scale);
      }
    }
    canvas.setAttribute('aria-label', '短链二维码：' + text);
  }

  function openQr(url) {
    if (!url) return;
    try {
      drawQrCode(url);
    } catch (error) {
      showToast('二维码生成失败，请刷新页面后重试。', 'error');
      return;
    }
    state.qrUrl = url;
    safeText(el.qrUrl, url);
    if (!el.qrDialog.open) {
      if (typeof el.qrDialog.showModal === 'function') {
        try {
          el.qrDialog.showModal();
        } catch (error) {
          el.qrDialog.setAttribute('open', '');
        }
      } else {
        el.qrDialog.setAttribute('open', '');
      }
    }
    document.body.classList.add('dialog-open');
  }

  function closeQr() {
    if (el.qrDialog.open && typeof el.qrDialog.close === 'function') el.qrDialog.close();
    else el.qrDialog.removeAttribute('open');
    document.body.classList.remove('dialog-open');
  }

  function qrFileName(url) {
    let alias = 'shortlink';
    try {
      const segments = new URL(url).pathname.split('/').filter(Boolean);
      if (segments.length) alias = decodeURIComponent(segments[segments.length - 1]);
    } catch (error) {
      alias = 'shortlink';
    }
    alias = alias.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'shortlink';
    return '020-qr-' + alias + '.png';
  }

  function downloadQr() {
    if (!state.qrUrl) return;
    const filename = qrFileName(state.qrUrl);
    const saveBlob = function (blob) {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      showToast('二维码已保存为 PNG。');
    };
    if (typeof el.qrCanvas.toBlob === 'function') {
      el.qrCanvas.toBlob(function (blob) {
        if (blob) saveBlob(blob);
        else showToast('二维码导出失败，请稍后再试。', 'error');
      }, 'image/png');
    } else {
      showToast('当前浏览器不支持导出图片。', 'error');
    }
  }

  /* ---------- form events ---------- */

  function onUrlInput() {
    syncClearButton();
    if (el.urlHint.classList.contains('is-error') || el.urlHint.classList.contains('is-success')) setDefaultHint();
  }

  async function onPasteClick() {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      showToast('当前浏览器不支持读取剪贴板，请手动粘贴。', 'error');
      el.urlInput.focus();
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        showToast('剪贴板里没有可粘贴的文字。', 'error');
        return;
      }
      el.urlInput.value = text.trim();
      onUrlInput();
      el.urlInput.focus();
      el.pasteBtn.classList.add('is-pasted');
      const label = el.pasteBtn.querySelector('span');
      label.textContent = '已粘贴';
      window.clearTimeout(pasteResetTimer);
      pasteResetTimer = window.setTimeout(function () {
        el.pasteBtn.classList.remove('is-pasted');
        label.textContent = '粘贴';
      }, 1500);
    } catch (error) {
      showToast('无法读取剪贴板，请手动粘贴链接。', 'error');
      el.urlInput.focus();
    }
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (state.loading) return;
    const raw = el.urlInput.value.trim();
    const problem = validateUrl(raw, state.publicMaxUrlLength);
    if (problem) {
      setHint(problem, 'error');
      shakeUrlField();
      el.urlInput.focus();
      return;
    }

    // 主页面始终是公众通道，不携带任何管理员凭证；高级创建只存在于登录后的管理后台。
    const payload = { url: raw };
    setLoading(true);
    try {
      let response;
      try {
        response = await fetch('/api/shorten', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify(payload),
        });
      } catch (networkError) {
        const error = new Error('网络连接失败，请检查网络后重试。');
        error.isApiError = true;
        error.code = 'NETWORK_ERROR';
        throw error;
      }
      let data = null;
      try {
        data = await response.json();
      } catch (parseError) {
        data = null;
      }
      if (!response.ok || !data || data.ok !== true) {
        const error = new Error((data && data.error) || '请求失败（' + response.status + '），请稍后再试。');
        error.isApiError = true;
        error.code = data && data.code ? data.code : 'HTTP_' + response.status;
        error.status = response.status;
        throw error;
      }
      handleSuccess(data);
    } catch (error) {
      const message = error && error.isApiError ? error.message : '网络开小差了，请稍后再试。';
      if (error && error.code === 'PUBLIC_CREATE_DISABLED') {
        state.publicCreateDisabled = true;
        el.statusText.textContent = '公众创建暂已暂停';
      }
      setHint(message, 'error');
      showToast(message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function onCopyResult() {
    if (!state.currentResult) return;
    const ok = await copyText(state.currentResult.shortUrl);
    if (!ok) {
      showToast('复制失败，请手动选择链接复制。', 'error');
      return;
    }
    el.copyBtn.classList.add('is-copied');
    el.copyBtnLabel.textContent = '已复制';
    el.copyBtn.setAttribute('aria-label', '短链已复制');
    window.clearTimeout(copyResetTimer);
    copyResetTimer = window.setTimeout(function () {
      el.copyBtn.classList.remove('is-copied');
      el.copyBtnLabel.textContent = '复制';
      el.copyBtn.setAttribute('aria-label', '复制短链');
    }, 1900);
    showToast('短链已复制到剪贴板。');
  }

  async function onClearHistory() {
    if (!state.history.length) return;
    state.history = [];
    saveHistory();
    renderHistory();
    showToast('已清空本地记录，已生成的短链不受影响。');
  }

  /* ---------- admin session & cloud domain rules ---------- */

  function dialogIsOpen(dialog) {
    return Boolean(dialog && (dialog.open || dialog.hasAttribute('open')));
  }

  function syncDialogLock() {
    const open = dialogIsOpen(el.qrDialog) || dialogIsOpen(el.adminLoginDialog) || dialogIsOpen(el.adminConsoleDialog);
    document.body.classList.toggle('dialog-open', open);
  }

  function openDialog(dialog) {
    if (dialogIsOpen(dialog)) return;
    if (typeof dialog.showModal === 'function') {
      try {
        dialog.showModal();
      } catch (error) {
        dialog.setAttribute('open', '');
      }
    } else {
      dialog.setAttribute('open', '');
    }
    syncDialogLock();
  }

  function closeDialog(dialog) {
    if (!dialogIsOpen(dialog)) return;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
    syncDialogLock();
  }

  function showAdminLoginError(message) {
    el.adminLoginError.textContent = message || '';
    el.adminLoginError.hidden = !message;
  }

  function resetAdminPasswordVisibility() {
    el.adminPasswordInput.type = 'password';
    el.adminPasswordToggle.closest('.password-field').classList.remove('is-visible');
    el.adminPasswordToggle.setAttribute('aria-label', '显示密码');
    el.adminPasswordToggle.title = '显示或隐藏密码';
  }

  function showAdminCreateError(message) {
    el.adminCreateError.textContent = message || '';
    el.adminCreateError.hidden = !message;
  }

  function resetAdminCreateForm() {
    el.adminUrlInput.value = '';
    el.aliasInput.value = '';
    el.overwriteToggle.checked = false;
    el.expirySelect.value = '0';
    showAdminCreateError('');
    syncExpiryControls();
  }

  function setAdminCreating(busy) {
    state.adminCreating = busy;
    el.adminCreateBtn.disabled = busy;
    el.adminCreateBtn.textContent = busy ? '正在生成…' : '生成管理员短链';
  }

  function showAdminLimitError(message) {
    el.adminLimitError.textContent = message || '';
    el.adminLimitError.hidden = !message;
  }

  function applyPublicWhitelistPolicy(enabled) {
    state.publicWhitelistPermanentEnabled = enabled !== false;
    el.whitelistPolicySuffix.hidden = !state.publicWhitelistPermanentEnabled;
  }

  function applyPublicAvailability(enabled) {
    state.publicCreateDisabled = !enabled;
    if (!enabled) {
      el.statusText.textContent = '公众创建暂已暂停';
    } else if (state.info && state.info.demoMode) {
      el.statusText.textContent = '演示模式 · 即刻可用';
    } else if (state.info) {
      el.statusText.textContent = '服务在线 · 即刻可用';
    }
    setLoading(state.loading);
  }

  function applyAdminLimits(data) {
    if (typeof data.whitelistPermanentEnabled === 'boolean') state.whitelistPermanentEnabled = data.whitelistPermanentEnabled;
    el.whitelistPermanentToggle.checked = state.whitelistPermanentEnabled;
    applyPublicWhitelistPolicy(state.whitelistPermanentEnabled);
    safeText(el.whitelistModeBadge, state.whitelistPermanentEnabled ? '永久有效' : '仅管理员永久');
    safeText(el.whitelistDescription, state.whitelistPermanentEnabled
      ? '命中的域名及其子域名生成的短链永久有效；移除域名会立即删除该域名下已有的全部短链记录。'
      : '命中的域名仍允许公众创建，但公众短链按公众默认有效期过期；仅管理员后台创建的白名单短链保持永久。移除域名仍会清除全部旧记录。');
    if (typeof data.publicCreateEnabled === 'boolean') state.adminLimits.enabled = data.publicCreateEnabled;
    if (Number.isFinite(data.publicDailyLimit)) state.adminLimits.daily = data.publicDailyLimit;
    if (Number.isFinite(data.publicIpHourLimit)) state.adminLimits.ipHour = data.publicIpHourLimit;
    if (Number.isFinite(data.publicIpDayLimit)) state.adminLimits.ipDay = data.publicIpDayLimit;
    if (Number.isFinite(data.publicMaxUrlLength)) state.adminLimits.maxUrl = data.publicMaxUrlLength;
    const used = Number.isFinite(data.publicDailyUsed) ? data.publicDailyUsed : 0;
    state.adminLimits.used = used;
    if (Number.isFinite(data.maxUrlLength) && data.maxUrlLength > 0) {
      state.maxUrlLength = data.maxUrlLength;
      el.adminUrlInput.maxLength = data.maxUrlLength;
    }
    el.publicCreateEnabledToggle.checked = state.adminLimits.enabled;
    el.publicDailyLimit.value = String(state.adminLimits.daily);
    el.publicMaxUrlLength.max = String(state.maxUrlLength);
    el.publicMaxUrlLength.value = String(state.adminLimits.maxUrl);
    el.publicIpHourLimit.value = String(state.adminLimits.ipHour);
    el.publicIpDayLimit.value = String(state.adminLimits.ipDay);
    const limitText = state.adminLimits.daily > 0 ? '全站每日上限 ' + state.adminLimits.daily + ' 条' : '全站每日不限量';
    safeText(el.publicUsageStatus, '今日公众已创建：' + used + ' 条 · ' + limitText + '（北京时间 0 点重置）');
    state.publicMaxUrlLength = state.adminLimits.maxUrl;
    el.urlInput.maxLength = state.publicMaxUrlLength;
    applyPublicAvailability(state.adminLimits.enabled);
  }

  function formatPermanentTimestamp(timestamp) {
    if (!Number.isFinite(timestamp) || timestamp <= 0) return '创建时间未知';
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return '创建时间未知';
    const pad = function (value) { return String(value).padStart(2, '0'); };
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function permanentSourceLabel(source) {
    if (source === 'whitelist') return '白名单永久';
    if (source === 'admin') return '管理员创建';
    if (source === 'config') return '公众永久设置';
    if (source === 'legacy') return '历史遗留';
    return '永久有效';
  }

  function showAdminPermanentError(message) {
    el.adminPermanentError.textContent = message || '';
    el.adminPermanentError.hidden = !message;
  }

  function resetPermanentConfirm() {
    window.clearTimeout(permanentConfirmTimer);
    delete el.permanentClearBtn.dataset.confirm;
    el.permanentClearBtn.classList.remove('is-confirming');
    el.permanentClearBtn.textContent = '清除全部永久链接';
  }

  function renderPermanentLinks() {
    const links = state.permanentLinks;
    const query = el.permanentSearchInput.value.trim().toLowerCase();
    const filtered = query ? links.filter(function (item) {
      return String(item.alias || '').toLowerCase().includes(query) || String(item.url || '').toLowerCase().includes(query);
    }) : links;
    el.permanentCount.textContent = links.length + ' 条';
    el.permanentList.replaceChildren();
    if (state.adminPermanentLoading) {
      el.permanentCount.textContent = '读取中…';
      el.permanentEmpty.hidden = false;
      el.permanentEmpty.textContent = '正在读取永久链接…';
      el.permanentClearBtn.disabled = true;
      resetPermanentConfirm();
      return;
    }
    filtered.forEach(function (item) {
      const row = document.createElement('li');
      row.className = 'permanent-item';
      const main = document.createElement('div');
      main.className = 'permanent-main';
      const alias = document.createElement('span');
      alias.className = 'permanent-alias';
      alias.textContent = '/' + item.alias;
      const url = document.createElement('span');
      url.className = 'permanent-url';
      url.textContent = item.url;
      url.title = item.url;
      const meta = document.createElement('div');
      meta.className = 'permanent-meta';
      const source = document.createElement('span');
      source.className = 'permanent-tag';
      source.textContent = permanentSourceLabel(item.source);
      const created = document.createElement('span');
      created.textContent = formatPermanentTimestamp(item.createdAt);
      meta.appendChild(source);
      meta.appendChild(created);
      main.appendChild(alias);
      main.appendChild(url);
      main.appendChild(meta);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'permanent-delete';
      remove.textContent = state.adminPermanentBusy ? '处理中…' : '删除';
      remove.disabled = state.adminPermanentBusy;
      remove.setAttribute('aria-label', '删除永久短链 ' + item.alias);
      remove.addEventListener('click', function () { onPermanentDelete(item.alias); });
      row.appendChild(main);
      row.appendChild(remove);
      el.permanentList.appendChild(row);
    });
    el.permanentEmpty.hidden = filtered.length > 0;
    el.permanentEmpty.textContent = links.length === 0 ? '暂无永久链接' : '没有匹配的永久链接';
    el.permanentClearBtn.disabled = state.adminPermanentBusy || links.length === 0;
    if (links.length === 0) resetPermanentConfirm();
  }

  function setAdminPermanentBusy(busy) {
    state.adminPermanentBusy = busy;
    renderPermanentLinks();
  }

  async function loadPermanentLinks() {
    state.adminPermanentLoading = true;
    renderPermanentLinks();
    try {
      const data = await adminFetch('/api/admin/permanent');
      state.permanentLinks = Array.isArray(data.items) ? data.items.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); }) : [];
    } catch (error) {
      if (isAdminAuthError(error)) {
        state.adminPermanentLoading = false;
        expireAdminSession(error.message);
        return;
      }
      state.permanentLinks = [];
      showAdminPermanentError(error && error.message ? error.message : '读取永久链接失败，请稍后重试。');
    } finally {
      state.adminPermanentLoading = false;
      if (state.adminCredential) renderPermanentLinks();
    }
  }

  async function onPermanentDelete(alias) {
    if (state.adminPermanentBusy || !state.adminCredential) return;
    resetPermanentConfirm();
    showAdminPermanentError('');
    setAdminPermanentBusy(true);
    try {
      const data = await adminFetch('/api/admin/permanent', { method: 'POST', body: JSON.stringify({ action: 'delete', alias: alias }) });
      state.permanentLinks = state.permanentLinks.filter(function (item) { return item.alias !== alias; });
      showToast(data.deleted ? '已删除永久短链 /' + alias + '，立即失效。' : '该永久短链已不存在，列表已更新。');
    } catch (error) {
      if (isAdminAuthError(error)) {
        expireAdminSession(error.code === 'ADMIN_DISABLED' ? error.message : '管理员登录已失效，请重新登录。');
      } else {
        showAdminPermanentError(error && error.message ? error.message : '删除永久短链失败，请稍后重试。');
      }
    } finally {
      setAdminPermanentBusy(false);
    }
  }

  async function clearAllPermanentLinks() {
    if (state.adminPermanentBusy || !state.adminCredential || state.permanentLinks.length === 0) return;
    resetPermanentConfirm();
    showAdminPermanentError('');
    setAdminPermanentBusy(true);
    try {
      const data = await adminFetch('/api/admin/permanent', { method: 'POST', body: JSON.stringify({ action: 'clear', confirm: true }) });
      const deleted = Number.isFinite(data.deletedRecords) ? data.deletedRecords : state.permanentLinks.length;
      state.permanentLinks = [];
      showToast('已清除全部永久短链，共删除 ' + deleted + ' 条。');
    } catch (error) {
      if (isAdminAuthError(error)) {
        expireAdminSession(error.code === 'ADMIN_DISABLED' ? error.message : '管理员登录已失效，请重新登录。');
      } else {
        showAdminPermanentError(error && error.message ? error.message : '清除永久短链失败，请稍后重试。');
      }
    } finally {
      setAdminPermanentBusy(false);
    }
  }

  function onPermanentClearClick() {
    if (state.adminPermanentBusy || state.adminPermanentLoading || state.permanentLinks.length === 0) return;
    const button = el.permanentClearBtn;
    if (button.dataset.confirm === 'true') {
      clearAllPermanentLinks();
      return;
    }
    button.dataset.confirm = 'true';
    button.classList.add('is-confirming');
    button.textContent = '再次点击确认清除全部';
    window.clearTimeout(permanentConfirmTimer);
    permanentConfirmTimer = window.setTimeout(resetPermanentConfirm, 5000);
  }

  function renderPublicTtlControl(seconds, milliseconds) {
    const normalizedSeconds = Number.isFinite(seconds) && seconds >= 0 ? Math.floor(seconds) : 0;
    const normalizedMs = Number.isFinite(milliseconds) && milliseconds >= 0 ? milliseconds : normalizedSeconds * 1000;
    const value = String(normalizedSeconds);
    const label = normalizedMs > 0 ? formatDurationShort(normalizedMs) : '永久有效';
    let option = Array.from(el.publicTtlSelect.options).find(function (item) { return item.value === value; });
    if (!option) {
      option = document.createElement('option');
      option.value = value;
      el.publicTtlSelect.appendChild(option);
    }
    option.textContent = label;
    el.publicTtlSelect.value = value;
    state.publicDefaultExpiry = value;
    if (state.info) state.info.defaultTtlMs = normalizedMs;
    safeText(el.publicTtlStatus, '当前生效：' + label);
    safeText(el.publicDefaultLabel, label);
  }

  function applyAdminSessionUI() {
    const authenticated = Boolean(state.adminCredential);
    el.adminEntryBtn.classList.toggle('is-authenticated', authenticated);
    el.adminEntryBtn.setAttribute('aria-label', authenticated ? '打开管理后台' : '管理员登录');
    el.adminEntryBtn.title = authenticated ? '打开管理后台' : '管理员登录';
    safeText(el.adminEntryLabel, authenticated ? '管理后台' : '管理员登录');
    if (!authenticated) resetAdminCreateForm();
    syncExpiryControls();
  }

  function renderRuleList(kind, domains) {
    const whitelist = kind === 'whitelist';
    const list = whitelist ? el.whitelistList : el.blacklistList;
    const empty = whitelist ? el.whitelistEmpty : el.blacklistEmpty;
    list.replaceChildren();
    if (state.adminRulesLoading) {
      empty.hidden = false;
      empty.textContent = '正在读取云端名单…';
      return;
    }
    domains.forEach(function (domain) {
      const item = document.createElement('li');
      item.className = 'rule-item';
      const text = document.createElement('span');
      text.className = 'rule-domain';
      text.textContent = domain;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'rule-remove';
      remove.textContent = '×';
      remove.title = '从' + (whitelist ? '白名单' : '黑名单') + '移除 ' + domain;
      remove.setAttribute('aria-label', '从' + (whitelist ? '白名单' : '黑名单') + '移除 ' + domain);
      remove.disabled = state.adminRulesBusy;
      remove.addEventListener('click', function () {
        onRuleRemove(kind, domain);
      });
      item.appendChild(text);
      item.appendChild(remove);
      list.appendChild(item);
    });
    empty.hidden = domains.length > 0;
    empty.textContent = whitelist ? '暂无白名单域名' : '暂无黑名单域名';
  }

  function renderAdminRules() {
    renderRuleList('whitelist', state.adminRules.whitelist);
    renderRuleList('blacklist', state.adminRules.blacklist);
  }

  function setAdminRulesBusy(busy) {
    state.adminRulesBusy = busy;
    el.whitelistInput.disabled = busy;
    el.blacklistInput.disabled = busy;
    el.whitelistAddBtn.disabled = busy;
    el.blacklistAddBtn.disabled = busy;
    el.publicTtlSelect.disabled = busy;
    el.publicTtlSaveBtn.disabled = busy;
    el.publicCreateEnabledToggle.disabled = busy;
    el.whitelistPermanentToggle.disabled = busy;
    el.publicDailyLimit.disabled = busy;
    el.publicMaxUrlLength.disabled = busy;
    el.publicIpHourLimit.disabled = busy;
    el.publicIpDayLimit.disabled = busy;
    el.adminLimitSaveBtn.disabled = busy;
    renderAdminRules();
  }

  function endAdminSession() {
    state.adminCredential = null;
    state.adminRules = { whitelist: [], blacklist: [] };
    state.adminRulesBusy = false;
    state.adminRulesLoading = false;
    state.adminPermanentBusy = false;
    state.adminPermanentLoading = false;
    state.permanentLinks = [];
    el.adminPasswordInput.value = '';
    showAdminLoginError('');
    showAdminLimitError('');
    showAdminPermanentError('');
    resetPermanentConfirm();
    resetAdminPasswordVisibility();
    if (dialogIsOpen(el.adminConsoleDialog)) closeDialog(el.adminConsoleDialog);
    applyAdminSessionUI();
    renderAdminRules();
    renderPermanentLinks();
  }

  function openAdminLogin(message) {
    if (state.adminCredential) {
      openAdminConsole();
      return;
    }
    el.adminPasswordInput.value = '';
    resetAdminPasswordVisibility();
    showAdminLoginError(message || '');
    openDialog(el.adminLoginDialog);
    window.requestAnimationFrame(function () {
      el.adminPasswordInput.focus();
    });
  }

  async function adminFetch(path, options) {
    const settings = options || {};
    const headers = { Accept: 'application/json' };
    if (settings.body) headers['Content-Type'] = 'application/json';
    if (state.adminCredential) headers.Authorization = 'Bearer ' + state.adminCredential;
    let response;
    try {
      response = await fetch(path, { method: settings.method || 'GET', headers: headers, body: settings.body });
    } catch (networkError) {
      const error = new Error('网络连接失败，请检查网络后重试。');
      error.isApiError = true;
      error.code = 'NETWORK_ERROR';
      throw error;
    }
    let data = null;
    try {
      data = await response.json();
    } catch (parseError) {
      data = null;
    }
    if (!response.ok || !data || data.ok !== true) {
      const error = new Error((data && data.error) || '请求失败（' + response.status + '），请稍后再试。');
      error.isApiError = true;
      error.code = data && data.code ? data.code : 'HTTP_' + response.status;
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function isAdminAuthError(error) {
    return Boolean(error && (error.code === 'INVALID_PASSWORD' || error.code === 'ADMIN_REQUIRED' || error.code === 'ADMIN_DISABLED'));
  }

  function expireAdminSession(message) {
    endAdminSession();
    openAdminLogin(message || '管理员登录已失效，请重新登录。');
  }

  async function onAdminLoginSubmit(event) {
    event.preventDefault();
    if (el.adminLoginSubmit.disabled) return;
    const password = el.adminPasswordInput.value;
    if (!password) {
      showAdminLoginError('请输入管理员密码。');
      el.adminPasswordInput.focus();
      return;
    }
    el.adminLoginSubmit.disabled = true;
    el.adminLoginSubmit.textContent = '验证中…';
    showAdminLoginError('');
    try {
      await adminFetch('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: password }) });
      state.adminCredential = password;
      el.adminPasswordInput.value = '';
      resetAdminPasswordVisibility();
      showAdminLoginError('');
      closeDialog(el.adminLoginDialog);
      applyAdminSessionUI();
      showToast('管理员登录成功。');
      openAdminConsole();
    } catch (error) {
      if (error && error.code === 'ADMIN_DISABLED') {
        showAdminLoginError(error.message || '当前站点未启用管理员功能。');
      } else {
        showAdminLoginError(error && error.message ? error.message : '登录失败，请稍后再试。');
      }
    } finally {
      el.adminLoginSubmit.disabled = false;
      el.adminLoginSubmit.textContent = '进入后台';
    }
  }

  async function loadAdminRules() {
    state.adminRulesLoading = true;
    setAdminRulesBusy(true);
    try {
      const data = await adminFetch('/api/admin/settings');
      state.adminRules = {
        whitelist: Array.isArray(data.whitelist) ? data.whitelist : [],
        blacklist: Array.isArray(data.blacklist) ? data.blacklist : [],
      };
      if (Number.isFinite(data.publicTtlSeconds) && data.publicTtlSeconds >= 0) {
        renderPublicTtlControl(data.publicTtlSeconds, Number.isFinite(data.publicTtlMs) ? data.publicTtlMs : data.publicTtlSeconds * 1000);
      }
      applyAdminLimits(data);
      showAdminLimitError('');
    } catch (error) {
      if (isAdminAuthError(error)) {
        state.adminRulesLoading = false;
        expireAdminSession(error.message);
        return;
      }
      showToast(error && error.message ? error.message : '读取管理员设置失败。', 'error');
    } finally {
      state.adminRulesLoading = false;
      if (state.adminCredential) setAdminRulesBusy(false);
    }
  }

  async function openAdminConsole() {
    if (!state.adminCredential) {
      openAdminLogin();
      return;
    }
    if (!el.adminUrlInput.value.trim() && el.urlInput.value.trim()) el.adminUrlInput.value = el.urlInput.value.trim();
    el.adminUrlInput.maxLength = state.maxUrlLength;
    showAdminCreateError('');
    syncExpiryControls();
    showAdminLimitError('');
    showAdminPermanentError('');
    openDialog(el.adminConsoleDialog);
    await loadAdminRules();
    if (state.adminCredential) await loadPermanentLinks();
  }

  async function onAdminCreateSubmit(event) {
    event.preventDefault();
    if (state.adminCreating || !state.adminCredential) return;
    const raw = el.adminUrlInput.value.trim();
    const problem = validateUrl(raw, state.maxUrlLength);
    if (problem) {
      showAdminCreateError(problem);
      el.adminUrlInput.focus();
      return;
    }
    const payload = { url: raw };
    const alias = el.aliasInput.value.trim();
    if (alias) {
      // 自定义后缀：默认永久，也可选择其他有效期；管理员凭证只通过 Authorization 头发送。
      payload.key = alias;
      payload.expiresIn = Number(el.expirySelect.value) || 0;
      if (el.overwriteToggle.checked) payload.overwrite = true;
    }
    setAdminCreating(true);
    showAdminCreateError('');
    try {
      const data = await adminFetch('/api/shorten', { method: 'POST', body: JSON.stringify(payload) });
      closeDialog(el.adminConsoleDialog);
      resetAdminCreateForm();
      handleSuccess(data);
    } catch (error) {
      if (isAdminAuthError(error)) {
        expireAdminSession(error.code === 'ADMIN_DISABLED' ? error.message : '管理员登录已失效，请重新登录。');
      } else {
        showAdminCreateError(error && error.message ? error.message : '生成短链失败，请稍后再试。');
        if (error && (error.code === 'INVALID_ALIAS' || error.code === 'RESERVED_ALIAS' || error.code === 'ALIAS_TAKEN')) {
          el.aliasInput.focus();
          el.aliasInput.select();
        }
      }
    } finally {
      setAdminCreating(false);
    }
  }

  function logoutAdmin(notify) {
    endAdminSession();
    if (notify) showToast('已退出管理员登录。');
  }

  async function persistAdminRules(nextWhitelist, nextBlacklist, nextPublicTtlSeconds, context, nextLimits, nextWhitelistPermanent) {
    if (state.adminRulesBusy || !state.adminCredential) return false;
    setAdminRulesBusy(true);
    try {
      const ttlSeconds = nextPublicTtlSeconds === undefined ? Number(state.publicDefaultExpiry) : nextPublicTtlSeconds;
      const limits = nextLimits || state.adminLimits;
      const whitelistPermanent = nextWhitelistPermanent === undefined ? state.whitelistPermanentEnabled : nextWhitelistPermanent;
      const data = await adminFetch('/api/admin/settings', {
        method: 'POST',
        body: JSON.stringify({
          whitelist: nextWhitelist,
          blacklist: nextBlacklist,
          publicTtlSeconds: ttlSeconds,
          publicCreateEnabled: limits.enabled,
          whitelistPermanentEnabled: whitelistPermanent,
          publicDailyLimit: limits.daily,
          publicIpHourLimit: limits.ipHour,
          publicIpDayLimit: limits.ipDay,
          publicMaxUrlLength: limits.maxUrl,
        }),
      });
      state.adminRules = {
        whitelist: Array.isArray(data.whitelist) ? data.whitelist : [],
        blacklist: Array.isArray(data.blacklist) ? data.blacklist : [],
      };
      if (Number.isFinite(data.publicTtlSeconds) && data.publicTtlSeconds >= 0) {
        renderPublicTtlControl(data.publicTtlSeconds, Number.isFinite(data.publicTtlMs) ? data.publicTtlMs : data.publicTtlSeconds * 1000);
      }
      applyAdminLimits(data);
      let message = '管理员设置已保存。';
      if (context === 'whitelist-permanent') {
        if (data.whitelistPermanentEnabled === false) {
          const purged = Number.isFinite(data.removedWhitelistPermanentRecords) ? data.removedWhitelistPermanentRecords : 0;
          message = purged > 0
            ? '已关闭白名单公众永久，并立即清理 ' + purged + ' 条旧公众永久短链；之后公众短链按默认有效期过期。'
            : '已关闭白名单公众永久；之后白名单的公众短链按默认有效期过期，管理员创建的仍为永久。';
        } else {
          message = '已开启白名单公众永久；之后命中白名单的公众短链也会永久有效。';
        }
      } else if (context === 'ttl') {
        const label = Number.isFinite(data.publicTtlMs) && data.publicTtlMs > 0 ? formatDurationShort(data.publicTtlMs) : '永久有效';
        message = '公众短链默认有效期已更新为 ' + label + '，所有新生成的普通短链立即生效。';
      } else if (context === 'limits') {
        showAdminLimitError('');
        message = data.publicCreateEnabled === false
          ? '公开创建限制已保存，公众创建已暂停，管理员后台不受影响。'
          : '公开创建限制已保存，新的公众请求立即按新规则执行。';
      } else if (Array.isArray(data.removedWhitelist) && data.removedWhitelist.length > 0) {
        message = data.deletedRecords > 0
          ? '已移出白名单，并立即删除 ' + data.deletedRecords + ' 条相关短链。'
          : '已移出白名单，该域名下没有需要清除的旧短链。';
      } else if (Array.isArray(data.addedBlacklist) && data.addedBlacklist.length > 0) {
        message = data.deletedRecords > 0
          ? '已加入黑名单，并立即清除 ' + data.deletedRecords + ' 条已有短链。'
          : '已加入黑名单，该域名及其子域名现在禁止创建短链。';
      } else if (data.deletedRecords > 0) {
        message = '域名规则已保存，并立即删除 ' + data.deletedRecords + ' 条相关短链。';
      }
      if (data.deletedRecords > 0) await loadPermanentLinks();
      showToast(message);
      return true;
    } catch (error) {
      if (isAdminAuthError(error)) {
        expireAdminSession(error.code === 'ADMIN_DISABLED' ? error.message : '管理员登录已失效，请重新登录。');
      } else if (context === 'limits') {
        showAdminLimitError(error && error.message ? error.message : '保存创建限制失败，请稍后再试。');
      } else {
        showToast(error && error.message ? error.message : '保存管理员设置失败。', 'error');
      }
      return false;
    } finally {
      if (state.adminCredential) setAdminRulesBusy(false);
    }
  }

  async function onWhitelistPermanentChange() {
    if (state.adminRulesBusy || !state.adminCredential) return;
    const desired = el.whitelistPermanentToggle.checked;
    const saved = await persistAdminRules(state.adminRules.whitelist.slice(), state.adminRules.blacklist.slice(), undefined, 'whitelist-permanent', undefined, desired);
    if (!saved) el.whitelistPermanentToggle.checked = state.whitelistPermanentEnabled;
  }

  async function onPublicTtlSubmit(event) {
    event.preventDefault();
    if (state.adminRulesBusy || !state.adminCredential) return;
    const seconds = Number(el.publicTtlSelect.value) || 0;
    await persistAdminRules(state.adminRules.whitelist.slice(), state.adminRules.blacklist.slice(), seconds, 'ttl');
  }

  async function onPublicLimitSubmit(event) {
    event.preventDefault();
    if (state.adminRulesBusy || !state.adminCredential) return;
    showAdminLimitError('');
    const limits = {
      enabled: el.publicCreateEnabledToggle.checked,
      daily: el.publicDailyLimit.value.trim(),
      ipHour: el.publicIpHourLimit.value.trim(),
      ipDay: el.publicIpDayLimit.value.trim(),
      maxUrl: el.publicMaxUrlLength.value.trim(),
    };
    await persistAdminRules(state.adminRules.whitelist.slice(), state.adminRules.blacklist.slice(), undefined, 'limits', limits);
  }

  async function onRuleAdd(kind, event) {
    event.preventDefault();
    if (state.adminRulesBusy || !state.adminCredential) return;
    const whitelist = kind === 'whitelist';
    const input = whitelist ? el.whitelistInput : el.blacklistInput;
    const domain = input.value.trim();
    if (!domain) {
      showToast('请输入要加入' + (whitelist ? '白名单' : '黑名单') + '的域名。', 'error');
      input.focus();
      return;
    }
    const nextWhitelist = state.adminRules.whitelist.slice();
    const nextBlacklist = state.adminRules.blacklist.slice();
    const target = whitelist ? nextWhitelist : nextBlacklist;
    if (!target.includes(domain.toLowerCase())) target.push(domain);
    const saved = await persistAdminRules(nextWhitelist, nextBlacklist);
    if (saved) input.value = '';
  }

  async function onRuleRemove(kind, domain) {
    if (state.adminRulesBusy || !state.adminCredential) return;
    const whitelist = kind === 'whitelist';
    const nextWhitelist = whitelist
      ? state.adminRules.whitelist.filter(function (item) { return item !== domain; })
      : state.adminRules.whitelist.slice();
    const nextBlacklist = whitelist
      ? state.adminRules.blacklist.slice()
      : state.adminRules.blacklist.filter(function (item) { return item !== domain; });
    await persistAdminRules(nextWhitelist, nextBlacklist);
  }

  /* ---------- startup ---------- */

  async function loadInfo() {
    try {
      const response = await fetch('/api/info', { headers: { 'Accept': 'application/json' } });
      if (!response.ok) throw new Error('info request failed');
      const info = await response.json();
      if (!info || info.ok !== true) throw new Error('invalid info payload');
      state.info = info;
      if (Number.isFinite(info.maxUrlLength) && info.maxUrlLength > 0) {
        state.maxUrlLength = info.maxUrlLength;
        el.adminUrlInput.maxLength = info.maxUrlLength;
      }
      if (Number.isFinite(info.publicMaxUrlLength) && info.publicMaxUrlLength > 0) {
        state.publicMaxUrlLength = info.publicMaxUrlLength;
        el.publicMaxUrlLength.max = String(state.maxUrlLength);
      }
      el.urlInput.maxLength = state.publicMaxUrlLength;
      if (Number.isFinite(info.defaultTtlMs) && info.defaultTtlMs >= 0) {
        renderPublicTtlControl(Math.floor(info.defaultTtlMs / 1000), info.defaultTtlMs);
      }
      if (info.demoMode) {
        el.statusText.textContent = '演示模式 · 即刻可用';
        if (info.notice) {
          el.noticeText.textContent = info.notice;
          el.noticeBar.hidden = false;
        } else {
          el.noticeBar.hidden = true;
        }
      } else {
        el.statusText.textContent = '服务在线 · 即刻可用';
        el.noticeBar.hidden = true;
      }
      applyPublicWhitelistPolicy(info.whitelistPermanentEnabled !== false);
      applyPublicAvailability(info.publicCreateEnabled !== false);
      if (info.adminEnabled === false) {
        el.adminNote.textContent = '当前站点未启用管理员登录，高级创建、公开创建限制与云端设置暂不可用。';
        el.adminNote.classList.add('is-warning');
      }
    } catch (error) {
      el.statusText.textContent = '状态未知 · 仍可尝试';
      el.statusText.parentElement.classList.add('is-offline');
    }
  }

  function bindEvents() {
    el.urlInput.addEventListener('input', onUrlInput);
    el.clearUrlBtn.addEventListener('click', function () {
      el.urlInput.value = '';
      onUrlInput();
      setDefaultHint();
      el.urlInput.focus();
    });
    el.pasteBtn.addEventListener('click', onPasteClick);

    el.aliasInput.addEventListener('input', syncExpiryControls);
    el.adminUrlInput.addEventListener('input', function () {
      showAdminCreateError('');
    });
    el.adminCreateForm.addEventListener('submit', onAdminCreateSubmit);

    el.adminEntryBtn.addEventListener('click', function () {
      if (state.adminCredential) openAdminConsole();
      else openAdminLogin();
    });
    el.adminLoginForm.addEventListener('submit', onAdminLoginSubmit);
    el.adminPasswordInput.addEventListener('input', function () {
      showAdminLoginError('');
    });
    el.adminPasswordToggle.addEventListener('click', function () {
      const visible = el.adminPasswordInput.type === 'text';
      el.adminPasswordInput.type = visible ? 'password' : 'text';
      el.adminPasswordToggle.closest('.password-field').classList.toggle('is-visible', !visible);
      el.adminPasswordToggle.setAttribute('aria-label', visible ? '显示密码' : '隐藏密码');
      el.adminPasswordToggle.title = visible ? '显示密码' : '隐藏密码';
    });
    el.adminLoginClose.addEventListener('click', function () {
      closeDialog(el.adminLoginDialog);
    });
    el.adminLoginCancel.addEventListener('click', function () {
      closeDialog(el.adminLoginDialog);
    });
    el.adminLoginDialog.addEventListener('close', function () {
      if (!state.adminCredential) {
        el.adminPasswordInput.value = '';
        resetAdminPasswordVisibility();
        showAdminLoginError('');
      }
      syncDialogLock();
    });
    el.adminLoginDialog.addEventListener('click', function (event) {
      if (event.target === el.adminLoginDialog) closeDialog(el.adminLoginDialog);
    });
    el.adminConsoleClose.addEventListener('click', function () {
      resetPermanentConfirm();
      closeDialog(el.adminConsoleDialog);
    });
    el.adminConsoleDialog.addEventListener('close', syncDialogLock);
    el.adminConsoleDialog.addEventListener('click', function (event) {
      if (event.target === el.adminConsoleDialog) closeDialog(el.adminConsoleDialog);
    });
    el.adminLogoutBtn.addEventListener('click', function () {
      logoutAdmin(true);
    });
    el.publicTtlForm.addEventListener('submit', onPublicTtlSubmit);
    el.publicLimitForm.addEventListener('submit', onPublicLimitSubmit);
    [el.publicDailyLimit, el.publicMaxUrlLength, el.publicIpHourLimit, el.publicIpDayLimit].forEach(function (input) {
      input.addEventListener('input', function () { showAdminLimitError(''); });
    });
    el.publicCreateEnabledToggle.addEventListener('change', function () { showAdminLimitError(''); });
    el.whitelistPermanentToggle.addEventListener('change', onWhitelistPermanentChange);
    el.permanentSearchInput.addEventListener('input', renderPermanentLinks);
    el.permanentClearBtn.addEventListener('click', onPermanentClearClick);
    el.whitelistForm.addEventListener('submit', function (event) {
      onRuleAdd('whitelist', event);
    });
    el.blacklistForm.addEventListener('submit', function (event) {
      onRuleAdd('blacklist', event);
    });

    el.shortenForm.addEventListener('submit', onSubmit);
    el.copyBtn.addEventListener('click', onCopyResult);
    el.qrBtn.addEventListener('click', function () {
      if (state.currentResult) openQr(state.currentResult.shortUrl);
    });
    el.clearHistoryBtn.addEventListener('click', onClearHistory);

    el.qrClose.addEventListener('click', closeQr);
    el.qrDialog.addEventListener('close', syncDialogLock);
    el.qrDialog.addEventListener('click', function (event) {
      if (event.target === el.qrDialog) closeQr();
    });
    el.qrDownload.addEventListener('click', downloadQr);
    el.qrCopy.addEventListener('click', async function () {
      if (!state.qrUrl) return;
      const ok = await copyText(state.qrUrl);
      showToast(ok ? '短链已复制到剪贴板。' : '复制失败，请手动选择链接。', ok ? 'success' : 'error');
    });
  }

  function init() {
    setupTheme();
    safeText(el.footerYears, formatCopyrightYears());
    safeText(el.shortPrefix, '/');
    state.history = loadHistory();
    renderHistory();
    bindEvents();
    syncClearButton();
    applyAdminSessionUI();
    loadInfo();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
