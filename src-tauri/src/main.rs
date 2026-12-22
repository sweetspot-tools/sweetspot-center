// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if std::env::args().skip(1).any(|a| a == sweetspot_center_lib::cli::UPDATE_ALL_FLAG) {
        std::process::exit(sweetspot_center_lib::cli::run_update_all());
    }
    sweetspot_center_lib::run()
}
