//! Сгенерировано scripts/gen_dispatcher.py. Не править вручную.

#[allow(unused_imports)]
use super::*;
use serde_json::Value;
use tauri::AppHandle;

fn param(params: &Value, snake: &str, camel: &str) -> Result<Value, String> {
    let map = params
        .as_object()
        .ok_or_else(|| "Параметры команды должны быть объектом".to_string())?;
    map.get(snake)
        .or_else(|| map.get(camel))
        .cloned()
        .ok_or_else(|| format!("Не передан параметр «{snake}»"))
}

/// Выполняет команду аддона по имени.
pub async fn dispatch(app: AppHandle, method: &str, params: Value) -> Result<Value, String> {
    match method {
        "add_custom_word" => {
            match crate::switcher::add_custom_word(
                app.state::<Arc<Mutex<SwitcherState>>>(),
                serde_json::from_value::<String>(param(&params, "word", "word")?)
                    .map_err(|err| format!("Параметр «word»: {err}"))?,
                serde_json::from_value::<String>(param(&params, "language", "language")?)
                    .map_err(|err| format!("Параметр «language»: {err}"))?,
            ) {
                Ok(value) => serde_json::to_value(value).map_err(|err| err.to_string()),
                Err(err) => Err(err.to_string()),
            }
        }
        "add_switcher_word_exclusion" => {
            serde_json::to_value(crate::switcher::add_switcher_word_exclusion(
                app.state::<Arc<Mutex<SwitcherState>>>(),
                serde_json::from_value::<String>(param(&params, "word", "word")?)
                    .map_err(|err| format!("Параметр «word»: {err}"))?,
            ))
            .map_err(|err| err.to_string())
        }
        "clear_declined_words" => serde_json::to_value(crate::switcher::clear_declined_words(
            app.state::<Arc<Mutex<SwitcherState>>>(),
        ))
        .map_err(|err| err.to_string()),
        "decline_custom_word" => serde_json::to_value(crate::switcher::decline_custom_word(
            app.state::<Arc<Mutex<SwitcherState>>>(),
            serde_json::from_value::<String>(param(&params, "word", "word")?)
                .map_err(|err| format!("Параметр «word»: {err}"))?,
            serde_json::from_value::<Option<String>>(param(&params, "translated", "translated")?)
                .map_err(|err| format!("Параметр «translated»: {err}"))?,
            serde_json::from_value::<Option<bool>>(param(&params, "to_russian", "toRussian")?)
                .map_err(|err| format!("Параметр «to_russian»: {err}"))?,
        ))
        .map_err(|err| err.to_string()),
        "get_config" => match crate::get_config(app.clone()) {
            Ok(value) => serde_json::to_value(value).map_err(|err| err.to_string()),
            Err(err) => Err(err.to_string()),
        },
        "get_custom_words" => serde_json::to_value(crate::switcher::get_custom_words(
            app.state::<Arc<Mutex<SwitcherState>>>(),
        ))
        .map_err(|err| err.to_string()),
        "get_log_tail" => {
            match crate::logs::get_log_tail(
                serde_json::from_value::<usize>(param(&params, "lines", "lines")?)
                    .map_err(|err| format!("Параметр «lines»: {err}"))?,
            )
            .await
            {
                Ok(value) => serde_json::to_value(value).map_err(|err| err.to_string()),
                Err(err) => Err(err.to_string()),
            }
        }
        "get_running_processes" => {
            serde_json::to_value(crate::switcher::get_running_processes().await)
                .map_err(|err| err.to_string())
        }
        "get_switcher_config" => serde_json::to_value(crate::switcher::get_switcher_config(
            app.state::<Arc<Mutex<SwitcherState>>>(),
        ))
        .map_err(|err| err.to_string()),
        "open_switcher_log" => match crate::logs::open_switcher_log() {
            Ok(value) => serde_json::to_value(value).map_err(|err| err.to_string()),
            Err(err) => Err(err.to_string()),
        },
        "remove_custom_word" => {
            match crate::switcher::remove_custom_word(
                app.state::<Arc<Mutex<SwitcherState>>>(),
                serde_json::from_value::<String>(param(&params, "word", "word")?)
                    .map_err(|err| format!("Параметр «word»: {err}"))?,
                serde_json::from_value::<String>(param(&params, "language", "language")?)
                    .map_err(|err| format!("Параметр «language»: {err}"))?,
            ) {
                Ok(value) => serde_json::to_value(value).map_err(|err| err.to_string()),
                Err(err) => Err(err.to_string()),
            }
        }
        "remove_declined_word" => serde_json::to_value(crate::switcher::remove_declined_word(
            app.state::<Arc<Mutex<SwitcherState>>>(),
            serde_json::from_value::<String>(param(&params, "word", "word")?)
                .map_err(|err| format!("Параметр «word»: {err}"))?,
        ))
        .map_err(|err| err.to_string()),
        "remove_switcher_word_exclusion" => {
            serde_json::to_value(crate::switcher::remove_switcher_word_exclusion(
                app.state::<Arc<Mutex<SwitcherState>>>(),
                serde_json::from_value::<String>(param(&params, "word", "word")?)
                    .map_err(|err| format!("Параметр «word»: {err}"))?,
            ))
            .map_err(|err| err.to_string())
        }
        "save_config" => {
            match crate::save_config(
                app.clone(),
                app.state::<Arc<Mutex<SwitcherState>>>(),
                serde_json::from_value::<Config>(param(&params, "config", "config")?)
                    .map_err(|err| format!("Параметр «config»: {err}"))?,
            ) {
                Ok(value) => serde_json::to_value(value).map_err(|err| err.to_string()),
                Err(err) => Err(err.to_string()),
            }
        }
        "start_switcher_listener" => {
            match crate::switcher::start_switcher_listener(
                app.state::<Arc<Mutex<SwitcherState>>>(),
                app.clone(),
            ) {
                Ok(value) => serde_json::to_value(value).map_err(|err| err.to_string()),
                Err(err) => Err(err.to_string()),
            }
        }
        "update_switcher_config" => {
            crate::switcher::update_switcher_config(
                app.state::<Arc<Mutex<SwitcherState>>>(),
                serde_json::from_value::<bool>(param(&params, "enabled", "enabled")?)
                    .map_err(|err| format!("Параметр «enabled»: {err}"))?,
                serde_json::from_value::<Vec<String>>(param(&params, "exclusions", "exclusions")?)
                    .map_err(|err| format!("Параметр «exclusions»: {err}"))?,
            );
            Ok(serde_json::Value::Null)
        }
        _ => Err(format!("Неизвестная команда аддона: {method}")),
    }
}

/// Будущее ответа для цикла запросов хаба.
pub fn dispatch_boxed(app: AppHandle, method: String, params: Value) -> tauri::BoxFuture {
    Box::pin(async move { dispatch(app, &method, params).await })
}
