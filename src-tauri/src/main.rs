#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod store;

use std::{
    fs,
    io::Read,
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{AppHandle, Emitter, Manager, RunEvent, WebviewWindow, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map_err(|_| "Could not locate the local application data folder.".into())
}

#[tauri::command]
async fn load_budget(app: AppHandle) -> Result<store::Load, String> {
    store::load(&data_dir(&app)?)
}

#[tauri::command]
async fn save_budget(
    app: AppHandle,
    document: String,
    expected_revision: i64,
) -> Result<store::Save, String> {
    store::save(&data_dir(&app)?, &document, expected_revision)
}

#[tauri::command]
async fn import_backup(
    app: AppHandle,
    window: WebviewWindow,
    automatic: bool,
) -> Result<Option<String>, String> {
    let mut dialog = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Import Hearth plans")
        .add_filter("Hearth backup", &["json"]);
    if automatic {
        let copies = store::backups(&data_dir(&app)?);
        if !copies.is_dir() {
            return Err("No automatic copies have been saved yet.".into());
        }
        dialog = dialog.set_directory(copies);
    }
    let Some(chosen) = dialog.blocking_pick_file() else {
        return Ok(None);
    };
    let file = chosen
        .into_path()
        .map_err(|_| "Choose a local JSON file.")?;
    let mut text = String::new();
    fs::File::open(file)
        .map_err(|_| "Could not open this backup.")?
        .take((store::MAX_BYTES + 1) as u64)
        .read_to_string(&mut text)
        .map_err(|_| "Choose a readable Hearth JSON backup.")?;
    if text.len() > store::MAX_BYTES {
        return Err("Choose a backup under 5 MB.".into());
    }
    Ok(Some(text))
}

#[tauri::command]
async fn export_file(
    app: AppHandle,
    window: WebviewWindow,
    filename: String,
    data: String,
    kind: String,
) -> Result<bool, String> {
    let (label, ext) = match kind.as_str() {
        "backup" => ("Hearth backup", "json"),
        "schedule" => ("Loan schedule", "csv"),
        _ => return Err("Unsupported export type.".into()),
    };
    if data.len() > store::MAX_BYTES
        || filename.len() > 80
        || !filename
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-'))
        || !filename.starts_with("Hearth-")
    {
        return Err("Invalid file name or export too large.".into());
    }
    let Some(chosen) = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Save a local copy")
        .set_file_name(filename)
        .add_filter(label, &[ext])
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = chosen.into_path().map_err(|_| "Choose a local file.")?;
    if !path
        .extension()
        .is_some_and(|s| s.eq_ignore_ascii_case(ext))
    {
        return Err(format!("Choose a file that ends in .{ext}."));
    }
    store::atomic_write(&path, data.as_bytes())
        .map_err(|_| "Could not save the file. Check the destination and free space.")?;
    Ok(true)
}

#[tauri::command]
fn show_data_folder(app: AppHandle) -> Result<(), String> {
    open::that_detached(data_dir(&app)?).map_err(|_| "Could not open the data folder.".into())
}

// Only known public reference pages may open in the system browser.
// Neither budget inputs nor custom URLs are accepted here.
#[tauri::command]
fn open_resource(resource: &str) -> Result<(), String> {
    let link=match resource {
        "county"=>"https://tax.illinois.gov/individuals/illinoiscounties.html",
        "rate"=>"https://tax.illinois.gov/questionsandanswers/answer.318.html",
        "eav"=>"https://tax.illinois.gov/content/dam/soi/en/web/tax/localgovernments/property/documents/ptax-1-t.pdf#page=42",
        "loan"=>"https://idfpr.illinois.gov/finlit101/calculators/basic-mortgage-payment.html",
        "ihda"=>"https://www.ihda.org/lenders-realtors/lending-programs/",
        "cfpb"=>"https://www.consumerfinance.gov/owning-a-home/loan-estimate/",
        _=>return Err("Unknown reference.".into())
    };
    open::that_detached(link).map_err(|_| "Could not open the reference.".into())
}

#[tauri::command]
fn print_summary(window: WebviewWindow) -> Result<(), String> {
    window
        .print()
        .map_err(|_| "The print dialog is unavailable.".into())
}

// Cmd+Q and the window close button share the same pending-save handshake.
struct Ready(AtomicBool);

#[tauri::command]
fn renderer_ready(app: AppHandle) {
    app.state::<Ready>().0.store(true, Ordering::Release);
}

#[tauri::command]
async fn finish_quit(app: AppHandle, window: WebviewWindow, saved: bool) {
    if !saved {
        let discard=app.dialog().message("Hearth could not save your latest edits. Cancel to export a backup, or quit to discard unsaved edits.")
            .parent(&window).title("Quit without saving?").kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Quit without saving".to_owned(),"Cancel".to_owned()))
            .blocking_show();
        if !discard {
            return;
        }
    } else if let Ok(folder) = data_dir(&app) {
        if store::snapshot(&folder).is_err() {
            app.dialog().message("Your plans are saved in SQLite, but the automatic backup could not be refreshed.")
                .title("Hearth backup").parent(&window).kind(MessageDialogKind::Warning).blocking_show();
        }
    }
    app.state::<Ready>().0.store(false, Ordering::Release);
    app.exit(0);
}

fn request_flush(app: &AppHandle) -> bool {
    app.state::<Ready>().0.load(Ordering::Acquire) && app.emit("hearth-before-quit", ()).is_ok()
}

fn main() {
    let app = tauri::Builder::default()
        .manage(Ready(AtomicBool::new(false)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("local-navigation")
                .on_navigation(|_, url| {
                    matches!(
                        (url.scheme(), url.host_str()),
                        ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
                    )
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            load_budget,
            save_budget,
            import_backup,
            export_file,
            show_data_folder,
            open_resource,
            print_summary,
            renderer_ready,
            finish_quit
        ])
        .build(tauri::generate_context!())
        .expect("Hearth could not start");
    app.run(|app, event| match event {
        RunEvent::WindowEvent {
            event: WindowEvent::CloseRequested { api, .. },
            ..
        } if request_flush(app) => api.prevent_close(),
        RunEvent::ExitRequested { api, .. } if request_flush(app) => api.prevent_exit(),
        _ => {}
    });
}
