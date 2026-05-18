#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{CustomMenuItem, Menu, MenuItem, Submenu};

fn main() {
    // Native macOS menu bar. The app submenu carries "Réglages…" (Cmd+,)
    // which emits `open-settings` to the webview; the Edit submenu keeps
    // copy/paste/select-all working natively even though the in-app
    // context menu is custom.
    let settings = CustomMenuItem::new("settings".to_string(), "Réglages…")
        .accelerator("Cmd+,");

    let app_menu = Submenu::new(
        "AICV",
        Menu::new()
            .add_item(settings)
            .add_native_item(MenuItem::Separator)
            .add_native_item(MenuItem::Services)
            .add_native_item(MenuItem::Separator)
            .add_native_item(MenuItem::Hide)
            .add_native_item(MenuItem::HideOthers)
            .add_native_item(MenuItem::ShowAll)
            .add_native_item(MenuItem::Separator)
            .add_native_item(MenuItem::Quit),
    );

    let edit_menu = Submenu::new(
        "Édition",
        Menu::new()
            .add_native_item(MenuItem::Undo)
            .add_native_item(MenuItem::Redo)
            .add_native_item(MenuItem::Separator)
            .add_native_item(MenuItem::Cut)
            .add_native_item(MenuItem::Copy)
            .add_native_item(MenuItem::Paste)
            .add_native_item(MenuItem::SelectAll),
    );

    let window_menu = Submenu::new(
        "Fenêtre",
        Menu::new()
            .add_native_item(MenuItem::Minimize)
            .add_native_item(MenuItem::Zoom),
    );

    let menu = Menu::new()
        .add_submenu(app_menu)
        .add_submenu(edit_menu)
        .add_submenu(window_menu);

    tauri::Builder::default()
        .menu(menu)
        .on_menu_event(|event| {
            if event.menu_item_id() == "settings" {
                let _ = event.window().emit("open-settings", ());
            }
        })
        .on_window_event(|event| {
            if matches!(event.event(), tauri::WindowEvent::CloseRequested { .. }) {
                let _ = event.window().emit("app-close-requested", ());
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running AICV");
}
