// Интерфейс аддона «Свитчер раскладки».
// Скрипт выполняется в окне хаба и вызывает команды своего бэкенда через ZapretHub.
(function () {
  'use strict';
  const Hub = window.ZapretHub;
  const { $id, escapeHtml, showToast, showConfirm } = Hub;
  const invoke = (cmd, args) => Hub.invoke('switcher', cmd, args);

  let state = { switcherEnabled: false, switcherExclusions: [], switcherWordExclusions: [], customDictRu: [], customDictEn: [], declinedWords: [], suggestions: [], switcherDictionariesReady: false, switcherAdmin: true, switcherAdminWarned: false, switcherEventsBound: false, switcherProcesses: [] };

  // --- Свитчер раскладки (бэкенд в lib.rs) ---

  function renderSwitcher() {
    const toggle = $id('switcherEnabled');
    if (toggle) toggle.checked = state.switcherEnabled;

    const enabledLabel = $id('switcherEnabledLabel');
    if (enabledLabel) enabledLabel.textContent = state.switcherEnabled ? 'Включён' : 'Выключен';

    const badge = $id('switcherStatusBadge');
    if (badge) {
      badge.textContent = state.switcherEnabled ? 'Активен' : 'Выключен';
      badge.classList.toggle('muted', !state.switcherEnabled);
    }

    const notice = $id('switcherNotice');
    if (notice) {
      if (!state.switcherEnabled) {
        notice.textContent = 'Свитчер выключен. Включите его, чтобы слова, набранные не в той раскладке, исправлялись автоматически.';
      } else if (!state.switcherDictionariesReady) {
        notice.textContent = 'Свитчер включён, но словари ещё загружаются. Исправление заработает через несколько секунд.';
      } else {
        notice.textContent = 'Свитчер активен: слова проверяются по словарю и исправляются автоматически. Double Shift конвертирует последнее слово или выделенный текст. Приложения и слова из списков исключений игнорируются.';
      }
    }

    const list = $id('switcherExceptions');
    if (list) {
      list.innerHTML = state.switcherExclusions.length === 0
        ? '<div class="exception-empty">Исключений нет</div>'
        : state.switcherExclusions.map((name, index) => `
      <div class="exception-row">
        <span>${escapeHtml(name)}</span>
        <button class="icon-btn" type="button" data-remove-exclusion="${index}" aria-label="Удалить исключение">
          <svg class="icon"><use href="#i-x"></use></svg>
        </button>
      </div>`).join('');
    }

    const wordList = $id('switcherWordExceptions');
    if (wordList) {
      wordList.innerHTML = state.switcherWordExclusions.length === 0
        ? '<div class="exception-empty">Слов-исключений нет</div>'
        : state.switcherWordExclusions.map((word, index) => `
      <div class="exception-row">
        <span>${escapeHtml(word)}</span>
        <button class="icon-btn" type="button" data-remove-word="${index}" aria-label="Удалить слово-исключение">
          <svg class="icon"><use href="#i-x"></use></svg>
        </button>
      </div>`).join('');
    }

    renderCustomDictList();

    renderSwitcherSuggestions();
    renderDeclinedWords();
  }

  // ---- Очередь предложений словаря ----
  // Тосты живут 12 секунд и исчезают, поэтому каждое предложение остаётся
  // в списке: за десяток переводов подряд ничего не теряется.
  const SUGGESTION_LIMIT = 30;

  function addSwitcherSuggestion(original, translated, toRussian) {
    if (!original || !translated) return;
    const exists = state.suggestions.some(
      (item) => item.original === original && item.translated === translated
    );
    if (!exists) {
      state.suggestions.push({ original, translated, toRussian });
      if (state.suggestions.length > SUGGESTION_LIMIT) state.suggestions.shift();
      renderSwitcherSuggestions();
    }
  }

  function removeSwitcherSuggestion(original, translated) {
    const before = state.suggestions.length;
    state.suggestions = state.suggestions.filter(
      (item) => !(item.original === original && item.translated === translated)
    );
    if (state.suggestions.length !== before) renderSwitcherSuggestions();
  }

  function renderSwitcherSuggestions() {
    const field = $id('customSuggestionsField');
    const list = $id('customSuggestionsList');
    if (!field || !list) return;
    const count = state.suggestions.length;
    field.hidden = count === 0;

    const badge = $id('switcherSuggestBadge');
    if (badge) {
      badge.hidden = count === 0;
      badge.textContent = String(count);
    }
    const counter = $id('customSuggestionsCount');
    if (counter) counter.textContent = count ? `всего: ${count}` : '';
    const addAll = $id('customSuggestionsAddAll');
    if (addAll) addAll.disabled = count === 0;

    if (!count) {
      list.innerHTML = '';
      return;
    }
    list.innerHTML = state.suggestions.map((item, index) => `
      <div class="exception-row">
        <span>${escapeHtml(item.translated)}<span class="suggestion-source"> ← ${escapeHtml(item.original)}</span></span>
        <span class="suggestion-actions">
          <button class="btn btn-ghost btn-sm" type="button" data-suggestion-add="${index}">Добавить</button>
          <button class="icon-btn" type="button" data-suggestion-skip="${index}" aria-label="Скрыть предложение">
            <svg class="icon"><use href="#i-x"></use></svg>
          </button>
        </span>
      </div>`).join('');
  }

  // Отклонённые слова показаны строками, как и предложения: видно пару слов
  // и кнопку «Вернуть» — отказ мог быть случайным.
  function renderDeclinedWords() {
    const field = $id('customDeclinedField');
    const list = $id('declinedList');
    if (!field || !list) return;
    const count = state.declinedWords.length;
    field.hidden = count === 0;
    const hint = $id('declinedWordsHint');
    if (hint) hint.textContent = `всего: ${count}`;
    const clear = $id('clearDeclinedWordsBtn');
    if (clear) clear.disabled = count === 0;
    list.innerHTML = state.declinedWords.map((entry, index) => {
      const pair = entry.translated
        ? `${escapeHtml(entry.original)}<span class="suggestion-source"> → ${escapeHtml(entry.translated)}</span>`
        : escapeHtml(entry.original);
      return `
      <div class="exception-row">
        <span>${pair}</span>
        <button class="btn btn-ghost btn-sm" type="button" data-declined-index="${index}" title="Снять отказ и вернуть предложение">Вернуть</button>
      </div>`;
    }).join('');
  }

  function renderCustomDictList() {
    const list = $id('customDictList');
    if (!list) return;
    const rows = [
      ...state.customDictRu.map((word) => ({ word, language: 'ru' })),
      ...state.customDictEn.map((word) => ({ word, language: 'en' }))
    ];
    if (!rows.length) {
      list.innerHTML = '<div class="exception-empty">Слов нет</div>';
      return;
    }
    list.innerHTML = rows.map(({ word, language }) => `
      <div class="exception-row">
        <span>${escapeHtml(word)}<span class="word-badge">${language.toUpperCase()}</span></span>
        <button class="icon-btn" type="button" data-custom-word="${escapeHtml(word)}" data-custom-language="${language}" aria-label="Удалить слово из словаря">
          <svg class="icon"><use href="#i-x"></use></svg>
        </button>
      </div>`).join('');
  }

  // Файл настроек свитчера перезаписывается целиком, поэтому в каждом
  // вызове должны быть все поля свитчера.
  function configPayload() {
    return {
      switcher_enabled: state.switcherEnabled,
      switcher_exclusions: state.switcherExclusions.slice(),
      switcher_word_exclusions: state.switcherWordExclusions.slice(),
      switcher_custom_dict_ru: state.customDictRu.slice(),
      switcher_custom_dict_en: state.customDictEn.slice(),
      // Бэкенд ждёт snake_case: в состоянии поле хранится как toRussian.
      switcher_declined_words: state.declinedWords.map((entry) => ({
        original: entry.original,
        translated: entry.translated,
        to_russian: entry.toRussian
      }))
    };
  }

  async function persistConfig() {
    try {
      await invoke('save_config', { config: configPayload() });
    } catch (e) {
      showToast('Не удалось сохранить настройки: ' + e, 'error');
    }
  }

  async function applySwitcherConfig() {
    try {
      await invoke('update_switcher_config', {
        enabled: state.switcherEnabled,
        exclusions: state.switcherExclusions
      });
      // Настройки свитчера живут в памяти хука, но должны пережить перезапуск.
      await persistConfig();
      return true;
    } catch (e) {
      showToast('Не удалось применить настройки свитчера: ' + e, 'error');
      return false;
    }
  }

  function warnSwitcherAdmin(message) {
    if (state.switcherAdminWarned) return;
    state.switcherAdminWarned = true;
    showToast(
      message || 'Свитчер запущен без прав администратора: в окнах, запущенных от имени администратора, перехват клавиатуры может не работать.',
      'info'
    );
  }

  function bindSwitcherEvents() {
    if (state.switcherEventsBound) return;
    state.switcherEventsBound = true;

    Hub.on('switcher', 'switcher-error', (event) => {
      showToast(String(event.payload), 'error');
    });
    Hub.on('switcher', 'switcher-warning', (event) => {
      warnSwitcherAdmin(event?.payload ? String(event.payload) : undefined);
    });
    Hub.on('switcher', 'switcher-dictionaries-ready', () => {
      state.switcherDictionariesReady = true;
      renderSwitcher();
    });
    Hub.on('switcher', 'switcher-suggest-exclusion', (event) => {
      const word = String(event?.payload || '').trim();
      if (!word) return;
      showToast(`Слово «${word}» исправлено неверно.`, 'info', {
        actionLabel: 'В исключения',
        timeout: 8000,
        onAction: async () => {
          if (await addSwitcherWordExclusion(word)) {
            showToast(`Слово «${word}» больше не будет исправляться.`, 'success');
          }
        }
      });
    });

    Hub.on('switcher', 'switcher-suggest-custom-word', (event) => {
      const payload = event?.payload || {};
      const original = String(payload.original || '').trim();
      const translated = String(payload.translated || '').trim();
      if (!original || !translated) return;

      // to_russian === false означает, что переведённое слово английское.
      const toRussian = payload.to_russian !== false;

      // Повторный Double Shift возвращает исходное слово: ту же пару
      // в обратную сторону второй раз не предлагаем, иначе в словарь
      // можно случайно добавить ошибочный набор.
      const known = state.suggestions.some(
        (item) => (item.original === original && item.translated === translated)
          || (item.original === translated && item.translated === original)
      );
      if (known) return;

      addSwitcherSuggestion(original, translated, toRussian);

      showToast(`Слово «${translated}» переведено. Добавить в словарь?`, 'info', {
        actionLabel: 'Добавить',
        cancelLabel: 'Отмена',
        timeout: 12000,
        onAction: async () => {
          // В словарь идёт только переведённое слово: исходный набор
          // («мщщм») — опечатка, ему там не место.
          if (await addSuggestedCustomWord(translated, toRussian)) {
            removeSwitcherSuggestion(original, translated);
            showToast(`Слово «${translated}» добавлено в словарь.`, 'success');
          }
        },
        // Закрытие тоста без «Добавить» = отказ: больше не предлагаем.
        onDismiss: async () => {
          if (await declineCustomWord(original, translated, toRussian)) {
            removeSwitcherSuggestion(original, translated);
          }
        }
      });
    });
  }

  async function initSwitcher() {
    renderSwitcher();
    bindSwitcherEvents();
    try {
      await invoke('start_switcher_listener');
      // Состояние хука бэкенд уже восстановил из config.json при старте;
      // get_config нужен, чтобы UI показывал ровно то, что сохранено на диске.
      const [config, cfg] = await Promise.all([
        invoke('get_config'),
        invoke('get_switcher_config')
      ]);
      if (config) {
        state.switcherEnabled = !!config.switcher_enabled;
        state.switcherExclusions = Array.isArray(config.switcher_exclusions)
          ? config.switcher_exclusions.slice()
          : [];
        state.switcherWordExclusions = Array.isArray(config.switcher_word_exclusions)
          ? config.switcher_word_exclusions.slice()
          : [];
        state.customDictRu = Array.isArray(config.switcher_custom_dict_ru)
          ? config.switcher_custom_dict_ru.slice()
          : [];
        state.customDictEn = Array.isArray(config.switcher_custom_dict_en)
          ? config.switcher_custom_dict_en.slice()
          : [];
        state.declinedWords = normalizeDeclinedWords(config.switcher_declined_words);
      }
      if (cfg) {
        state.switcherDictionariesReady = !!cfg.dictionaries_ready;
        state.switcherAdmin = cfg.admin !== false;
      }
      renderSwitcher();
      if (!state.switcherAdmin) warnSwitcherAdmin();

      if (!state.switcherDictionariesReady) {
        // Если событие о готовности словарей потерялось (или загрузка не удалась),
        // через 15 секунд перепроверяем состояние на бэкенде.
        setTimeout(async () => {
          if (state.switcherDictionariesReady) return;
          try {
            const cfg = await invoke('get_switcher_config');
            if (cfg && cfg.dictionaries_ready) {
              state.switcherDictionariesReady = true;
              renderSwitcher();
            } else {
              showToast('Словари свитчера не загружены. Перезапустите приложение; если ошибка повторится — смотрите диагностику.', 'error');
            }
          } catch (_) {}
        }, 15000);
      }
    } catch (e) {
      showToast('Свитчер недоступен: ' + e, 'error');
    }
  }

  $id('switcherEnabled').onchange = async (e) => {
    const next = e.target.checked;
    state.switcherEnabled = next;
    renderSwitcher();
    if (!(await applySwitcherConfig())) {
      state.switcherEnabled = !next;
      renderSwitcher();
      return;
    }
    showToast(
      state.switcherEnabled
        ? 'Свитчер включён: слова будут исправляться по словарю.'
        : 'Свитчер выключен.',
      state.switcherEnabled ? 'success' : 'info'
    );
  };

  async function addSwitcherExclusionValue(rawValue) {
    const value = String(rawValue || '').trim();
    if (!value) return false;

    const lower = value.toLowerCase();
    const lowerNoExt = lower.replace(/\.exe$/i, '');
    const exists = state.switcherExclusions.some(ex => {
      const current = ex.toLowerCase();
      return current === lower || current.replace(/\.exe$/i, '') === lowerNoExt;
    });
    if (exists) {
      showToast('Такое исключение уже добавлено.', 'info');
      return false;
    }

    state.switcherExclusions.push(value);
    renderSwitcher();
    if (!$id('switcherProcessPicker')?.hidden) renderProcessList();
    if (!(await applySwitcherConfig())) {
      state.switcherExclusions.pop();
      renderSwitcher();
      if (!$id('switcherProcessPicker')?.hidden) renderProcessList();
      return false;
    }
    return true;
  }

  async function addSwitcherExclusion() {
    const input = $id('switcherException');
    const value = input.value.trim();
    if (!value) return;
    if (await addSwitcherExclusionValue(value)) input.value = '';
  }

  /// Добавляет слово в список «не исправлять» (бэкенд дедуплицирует сам).
  async function addSwitcherWordExclusion(rawValue) {
    const word = String(rawValue || '').trim();
    if (!word) return false;
    try {
      const updated = await invoke('add_switcher_word_exclusion', { word });
      state.switcherWordExclusions = Array.isArray(updated) ? updated : state.switcherWordExclusions;
      renderSwitcher();
      await persistConfig();
      return true;
    } catch (e) {
      showToast('Не удалось добавить слово-исключение: ' + e, 'error');
      return false;
    }
  }

  async function removeSwitcherWordExclusion(word) {
    try {
      const updated = await invoke('remove_switcher_word_exclusion', { word });
      state.switcherWordExclusions = Array.isArray(updated) ? updated : state.switcherWordExclusions;
      renderSwitcher();
      await persistConfig();
    } catch (e) {
      showToast('Не удалось удалить слово-исключение: ' + e, 'error');
    }
  }

  // ---- Пользовательский словарь и отклонённые предложения ----

  // Отклонённые предложения хранят пару слов; строки из старых конфигов
  // приводим к тому же виду, чтобы остальной код работал с одним форматом.
  function normalizeDeclinedWords(value) {
    if (!Array.isArray(value)) return [];
    return value.map((entry) => {
      if (typeof entry === 'string') {
        return { original: entry, translated: null, toRussian: null };
      }
      if (!entry || typeof entry !== 'object' || typeof entry.original !== 'string') return null;
      return {
        original: entry.original,
        translated: typeof entry.translated === 'string' ? entry.translated : null,
        toRussian: typeof entry.to_russian === 'boolean' ? entry.to_russian : null
      };
    }).filter(Boolean);
  }

  function applyCustomWords(data) {
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data.ru)) state.customDictRu = data.ru.slice();
    if (Array.isArray(data.en)) state.customDictEn = data.en.slice();
    if (Array.isArray(data.declined)) state.declinedWords = normalizeDeclinedWords(data.declined);
    renderSwitcher();
  }

  async function addCustomWordFromInput(language) {
    const input = $id(language === 'ru' ? 'customDictRuInput' : 'customDictEnInput');
    const word = (input?.value || '').trim();
    if (!word) return;
    try {
      const data = await invoke('add_custom_word', { word, language });
      applyCustomWords(data);
      input.value = '';
      await persistConfig();
      showToast(`Слово «${word}» добавлено в словарь.`, 'success');
    } catch (e) {
      showToast('Не удалось добавить слово: ' + e, 'error');
    }
  }

  async function removeCustomWord(language, word) {
    try {
      const data = await invoke('remove_custom_word', { word, language });
      applyCustomWords(data);
      await persistConfig();
    } catch (e) {
      showToast('Не удалось удалить слово: ' + e, 'error');
    }
  }

  /// Добавляет пару «исходное — переведённое» в словари обоих языков.
  async function addSuggestedCustomWord(word, toRussian, persist = true) {
    const language = toRussian ? 'ru' : 'en';
    try {
      const data = await invoke('add_custom_word', { word, language });
      applyCustomWords(data);
      if (persist) await persistConfig();
      return true;
    } catch (e) {
      showToast('Не удалось добавить слово в словарь: ' + e, 'error');
      return false;
    }
  }

  async function declineCustomWord(word, translated, toRussian) {
    const value = String(word || '').trim();
    if (!value) return false;
    try {
      const updated = await invoke('decline_custom_word', {
        word: value,
        translated: translated ? String(translated) : null,
        toRussian: typeof toRussian === 'boolean' ? toRussian : null
      });
      state.declinedWords = normalizeDeclinedWords(updated);
      renderSwitcher();
      await persistConfig();
      return true;
    } catch (e) {
      showToast('Не удалось сохранить отказ: ' + e, 'error');
      return false;
    }
  }

  async function clearDeclinedWords() {
    try {
      const updated = await invoke('clear_declined_words');
      state.declinedWords = Array.isArray(updated) ? updated : [];
      renderSwitcher();
      await persistConfig();
      showToast('Список отклонённых предложений очищен.', 'success');
    } catch (e) {
      showToast('Не удалось очистить список: ' + e, 'error');
    }
  }

  function closeProcessPicker() {
    const picker = $id('switcherProcessPicker');
    if (picker) picker.hidden = true;
    $id('switcherPickProcess')?.setAttribute('aria-expanded', 'false');
  }

  function renderProcessList() {
    const listEl = $id('switcherProcessList');
    if (!listEl) return;

    const query = ($id('switcherProcessFilter')?.value || '').trim().toLowerCase();
    const items = state.switcherProcesses
      .filter(name => !query || name.toLowerCase().includes(query))
      .slice(0, 300);

    if (items.length === 0) {
      listEl.innerHTML = '<div class="exception-empty">Ничего не найдено</div>';
      return;
    }

    const existing = new Set();
    for (const ex of state.switcherExclusions) {
      const lower = ex.toLowerCase();
      existing.add(lower);
      existing.add(lower.replace(/\.exe$/i, ''));
    }

    listEl.innerHTML = items.map(name => {
      const lower = name.toLowerCase();
      const added = existing.has(lower) || existing.has(lower.replace(/\.exe$/i, ''));
      return `<button class="process-item" type="button" data-process-name="${escapeHtml(name)}" ${added ? 'disabled' : ''}>
        <span>${escapeHtml(name)}</span>
        ${added ? '<span class="process-added">уже в списке</span>' : ''}
      </button>`;
    }).join('');
  }

  async function toggleProcessPicker() {
    const picker = $id('switcherProcessPicker');
    const button = $id('switcherPickProcess');
    if (!picker || !button) return;

    if (!picker.hidden) {
      closeProcessPicker();
      return;
    }

    picker.hidden = false;
    button.setAttribute('aria-expanded', 'true');

    const listEl = $id('switcherProcessList');
    if (listEl) listEl.innerHTML = '<div class="exception-empty">Загрузка списка процессов...</div>';

    try {
      // Обновляем список при каждом открытии — игры и лаунчеры
      // могли запуститься уже после старта приложения.
      state.switcherProcesses = await invoke('get_running_processes');
      renderProcessList();
      $id('switcherProcessFilter')?.focus();
    } catch (e) {
      if (listEl) {
        listEl.innerHTML = '<div class="exception-empty error-text">Не удалось получить список процессов</div>';
      }
    }
  }

  $id('switcherAddException').onclick = addSwitcherExclusion;
  $id('switcherException').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addSwitcherExclusion(); }
  });

  $id('switcherPickProcess').onclick = (e) => {
    e.stopPropagation();
    toggleProcessPicker();
  };
  $id('switcherProcessFilter').addEventListener('input', renderProcessList);
  $id('switcherProcessFilter').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeProcessPicker();
  });
  $id('switcherProcessList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-process-name]');
    if (!btn || btn.disabled) return;
    if (await addSwitcherExclusionValue(btn.dataset.processName)) closeProcessPicker();
  });
  document.addEventListener('click', (e) => {
    const picker = $id('switcherProcessPicker');
    if (!picker || picker.hidden) return;
    if (!e.target.closest('#switcherProcessPicker') && !e.target.closest('#switcherPickProcess')) {
      closeProcessPicker();
    }
  });

  $id('switcherExceptions').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-remove-exclusion]');
    if (!btn) return;
    const index = Number(btn.dataset.removeExclusion);
    if (!Number.isInteger(index) || index < 0 || index >= state.switcherExclusions.length) return;
    const removed = state.switcherExclusions.splice(index, 1)[0];
    renderSwitcher();
    if (!$id('switcherProcessPicker')?.hidden) renderProcessList();
    if (!(await applySwitcherConfig())) {
      state.switcherExclusions.splice(index, 0, removed);
      renderSwitcher();
      if (!$id('switcherProcessPicker')?.hidden) renderProcessList();
    }
  });

  $id('switcherAddWordException').onclick = async () => {
    const input = $id('switcherWordException');
    const word = input.value.trim();
    if (!word) return;
    if (await addSwitcherWordExclusion(word)) input.value = '';
  };
  $id('switcherWordException').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $id('switcherAddWordException').click();
    }
  });
  $id('switcherWordExceptions').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-remove-word]');
    if (!btn) return;
    const index = Number(btn.dataset.removeWord);
    if (!Number.isInteger(index) || index < 0) return;
    const word = state.switcherWordExclusions[index];
    if (word) await removeSwitcherWordExclusion(word);
  });

  // ---- Пользовательский словарь ----
  $id('customDictRuAdd').onclick = () => addCustomWordFromInput('ru');
  $id('customDictEnAdd').onclick = () => addCustomWordFromInput('en');
  $id('customDictRuInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addCustomWordFromInput('ru');
    }
  });
  $id('customDictEnInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addCustomWordFromInput('en');
    }
  });
  const handleCustomDictRemove = async (event) => {
    const btn = event.target.closest('[data-custom-word]');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    await removeCustomWord(btn.dataset.customLanguage, btn.dataset.customWord);
    // После успеха список перерисован и кнопки уже нет; после ошибки
    // возвращаем кнопку, иначе она остаётся заблокированной.
    if (btn.isConnected) btn.disabled = false;
  };
  $id('customDictList').addEventListener('click', handleCustomDictRemove);
  $id('clearDeclinedWordsBtn').onclick = () => clearDeclinedWords();

  $id('customSuggestionsList').addEventListener('click', async (event) => {
    const addBtn = event.target.closest('[data-suggestion-add]');
    const skipBtn = event.target.closest('[data-suggestion-skip]');
    const button = addBtn || skipBtn;
    if (!button || button.disabled) return;
    const index = Number(addBtn ? addBtn.dataset.suggestionAdd : button.dataset.suggestionSkip);
    if (!Number.isInteger(index) || index < 0 || index >= state.suggestions.length) return;
    const item = state.suggestions[index];
    if (!item) return;
    button.disabled = true;
    if (addBtn) {
      if (await addSuggestedCustomWord(item.translated, item.toRussian)) {
        removeSwitcherSuggestion(item.original, item.translated);
      } else {
        button.disabled = false;
      }
    } else if (await declineCustomWord(item.original, item.translated, item.toRussian)) {
      removeSwitcherSuggestion(item.original, item.translated);
    } else {
      button.disabled = false;
    }
  });

  $id('customSuggestionsAddAll').onclick = async () => {
    const button = $id('customSuggestionsAddAll');
    if (button.disabled || !state.suggestions.length) return;
    button.disabled = true;
    const items = state.suggestions.slice();
    const failed = [];
    let added = 0;
    for (const item of items) {
      if (await addSuggestedCustomWord(item.translated, item.toRussian, false)) added += 1;
      else failed.push(item);
    }
    // Неудавшиеся предложения остаются в списке: иначе слово пропадает
    // и не попадает в словарь, и не запоминается как отклонённое.
    state.suggestions = failed;
    renderSwitcherSuggestions();
    await persistConfig();
    showToast(added ? `В словарь добавлено слов: ${added}.` : 'Ничего не добавлено.', added ? 'success' : 'info');
  };

  $id('declinedList').addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-declined-index]');
    if (!btn || btn.disabled) return;
    const index = Number(btn.dataset.declinedIndex);
    const entry = state.declinedWords[index];
    if (!entry) return;
    btn.disabled = true;
    try {
      const result = await invoke('remove_declined_word', { word: entry.original });
      state.declinedWords = normalizeDeclinedWords(result?.declined);
      const removed = result?.removed;
      const restored = removed
        && typeof removed.translated === 'string' && removed.translated
        && typeof removed.to_russian === 'boolean';
      if (restored) {
        addSwitcherSuggestion(removed.original, removed.translated, removed.to_russian);
      }
      renderSwitcher();
      await persistConfig();
      showToast(
        restored ? 'Слово возвращено в предложения.' : 'Отказ снят: слово снова может быть предложено.',
        'info'
      );
    } catch (e) {
      btn.disabled = false;
      showToast('Не удалось убрать отказ: ' + e, 'error');
    }
  });


  initSwitcher();
})();
