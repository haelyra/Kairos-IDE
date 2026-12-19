// The macOS menu bar: Tauri's default menu, with Close Window only while a window other than the
// workbench is in front. Its ⌘W acts before the web view sees the key, so in the workbench it closed
// the only window and quit Kairos, though the app keeps ⌘W for Close pane and swallows it when no
// pane can close (renderer/commands/keyboard.ts). The compact queue window keeps ⌘W to close
// itself, and the red close button still closes the workbench.
use tauri::menu::{AboutMetadata, HELP_SUBMENU_ID, Menu, PredefinedMenuItem, Submenu, WINDOW_SUBMENU_ID};
use tauri::{AppHandle, Runtime};

use crate::security::WORKBENCH;

/// The menu bar; `close_window` adds Window › Close Window (⌘W).
pub fn menu<R: Runtime>(app: &AppHandle<R>, close_window: bool) -> tauri::Result<Menu<R>> {
    let info = app.package_info();
    let about = AboutMetadata {
        name: Some(info.name.clone()),
        version: Some(info.version.to_string()),
        copyright: app.config().bundle.copyright.clone(),
        authors: app.config().bundle.publisher.clone().map(|p| vec![p]),
        ..Default::default()
    };
    let window_menu = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        "Window",
        true,
        &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::maximize(app, None)?],
    )?;
    if close_window {
        window_menu.append_items(&[&PredefinedMenuItem::separator(app)?, &PredefinedMenuItem::close_window(app, None)?])?;
    }
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                info.name.clone(),
                true,
                &[
                    &PredefinedMenuItem::about(app, None, Some(about))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::services(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::hide(app, None)?,
                    &PredefinedMenuItem::hide_others(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::quit(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(app, None)?,
                    &PredefinedMenuItem::redo(app, None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::cut(app, None)?,
                    &PredefinedMenuItem::copy(app, None)?,
                    &PredefinedMenuItem::paste(app, None)?,
                    &PredefinedMenuItem::select_all(app, None)?,
                ],
            )?,
            &Submenu::with_items(app, "View", true, &[&PredefinedMenuItem::fullscreen(app, None)?])?,
            &window_menu,
            &Submenu::with_id_and_items(app, HELP_SUBMENU_ID, "Help", true, &[])?,
        ],
    )
}

/// Swaps the menu bar as windows take focus, so ⌘W closes every window but the workbench.
pub fn follow_focus<R: Runtime>(app: &AppHandle<R>, label: &str) {
    if let Ok(menu) = menu(app, label != WORKBENCH) {
        let _ = app.set_menu(menu);
    }
}
