//! Tauri IPC commands. Keep these thin: validate, lock, delegate to `Library`.

use crate::db::{Library, LibraryInfo, LockConflict};
use crate::error::{AppError, AppResult};
use crate::library::ids::{self, Identifier};
use crate::library::items::{Item, ItemFilter, ItemInput};
use crate::library::metadata;
use crate::library::organize::{Collection, Tag};
use crate::settings::Settings;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::State;

#[derive(Default)]
pub struct AppState {
    pub library: Mutex<Option<Library>>,
    pub settings: Mutex<Settings>,
}

impl AppState {
    pub fn with_lib<T>(&self, f: impl FnOnce(&Library) -> AppResult<T>) -> AppResult<T> {
        let guard = self.library.lock().map_err(|_| AppError::msg("state poisoned"))?;
        let lib = guard.as_ref().ok_or(AppError::NoLibrary)?;
        f(lib)
    }

    fn email(&self) -> String {
        self.settings
            .lock()
            .map(|s| s.crossref_email.clone())
            .unwrap_or_default()
    }
}

// ---------- settings & library lifecycle ----------

#[tauri::command]
pub fn get_settings(state: State<AppState>) -> AppResult<Settings> {
    let s = state
        .settings
        .lock()
        .map_err(|_| AppError::msg("settings lock poisoned"))?;
    Ok(s.clone())
}

#[tauri::command]
pub fn save_settings(state: State<AppState>, settings: Settings) -> AppResult<Settings> {
    let mut s = state
        .settings
        .lock()
        .map_err(|_| AppError::msg("settings lock poisoned"))?;
    // Library path is owned by open/close and Paper Intelligence by assistant_*; keep them.
    *s = s.merged_from_ui(settings);
    s.save()?;
    Ok(s.clone())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenCheck {
    pub exists: bool,
    pub is_library: bool,
    pub lock: Option<LockConflict>,
}

#[tauri::command]
pub fn check_library(path: String) -> OpenCheck {
    let p = PathBuf::from(&path);
    OpenCheck {
        exists: p.is_dir(),
        is_library: Library::is_library(&p),
        lock: Library::check_lock(&p),
    }
}

#[tauri::command]
pub fn open_library(state: State<AppState>, path: String) -> AppResult<LibraryInfo> {
    let root = PathBuf::from(&path);
    crate::settings::guard_not_production_library(&root)?;
    let lib = Library::open(&root)?;
    let info = lib.info()?;
    let mut guard = state
        .library
        .lock()
        .map_err(|_| AppError::msg("library lock poisoned"))?;
    if let Some(old) = guard.take() {
        old.close();
    }
    *guard = Some(lib);
    let mut s = state
        .settings
        .lock()
        .map_err(|_| AppError::msg("settings lock poisoned"))?;
    s.remember_library(&info.root);
    s.save()?;
    Ok(info)
}

#[tauri::command]
pub fn current_library(state: State<AppState>) -> AppResult<Option<LibraryInfo>> {
    let guard = state
        .library
        .lock()
        .map_err(|_| AppError::msg("library lock poisoned"))?;
    guard.as_ref().map(|l| l.info()).transpose()
}

#[tauri::command]
pub fn close_library(state: State<AppState>) -> AppResult<()> {
    if let Some(lib) = state
        .library
        .lock()
        .map_err(|_| AppError::msg("library lock poisoned"))?
        .take()
    {
        lib.close();
    }
    let mut s = state
        .settings
        .lock()
        .map_err(|_| AppError::msg("settings lock poisoned"))?;
    s.library_path = None;
    s.save()
}

// ---------- items ----------

#[tauri::command]
pub fn list_items(state: State<AppState>, filter: ItemFilter) -> AppResult<Vec<Item>> {
    state.with_lib(|l| l.list_items(&filter))
}

#[tauri::command]
pub fn get_item(state: State<AppState>, id: i64) -> AppResult<Item> {
    state.with_lib(|l| l.get_item(id))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddResult {
    pub item: Item,
    /// True when the work already existed and nothing new was created.
    pub duplicate: bool,
}

#[tauri::command]
pub fn create_item(state: State<AppState>, input: ItemInput) -> AppResult<AddResult> {
    state.with_lib(|l| {
        if let Some(id) = l.find_duplicate(&input)? {
            return Ok(AddResult {
                item: l.get_item(id)?,
                duplicate: true,
            });
        }
        Ok(AddResult {
            item: l.create_item(input)?,
            duplicate: false,
        })
    })
}

#[tauri::command]
pub fn update_item(state: State<AppState>, id: i64, input: ItemInput) -> AppResult<Item> {
    state.with_lib(|l| l.update_item(id, input))
}

#[tauri::command]
pub fn set_item_status(
    state: State<AppState>,
    id: i64,
    read_status: String,
    rating: i64,
) -> AppResult<()> {
    state.with_lib(|l| l.set_item_status(id, &read_status, rating))
}

#[tauri::command]
pub fn delete_items(state: State<AppState>, ids: Vec<i64>) -> AppResult<()> {
    state.with_lib(|l| {
        for rel in l.delete_items(&ids)? {
            let _ = std::fs::remove_file(l.abs(&rel));
        }
        Ok(())
    })
}

/// Look up metadata for a DOI / arXiv id / URL without saving it.
#[tauri::command]
pub async fn lookup_identifier(state: State<'_, AppState>, input: String) -> AppResult<ItemInput> {
    let id = ids::parse_identifier(&input)
        .ok_or_else(|| AppError::msg("That doesn't look like a DOI or arXiv ID"))?;
    let email = state.email();
    metadata::fetch(&id, Some(&email)).await
}

/// Add by identifier: lookup + duplicate check + create.
#[tauri::command]
pub async fn add_by_identifier(state: State<'_, AppState>, input: String) -> AppResult<AddResult> {
    let id = ids::parse_identifier(&input)
        .ok_or_else(|| AppError::msg("That doesn't look like a DOI or arXiv ID"))?;
    // Check duplicates by id before hitting the network.
    let probe = match &id {
        Identifier::Doi(d) => ItemInput {
            doi: Some(d.clone()),
            ..Default::default()
        },
        Identifier::Arxiv(a) => ItemInput {
            arxiv_id: Some(a.clone()),
            ..Default::default()
        },
    };
    if let Some(existing) = state.with_lib(|l| l.find_duplicate(&probe))? {
        return Ok(AddResult {
            item: state.with_lib(|l| l.get_item(existing))?,
            duplicate: true,
        });
    }
    let email = state.email();
    let input = metadata::fetch(&id, Some(&email)).await?;
    create_item(state, input)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfImport {
    pub item: Item,
    pub duplicate: bool,
    /// How metadata was found: "doi" | "arxiv" | "none"
    pub matched_by: String,
}

/// Import a dropped PDF. `first_pages_text` and `fulltext` come from pdf.js in the UI;
/// `fallback_title` is the PDF info-dict title or filename.
#[tauri::command]
pub async fn import_pdf(
    state: State<'_, AppState>,
    path: String,
    first_pages_text: String,
    fulltext: String,
    fallback_title: String,
) -> AppResult<PdfImport> {
    let found = ids::find_identifier_in_text(&first_pages_text);
    let email = state.email();
    let (input, matched_by) = match &found {
        Some(id) => match metadata::fetch(id, Some(&email)).await {
            Ok(meta) => (
                meta,
                match id {
                    Identifier::Doi(_) => "doi",
                    Identifier::Arxiv(_) => "arxiv",
                },
            ),
            Err(_) => (fallback_input(&fallback_title, id), "none"),
        },
        None => (
            ItemInput {
                title: fallback_title.clone(),
                ..Default::default()
            },
            "none",
        ),
    };
    state.with_lib(|l| {
        let (item_id, duplicate) = match l.find_duplicate(&input)? {
            Some(id) => (id, true),
            None => (l.create_item(input)?.id, false),
        };
        let existing = l.get_item(item_id)?;
        if !duplicate || existing.pdf_path.is_none() {
            l.attach_pdf(item_id, &PathBuf::from(&path), &fulltext)?;
        }
        Ok(PdfImport {
            item: l.get_item(item_id)?,
            duplicate,
            matched_by: matched_by.into(),
        })
    })
}

fn fallback_input(title: &str, id: &Identifier) -> ItemInput {
    let mut i = ItemInput {
        title: title.to_string(),
        ..Default::default()
    };
    match id {
        Identifier::Doi(d) => i.doi = Some(d.clone()),
        Identifier::Arxiv(a) => i.arxiv_id = Some(a.clone()),
    }
    i
}

#[tauri::command]
pub fn attach_pdf(
    state: State<AppState>,
    item_id: i64,
    path: String,
    fulltext: String,
) -> AppResult<Item> {
    state.with_lib(|l| {
        l.attach_pdf(item_id, &PathBuf::from(path), &fulltext)?;
        l.get_item(item_id)
    })
}

/// Absolute path of an item's PDF (for the viewer).
#[tauri::command]
pub fn pdf_abs_path(state: State<AppState>, item_id: i64) -> AppResult<Option<String>> {
    state.with_lib(|l| {
        Ok(l.get_item(item_id)?
            .pdf_path
            .map(|p| l.abs(&p).to_string_lossy().into_owned()))
    })
}

// ---------- tags & collections ----------

#[tauri::command]
pub fn list_tags(state: State<AppState>) -> AppResult<Vec<Tag>> {
    state.with_lib(|l| l.list_tags())
}

#[tauri::command]
pub fn set_item_tags(state: State<AppState>, item_id: i64, tags: Vec<String>) -> AppResult<()> {
    state.with_lib(|l| l.set_item_tags(item_id, &tags))
}

#[tauri::command]
pub fn add_tag_to_items(state: State<AppState>, item_ids: Vec<i64>, tag: String) -> AppResult<()> {
    state.with_lib(|l| l.add_tag_to_items(&item_ids, &tag))
}

#[tauri::command]
pub fn list_collections(state: State<AppState>) -> AppResult<Vec<Collection>> {
    state.with_lib(|l| l.list_collections())
}

#[tauri::command]
pub fn create_collection(
    state: State<AppState>,
    name: String,
    parent_id: Option<i64>,
) -> AppResult<i64> {
    state.with_lib(|l| l.create_collection(&name, parent_id))
}

#[tauri::command]
pub fn rename_collection(state: State<AppState>, id: i64, name: String) -> AppResult<()> {
    state.with_lib(|l| l.rename_collection(id, &name))
}

#[tauri::command]
pub fn delete_collection(state: State<AppState>, id: i64) -> AppResult<()> {
    state.with_lib(|l| l.delete_collection(id))
}

#[tauri::command]
pub fn add_to_collection(
    state: State<AppState>,
    collection_id: i64,
    item_ids: Vec<i64>,
) -> AppResult<()> {
    state.with_lib(|l| l.add_to_collection(collection_id, &item_ids))
}

#[tauri::command]
pub fn remove_from_collection(
    state: State<AppState>,
    collection_id: i64,
    item_ids: Vec<i64>,
) -> AppResult<()> {
    state.with_lib(|l| l.remove_from_collection(collection_id, &item_ids))
}

// ---------- import / export ----------

use crate::library::import::{self, ImportSummary};
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Clone)]
struct ImportProgress {
    done: usize,
    total: usize,
}

/// `kind` is "bibtex" | "csl" | "zotero".
#[tauri::command]
pub async fn import_references(
    app: AppHandle,
    state: State<'_, AppState>,
    kind: String,
    path: String,
    into_collection: Option<String>,
) -> AppResult<ImportSummary> {
    let p = PathBuf::from(&path);
    let mut progress = |done: usize, total: usize| {
        let _ = app.emit("import-progress", ImportProgress { done, total });
    };
    state.with_lib(|l| match kind.as_str() {
        "bibtex" => l.import_bibtex(&p, into_collection.as_deref(), &mut progress),
        "csl" => l.import_csl_json(&p, into_collection.as_deref(), &mut progress),
        "zotero" => l.import_zotero(&p, &mut progress),
        other => Err(AppError::msg(format!("Unknown import type {other}"))),
    })
}

#[tauri::command]
pub fn default_zotero_path() -> Option<String> {
    import::default_zotero_sqlite().map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn export_bibtex(
    state: State<AppState>,
    item_ids: Vec<i64>,
    path: String,
    include_abstract: bool,
) -> AppResult<usize> {
    state.with_lib(|l| l.export_bibtex(&item_ids, &PathBuf::from(path), include_abstract))
}

#[tauri::command]
pub fn bibtex_for_items(state: State<AppState>, item_ids: Vec<i64>) -> AppResult<String> {
    state.with_lib(|l| {
        let items = item_ids.iter().map(|id| l.get_item(*id)).collect::<AppResult<Vec<_>>>()?;
        Ok(crate::library::bibtex::items_to_bibtex(
            &items,
            &crate::library::bibtex::BibOptions { include_abstract: false },
        ))
    })
}
