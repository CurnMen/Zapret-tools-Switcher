#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Точка входа бэкенда аддона «Свитчер раскладки».
//!
//! Хаб запускает exe с `--data-dir <папка>` и общается по stdin/stdout.

use std::path::PathBuf;

fn data_dir_from_args() -> PathBuf {
    let args: Vec<String> = std::env::args().collect();
    let mut index = 1;
    while index < args.len() {
        if args[index] == "--data-dir" {
            if let Some(dir) = args.get(index + 1) {
                return PathBuf::from(dir);
            }
        }
        index += 1;
    }
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    base.join("com.zapret.tools")
        .join("addons")
        .join("switcher")
}

fn main() {
    let data_dir = data_dir_from_args();
    let app = tauri::AppHandle::new(data_dir);
    let runtime = match tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
    {
        Ok(runtime) => runtime,
        Err(err) => {
            eprintln!("switcher-addon: не удалось запустить runtime: {err}");
            std::process::exit(1);
        }
    };
    runtime.block_on(switcher_addon_lib::run_server(app));
}
