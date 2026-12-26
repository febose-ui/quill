#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;

use commands::{check_selection, replace_selection};
use tauri::{
    CustomMenuItem, GlobalShortcutManager, Manager, SystemTray, SystemTrayEvent, SystemTrayMenu,
    WindowEvent,
};

/// Accelerator registered globally; must match `tauri.conf.json` and the TS bridge.
const CHECK_SELECTION_SHORTCUT: &str = "Cmd+Shift+.";

/// Local Tauri event emitted when the accelerator fires (payload: the accelerator).
const SHORTCUT_EVENT: &str = "quill://shortcut";

fn main() {
    let quit = CustomMenuItem::new("quit".to_string(), "Quit Quill");
    let tray_menu = SystemTrayMenu::new().add_item(quit);
    let tray = SystemTray::new().with_menu(tray_menu);

    tauri::Builder::default()
        .system_tray(tray)
        .on_system_tray_event(|app, event| {
            if let SystemTrayEvent::MenuItemClick { id, .. } = event {
                if id == "quit" {
                    app.exit(0);
                }
            }
        })
        .on_window_event(|event| {
            // Destroying the window would also end the shortcut listener inside it.
            if let WindowEvent::CloseRequested { api, .. } = event.event() {
                api.prevent_close();
                let _ = event.window().hide();
            }
        })
        .invoke_handler(tauri::generate_handler![check_selection, replace_selection])
        .setup(|app| {
            let handle = app.handle();
            app.global_shortcut_manager()
                .register(CHECK_SELECTION_SHORTCUT, move || {
                    let _ = handle.emit_all(SHORTCUT_EVENT, CHECK_SELECTION_SHORTCUT);
                })?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Quill shell")
        .run(|_app, event| {
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                // Closing the window hides the app; use the tray "Quit" to exit.
                api.prevent_exit();
            }
        });
}
