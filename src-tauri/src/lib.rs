pub mod catalog;
pub mod cli;
pub mod commands;
pub mod installed;
pub mod installer;
pub mod paths;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(commands::InstallLock::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            commands::tauri_commands::get_products,
            commands::tauri_commands::get_plugin_folders,
            commands::tauri_commands::install_product,
            commands::tauri_commands::update_all
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
