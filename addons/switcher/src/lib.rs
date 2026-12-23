//! Бэкенд аддона «Свитчер раскладки».
//!
//! Отдельный процесс без окна: хаб запускает exe и общается с ним строками
//! JSON по stdin/stdout. Настройки хранятся в `config.json` папки данных
//! аддона (`%APPDATA%\com.zapret.tools\addons\switcher`).

use serde::{Deserialize, Serialize};
use std::fs;
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[cfg(windows)]
pub(crate) mod clipboard;
pub(crate) mod dispatch;
pub(crate) mod logs;
pub(crate) mod switcher;

pub(crate) use logs::{install_panic_hook, switcher_log};
pub use switcher::SwitcherState;
pub(crate) use switcher::{
    load_dictionaries, lock_switcher, normalize_for_lookup, start_switcher_thread, DICTIONARIES,
};

/// Отклонённое предложение словаря.
///
/// Хранит не только набранное слово, но и пару перевода: иначе случайный
/// отказ нельзя отменить и вернуть предложение в список.
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct DeclinedWord {
    pub original: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub translated: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to_russian: Option<bool>,
}

impl DeclinedWord {
    fn matches(&self, normalized: &str) -> bool {
        normalize_for_lookup(&self.original) == normalized
            || self
                .translated
                .as_deref()
                .is_some_and(|word| normalize_for_lookup(word) == normalized)
    }
}

/// Старые конфиги хранят отклонённые слова простыми строками.
/// Читаем оба формата, чтобы обновление не теряло список.
fn deserialize_declined_words<'de, D>(deserializer: D) -> Result<Vec<DeclinedWord>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum RawDeclined {
        Pair {
            original: String,
            #[serde(default)]
            translated: Option<String>,
            #[serde(default)]
            to_russian: Option<bool>,
        },
        Word(String),
    }

    Ok(Vec::<RawDeclined>::deserialize(deserializer)?
        .into_iter()
        .map(|raw| match raw {
            RawDeclined::Word(original) => DeclinedWord {
                original,
                translated: None,
                to_russian: None,
            },
            RawDeclined::Pair {
                original,
                translated,
                to_russian,
            } => DeclinedWord {
                original,
                translated,
                to_russian,
            },
        })
        .collect())
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct Config {
    #[serde(default)]
    pub switcher_enabled: bool,
    #[serde(default)]
    pub switcher_exclusions: Vec<String>,
    /// Слова, которые свитчер не должен исправлять автоматически.
    #[serde(default)]
    pub switcher_word_exclusions: Vec<String>,
    /// Пользовательский словарь: слова, которые свитчер считает «своими».
    #[serde(default)]
    pub switcher_custom_dict_ru: Vec<String>,
    #[serde(default)]
    pub switcher_custom_dict_en: Vec<String>,
    /// Слова, добавление которых пользователь отклонил: больше не предлагаем.
    #[serde(default, deserialize_with = "deserialize_declined_words")]
    pub switcher_declined_words: Vec<DeclinedWord>,
}

/// Читает config.json папки данных аддона.
pub(crate) fn read_config(app: &tauri::AppHandle) -> Config {
    let Ok(dir) = app.path().app_data_dir() else {
        return Config::default();
    };
    let Ok(text) = fs::read_to_string(dir.join("config.json")) else {
        return Config::default();
    };
    serde_json::from_str(&text).unwrap_or_default()
}

#[tauri::command]
fn get_config(app: tauri::AppHandle) -> Result<Config, String> {
    Ok(read_config(&app))
}

#[tauri::command]
fn save_config(
    app: tauri::AppHandle,
    state: tauri::State<Arc<Mutex<SwitcherState>>>,
    config: Config,
) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let text = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    fs::write(dir.join("config.json"), text).map_err(|e| e.to_string())?;

    // Держим состояние хука в синхроне с файлом, чтобы порядок вызовов
    // update_switcher_config / save_config не влиял на результат.
    {
        let mut s = lock_switcher(&state);
        s.enabled = config.switcher_enabled;
        s.exclusions = config.switcher_exclusions.clone();
        s.word_exclusions = config.switcher_word_exclusions.clone();
        s.custom_dict_ru = config.switcher_custom_dict_ru.clone();
        s.custom_dict_en = config.switcher_custom_dict_en.clone();
        s.declined_words = config.switcher_declined_words.clone();
    }
    Ok(())
}

pub(crate) fn exclusion_matches(active: &str, exclusion: &str) -> bool {
    let active = active.trim().to_lowercase();
    let mut ex = exclusion.trim().trim_matches('"').trim().to_lowercase();
    if ex.is_empty() {
        return false;
    }
    // Разрешаем указывать процесс без расширения: «cs2» == «cs2.exe».
    if !ex.contains('.') {
        ex.push_str(".exe");
    }
    active == ex
}

// Имя активного процесса (.exe) окна на переднем плане.
#[cfg(windows)]
pub(crate) fn get_active_process_name() -> Option<String> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{CloseHandle, FALSE};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

    // SAFETY: хэндл процесса открыт с PROCESS_QUERY_LIMITED_INFORMATION
    // и закрывается ниже; буфер для имени — на стеке, его размер передаётся API.
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_invalid() {
            return None;
        }

        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return None;
        }

        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid).ok()?;
        let mut buffer = [0u16; 1024];
        let mut size = buffer.len() as u32;
        let result = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &mut size,
        );
        let _ = CloseHandle(handle);
        result.ok()?;

        let full_path = String::from_utf16_lossy(&buffer[..(size as usize).min(buffer.len())]);
        let full_path = full_path.trim_end_matches('\0');
        let name = full_path.rsplit(['\\', '/']).next().unwrap_or(full_path);
        if name.is_empty() {
            None
        } else {
            Some(name.to_string())
        }
    }
}

#[cfg(not(windows))]
pub(crate) fn get_active_process_name() -> Option<String> {
    None
}

#[cfg(windows)]
pub(crate) fn simulate_layout_switch() {
    use enigo::{Direction, Enigo, Key, Keyboard, Settings};

    // Эмулируем Alt + Shift — системное переключение раскладки Windows.
    let Ok(mut enigo) = Enigo::new(&Settings::default()) else {
        return;
    };
    let _ = enigo.key(Key::Alt, Direction::Press);
    let _ = enigo.key(Key::Shift, Direction::Press);
    std::thread::sleep(std::time::Duration::from_millis(30));
    let _ = enigo.key(Key::Shift, Direction::Release);
    let _ = enigo.key(Key::Alt, Direction::Release);
    // Если что-то не отправилось, Drop у Enigo отпустит оставшиеся клавиши.
}

#[cfg(not(windows))]
pub(crate) fn simulate_layout_switch() {}

#[cfg(windows)]
pub(crate) fn is_running_as_admin() -> bool {
    use windows::Win32::UI::Shell::IsUserAnAdmin;
    // SAFETY: IsUserAnAdmin читает токен текущего процесса, побочных
    // эффектов и указателей нет.
    unsafe { IsUserAnAdmin().as_bool() }
}

#[cfg(not(windows))]
pub(crate) fn is_running_as_admin() -> bool {
    true
}

/// Фоновые задачи запускаются один раз при старте процесса аддона.
pub async fn run_server(app: tauri::AppHandle) {
    install_panic_hook(&app);
    let admin = is_running_as_admin();
    let saved = read_config(&app);
    let switcher_state = Arc::new(Mutex::new(SwitcherState {
        enabled: saved.switcher_enabled,
        exclusions: saved.switcher_exclusions,
        word_exclusions: saved.switcher_word_exclusions,
        custom_dict_ru: saved.switcher_custom_dict_ru,
        custom_dict_en: saved.switcher_custom_dict_en,
        declined_words: saved.switcher_declined_words,
        admin,
    }));
    app.manage(Arc::clone(&switcher_state));

    // Словари грузим в фоне: старт аддона не должен ждать диск.
    let dict_app = app.clone();
    std::thread::spawn(move || {
        use tauri::Emitter;
        match load_dictionaries() {
            Ok(dicts) => {
                let _ = DICTIONARIES.set(Some(dicts));
                let _ = dict_app.emit("switcher-dictionaries-ready", ());
            }
            Err(err) => {
                let _ = DICTIONARIES.set(None);
                let _ = dict_app.emit(
                    "switcher-error",
                    format!("Не удалось загрузить словари свитчера: {err}"),
                );
            }
        }
    });

    start_switcher_thread(Arc::clone(&switcher_state), app.clone());

    if !admin {
        let warn_app = app.clone();
        // Даём интерфейсу время подписаться на событие.
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(2500));
            use tauri::Emitter;
            let _ = warn_app.emit(
                "switcher-warning",
                "Свитчер запущен без прав администратора: в окнах, запущенных от имени администратора, перехват клавиатуры может не работать.".to_string(),
            );
        });
    }

    tauri::serve(app, dispatch::dispatch_boxed).await;
}
