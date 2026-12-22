//! The macOS menu bar: Tauri's default menu with File › New Window (KAI-330), which opens another
//! workbench window in this process, so every window shares the one relay and kairosd.
//!
//! Close Window shows only while a window other than a workbench is in front. A menu key
//! equivalent acts before the web view sees the key, so in a workbench its ⌘W closed the window,
//! and with the last one Kairos, though the app keeps ⌘W for Close pane and swallows it when no
//! pane can close (renderer/commands/keyboard.ts). The compact queue window keeps ⌘W to close
//! itself, and a workbench's red close button still closes it.

use tauri::menu::{AboutMetadata, HELP_SUBMENU_ID, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu, WINDOW_SUBMENU_ID};
use tauri::{AppHandle, Runtime};

use crate::security::is_workbench;

const NEW_WINDOW: &str = "new-window";
/// Free in the renderer: `commands/keyboard.ts` reserves ⇧⌘N (New Task), not ⌘N.
const NEW_WINDOW_KEYS: &str = "Cmd+N";

/// The menu bar at launch, when the first workbench is in front.
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    menu(app, false)
}

/// The menu bar; `close_window` adds File › Close Window (⌘W).
fn menu<R: Runtime>(app: &AppHandle<R>, close_window: bool) -> tauri::Result<Menu<R>> {
    let info = app.package_info();
    let about = AboutMetadata {
        name: Some(info.name.clone()),
        version: Some(info.version.to_string()),
        copyright: app.config().bundle.copyright.clone(),
        authors: app.config().bundle.publisher.clone().map(|p| vec![p]),
        ..Default::default()
    };
    let file = Submenu::with_items(app, "File", true, &[&MenuItem::with_id(app, NEW_WINDOW, "New Window", true, Some(NEW_WINDOW_KEYS))?])?;
    if close_window {
        file.append_items(&[&PredefinedMenuItem::separator(app)?, &PredefinedMenuItem::close_window(app, None)?])?;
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
            &file,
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
            &Submenu::with_id_and_items(
                app,
                WINDOW_SUBMENU_ID,
                "Window",
                true,
                &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::maximize(app, None)?],
            )?,
            &Submenu::with_id_and_items(app, HELP_SUBMENU_ID, "Help", true, &[])?,
        ],
    )
}

/// Swaps the menu bar as windows take focus, so ⌘W closes every window but a workbench.
pub fn follow_focus<R: Runtime>(app: &AppHandle<R>, label: &str) {
    if let Ok(menu) = menu(app, !is_workbench(label)) {
        let _ = app.set_menu(menu);
    }
}

pub fn on_event(app: &AppHandle, event: MenuEvent) {
    if event.id() == NEW_WINDOW
        && let Err(error) = crate::open_new_workbench(app)
    {
        eprintln!("kairos: could not open a new window: {error}");
    }
}

/// Probe builds only: once the first window's launch probe is done, presses the real File › New
/// Window item (NSMenu, as a click does) and reports what came of it for the launch smoke.
#[cfg(feature = "probe")]
pub mod probe {
    use std::path::PathBuf;
    use std::time::{Duration, Instant};

    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    use objc2_foundation::NSString;
    use serde_json::{Value, json};
    use tauri::{AppHandle, Manager};

    use crate::front::Workbenches;
    use crate::lifecycle::probe::{PROBE_OUT_ENV, append_line};

    const WAIT: Duration = Duration::from_secs(45);

    fn wait_for(mut ready: impl FnMut() -> bool) -> bool {
        let end = Instant::now() + WAIT;
        while Instant::now() < end {
            if ready() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        false
    }

    pub fn start(app: &AppHandle) {
        let Some(out) = std::env::var_os(PROBE_OUT_ENV).filter(|v| !v.is_empty()).map(PathBuf::from) else { return };
        let app = app.clone();
        let _ = std::thread::Builder::new().name("probe-menu".into()).spawn(move || {
            wait_for(|| std::fs::read_to_string(&out).is_ok_and(|text| text.contains(r#""step":"done""#)));
            let (tx, rx) = std::sync::mpsc::channel();
            let _ = app.run_on_main_thread(move || {
                let _ = tx.send(press());
            });
            let item = rx.recv_timeout(WAIT).unwrap_or_else(|e| json!({ "error": e.to_string() }));
            // `front` names a window only once it painted, so this is the second window on screen.
            let front = || app.state::<Workbenches>().front();
            let shown = wait_for(|| front().as_deref() == Some("workbench-2"));
            let _ = append_line(&out, &json!({ "step": "new_window_menu", "item": item, "shown": shown, "front": front() }).to_string());
            // Closing it leaves the first window open and in front.
            wait_for(|| std::fs::read_to_string(&out).is_ok_and(|text| text.contains(r#""step":"second_window""#)));
            if let Some(second) = crate::front::window(&app, "workbench-2") {
                let _ = second.close();
            }
            wait_for(|| front().as_deref() == Some("workbench"));
            let open: Vec<_> = ["workbench", "workbench-2"].into_iter().filter(|label| crate::front::window(&app, label).is_some()).collect();
            let _ = append_line(&out, &json!({ "step": "second_window_closed", "open": open, "front": front() }).to_string());
        });
    }

    fn press() -> Value {
        // SAFETY: called on the main thread; every selector is NSApplication's, NSMenu's or
        // NSMenuItem's own, nil answers are taken as None, and indexes come from the menu itself.
        unsafe {
            let app: Retained<AnyObject> = msg_send![class!(NSApplication), sharedApplication];
            let bar: Option<Retained<AnyObject>> = msg_send![&*app, mainMenu];
            let Some(bar) = bar else { return json!({ "error": "no menu bar" }) };
            let count: isize = msg_send![&*bar, numberOfItems];
            for i in 0..count {
                let top: Retained<AnyObject> = msg_send![&*bar, itemAtIndex: i];
                let menu: Option<Retained<AnyObject>> = msg_send![&*top, submenu];
                let Some(menu) = menu else { continue };
                let title: Retained<NSString> = msg_send![&*menu, title];
                let at: isize = msg_send![&*menu, indexOfItemWithTitle: &*NSString::from_str("New Window")];
                if at < 0 {
                    continue;
                }
                let item: Retained<AnyObject> = msg_send![&*menu, itemAtIndex: at];
                let key: Retained<NSString> = msg_send![&*item, keyEquivalent];
                let _: () = msg_send![&*menu, performActionForItemAtIndex: at];
                return json!({ "menu": title.to_string(), "index": at, "key": key.to_string() });
            }
            json!({ "error": "no New Window item" })
        }
    }
}
