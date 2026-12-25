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
    advancedToggle: $('advancedToggle'),
    advancedPanel: $('advancedPanel'),
    advancedBadge: $('advancedBadge'),
    aliasInput: $('aliasInput'),
    shortPrefix: $('shortPrefix'),
    passwordInput: $('passwordInput'),
    passwordToggle: $('passwordToggle'),
    publicExpirySelect: $('publicExpirySelect'),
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
    publicDefaultExpiry: '259200',
  };

  let copyResetTimer = 0;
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
    const hasPassword = el.passwordInput.value.length > 0;
    const hasAlias = el.aliasInput.value.trim().length > 0;
    // 两类有效期都必须先填写管理密码才能修改；填写自定义后缀后只使用下方的后缀有效期。
    const publicDisabled = !hasPassword || hasAlias;
    const customDisabled = !hasPassword || !hasAlias;
    el.publicExpirySelect.disabled = publicDisabled;
    el.publicExpirySelect.closest('.select-wrap').classList.toggle('is-disabled', publicDisabled);
    el.expirySelect.disabled = customDisabled;
    el.expirySelect.closest('.select-wrap').classList.toggle('is-disabled', customDisabled);
  }

  function syncAdvancedBadge() {
    syncExpiryControls();
    const hasAlias = el.aliasInput.value.trim().length > 0;
    const isCustomized = Boolean(hasAlias || el.passwordInput.value || el.overwriteToggle.checked || (hasAlias && el.expirySelect.value !== '0'));
    el.advancedBadge.hidden = !isCustomized;
  }

  function setAdvanced(open) {
    el.advancedPanel.hidden = !open;
    el.advancedToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function openAdvanced() {
    if (el.advancedPanel.hidden) setAdvanced(true);
  }

  function setLoading(loading) {
    state.loading = loading;
    el.submitBtn.disabled = loading;
    el.submitBtn.classList.toggle('is-loading', loading);
    el.submitBtn.setAttribute('aria-busy', loading ? 'true' : 'false');
    el.submitLabel.textContent = loading ? '正在缩短…' : '生成短链';
    el.submitArrow.hidden = loading;
    el.spinner.hidden = !loading;
  }

  function validateUrl(value) {
    if (!value) return '请先输入要缩短的链接。';
    if (value.length > state.maxUrlLength) return '链接过长，最多支持 ' + state.maxUrlLength + ' 个字符。';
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
    const problem = validateUrl(raw);
    if (problem) {
      setHint(problem, 'error');
      shakeUrlField();
      el.urlInput.focus();
      return;
    }

    const payload = { url: raw };
    const password = el.passwordInput.value;
    const alias = el.aliasInput.value.trim();
    if (password) payload.password = password;
    if (alias) {
      // 自定义后缀：默认永久，也可选择其他有效期；后端会先校验管理密码。
      payload.key = alias;
      if (password) payload.expiresIn = Number(el.expirySelect.value) || 0;
      if (el.overwriteToggle.checked) payload.overwrite = true;
    } else if (password && el.publicExpirySelect.value !== state.publicDefaultExpiry) {
      // 管理员未填写自定义后缀时，可覆盖本条公众短链的默认有效期；显式传 0 表示改为永久。
      payload.expiresIn = Number(el.publicExpirySelect.value) || 0;
    }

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
      if (error && (error.code === 'ADMIN_REQUIRED' || error.code === 'INVALID_PASSWORD' || error.code === 'ADMIN_DISABLED')) {
        openAdvanced();
        if (error.code === 'INVALID_PASSWORD' || error.code === 'ADMIN_REQUIRED') el.passwordInput.focus();
      }
      if (error && error.code === 'ALIAS_TAKEN') {
        openAdvanced();
        el.aliasInput.focus();
        el.aliasInput.select();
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
        el.urlInput.maxLength = info.maxUrlLength;
      }
      if (Number.isFinite(info.defaultTtlMs) && info.defaultTtlMs >= 0) {
        const defaultTtlMs = info.defaultTtlMs;
        const defaultSeconds = Math.floor(defaultTtlMs / 1000);
        const defaultValue = String(defaultSeconds);
        const options = Array.from(el.publicExpirySelect.options);
        options.forEach(function (option) {
          option.textContent = option.textContent.replace('（默认）', '');
        });
        let defaultOption = options.find(function (option) { return option.value === defaultValue; });
        if (!defaultOption) {
          defaultOption = document.createElement('option');
          defaultOption.value = defaultValue;
          el.publicExpirySelect.appendChild(defaultOption);
        }
        const defaultLabel = defaultTtlMs > 0 ? formatDurationShort(defaultTtlMs) : '永久有效';
        defaultOption.textContent = defaultLabel + '（默认）';
        el.publicExpirySelect.value = defaultValue;
        state.publicDefaultExpiry = defaultValue;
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
      if (info.adminEnabled === false) {
        el.adminNote.textContent = '当前站点未配置管理密码，自定义后缀与有效期调整暂不可用；公众短链仍使用默认有效期。';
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

    el.advancedToggle.addEventListener('click', function () {
      const expanded = el.advancedToggle.getAttribute('aria-expanded') === 'true';
      setAdvanced(!expanded);
    });
    el.passwordToggle.addEventListener('click', function () {
      const visible = el.passwordInput.type === 'text';
      el.passwordInput.type = visible ? 'password' : 'text';
      el.passwordToggle.closest('.password-field').classList.toggle('is-visible', !visible);
      el.passwordToggle.setAttribute('aria-label', visible ? '显示密码' : '隐藏密码');
    });
    el.aliasInput.addEventListener('input', syncAdvancedBadge);
    el.passwordInput.addEventListener('input', syncAdvancedBadge);
    el.expirySelect.addEventListener('change', syncAdvancedBadge);
    el.overwriteToggle.addEventListener('change', syncAdvancedBadge);

    el.shortenForm.addEventListener('submit', onSubmit);
    el.copyBtn.addEventListener('click', onCopyResult);
    el.qrBtn.addEventListener('click', function () {
      if (state.currentResult) openQr(state.currentResult.shortUrl);
    });
    el.clearHistoryBtn.addEventListener('click', onClearHistory);

    el.qrClose.addEventListener('click', closeQr);
    el.qrDialog.addEventListener('close', function () {
      document.body.classList.remove('dialog-open');
    });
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
    syncAdvancedBadge();
    loadInfo();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
