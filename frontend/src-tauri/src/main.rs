#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .on_window_event(|event| {
            if matches!(event.event(), tauri::WindowEvent::CloseRequested { .. }) {
                let _ = event.window().emit("app-close-requested", ());
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Email CVs");
}
