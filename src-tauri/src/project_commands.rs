//! IPC commands for writing projects, compilation and SyncTeX.

use crate::commands::AppState;
use crate::error::{AppError, AppResult};
use crate::projects::compile::{self, CompileResult};
use crate::projects::logparse::Problem;
use crate::projects::relations::{ItemProjectLink, ItemUsageSummary, ProjectPapersReport};
use crate::projects::submission::{
    self, SubmissionExportOptions, SubmissionExportResult, SubmissionScanReport,
};
use crate::projects::synctex::{PdfLocation, SyncTex};
use crate::projects::tex_cache::{self, TexCacheStatus, TexCacheWarmResult};
use crate::projects::{rel_path, safe_join, templates, FileEntry, Project};
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateInfo {
    pub id: &'static str,
    pub name: &'static str,
    pub description: &'static str,
}

#[tauri::command]
pub fn list_templates() -> Vec<TemplateInfo> {
    templates::TEMPLATES
        .iter()
        .map(|t| TemplateInfo { id: t.id, name: t.name, description: t.description })
        .collect()
}

#[tauri::command]
pub fn list_projects(state: State<AppState>) -> AppResult<Vec<Project>> {
    state.with_lib(|l| l.list_projects())
}

#[tauri::command]
pub fn get_project(state: State<AppState>, id: i64) -> AppResult<Project> {
    state.with_lib(|l| l.get_project(id))
}

#[tauri::command]
pub fn create_project(
    state: State<AppState>,
    title: String,
    template: String,
    venue: String,
) -> AppResult<Project> {
    state.with_lib(|l| l.create_project(&title, &template, &venue))
}

#[tauri::command]
pub fn update_project(
    state: State<AppState>,
    id: i64,
    title: String,
    venue: String,
    deadline: Option<String>,
    main_file: String,
) -> AppResult<Project> {
    state.with_lib(|l| l.update_project(id, &title, &venue, deadline.as_deref(), &main_file))
}

#[tauri::command]
pub fn delete_project(state: State<AppState>, id: i64) -> AppResult<()> {
    state.with_lib(|l| l.delete_project(id))
}

#[tauri::command]
pub fn list_project_files(state: State<AppState>, id: i64) -> AppResult<Vec<FileEntry>> {
    state.with_lib(|l| l.list_project_files(id))
}

#[tauri::command]
pub fn read_project_file(state: State<AppState>, id: i64, path: String) -> AppResult<String> {
    state.with_lib(|l| l.read_project_file(id, &path))
}

#[tauri::command]
pub fn write_project_file(
    state: State<AppState>,
    id: i64,
    path: String,
    content: String,
) -> AppResult<()> {
    state.with_lib(|l| l.write_project_file(id, &path, &content))
}

#[tauri::command]
pub fn create_project_entry(
    state: State<AppState>,
    id: i64,
    path: String,
    is_dir: bool,
) -> AppResult<()> {
    state.with_lib(|l| l.create_project_entry(id, &path, is_dir))
}

#[tauri::command]
pub fn rename_project_entry(
    state: State<AppState>,
    id: i64,
    from: String,
    to: String,
) -> AppResult<()> {
    state.with_lib(|l| l.rename_project_entry(id, &from, &to))
}

#[tauri::command]
pub fn delete_project_entry(state: State<AppState>, id: i64, path: String) -> AppResult<()> {
    state.with_lib(|l| l.delete_project_entry(id, &path))
}

#[tauri::command]
pub fn import_into_project(
    state: State<AppState>,
    id: i64,
    source: String,
    dest_dir: String,
) -> AppResult<String> {
    state.with_lib(|l| l.import_into_project(id, Path::new(&source), &dest_dir))
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct CompileLine {
    project_id: i64,
    line: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileResponse {
    #[serde(flatten)]
    pub result: CompileResult,
    pub missing_citations: Vec<String>,
}

/// Regenerate refs.bib from the library, then compile with Tectonic.
/// Progress lines are emitted as `compile-output` events.
#[tauri::command]
pub async fn compile_project(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
    quick: Option<bool>,
    main_file: Option<String>,
) -> AppResult<CompileResponse> {
    let (root, main_file, sync) = state.with_lib(|l| {
        let p = l.get_project(id)?;
        let root = l.project_dir(&p);
        // An explicit main file (e.g. reviews/round-1/response.tex) overrides the
        // project's for this compile only.
        let main_file = match main_file.map(|m| m.trim().replace('\\', "/")).filter(|m| !m.is_empty()) {
            Some(m) => {
                safe_join(&root, &m)?;
                m
            }
            None => p.main_file,
        };
        let sync = l.sync_project_bibliography(id)?;
        Ok((root, main_file, sync))
    })?;
    let quick = quick.unwrap_or(false);

    let mut result = tauri::async_runtime::spawn_blocking(move || {
        compile::compile(&root, &main_file, quick, |line| {
            let _ = app.emit("compile-output", CompileLine { project_id: id, line: line.to_string() });
        })
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))??;

    // TeX already reports undefined citations; add guidance only where it helps.
    if !sync.library_only.is_empty() {
        result.problems.insert(
            0,
            Problem::simple(
                "warning",
                None,
                None,
                format!(
                    "{} citation(s) ({}) are in your library, but this paper only uses its own .bib file. Add `refs` to the bibliography (e.g. \\bibliography{{Reference,refs}}) to include library entries.",
                    sync.library_only.len(),
                    sync.library_only.iter().take(4).cloned().collect::<Vec<_>>().join(", ")
                ),
            ),
        );
    }
    Ok(CompileResponse { result, missing_citations: sync.missing })
}

fn project_root_and_stem(state: &AppState, id: i64) -> AppResult<(PathBuf, String)> {
    state.with_lib(|l| {
        let p = l.get_project(id)?;
        let stem = Path::new(&p.main_file)
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "main".into());
        Ok((l.project_dir(&p), stem))
    })
}

fn load_synctex(root: &Path, stem: &str) -> AppResult<SyncTex> {
    let path = root.join("build").join(format!("{stem}.synctex.gz"));
    if !path.is_file() {
        return Err(AppError::msg("Compile the project first"));
    }
    SyncTex::load(&path)
}

#[tauri::command]
pub fn synctex_forward(
    state: State<AppState>,
    id: i64,
    path: String,
    line: u32,
) -> AppResult<Option<PdfLocation>> {
    let (root, stem) = project_root_and_stem(&state, id)?;
    let file = safe_join(&root, &path)?;
    Ok(load_synctex(&root, &stem)?.forward(&file, line))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceHit {
    pub path: String,
    pub line: u32,
}

#[tauri::command]
pub fn synctex_inverse(
    state: State<AppState>,
    id: i64,
    page: u32,
    x: f64,
    y: f64,
) -> AppResult<Option<SourceHit>> {
    let (root, stem) = project_root_and_stem(&state, id)?;
    let hit = load_synctex(&root, &stem)?.inverse(page, x, y);
    Ok(hit.and_then(|h| {
        let abs = Path::new(&h.file);
        let abs = if abs.is_absolute() { abs.to_path_buf() } else { root.join(abs) };
        let canon_root = root.canonicalize().unwrap_or(root.clone());
        let canon = abs.canonicalize().unwrap_or(abs);
        canon
            .starts_with(&canon_root)
            .then(|| SourceHit { path: rel_path(&canon_root, &canon), line: h.line })
    }))
}

#[tauri::command]
pub fn tectonic_available() -> bool {
    compile::tectonic_path().is_some()
}

/// Add the entries of a project's .bib file to the library (so they autocomplete and
/// can be reused in other papers).
#[tauri::command]
pub fn import_project_bib(
    state: State<AppState>,
    id: i64,
    path: String,
) -> AppResult<crate::library::import::ImportSummary> {
    state.with_lib(|l| {
        let p = l.get_project(id)?;
        let file = safe_join(&l.project_dir(&p), &path)?;
        l.import_bibtex(&file, None, &mut |_, _| {})
    })
}

// ---------- M9: bidirectional library <-> manuscript relations ----------

#[tauri::command]
pub fn list_items_usage_summary(state: State<AppState>) -> AppResult<Vec<ItemUsageSummary>> {
    state.with_lib(|l| l.list_items_usage_summary())
}

#[tauri::command]
pub fn list_item_projects(state: State<AppState>, item_id: i64) -> AppResult<Vec<ItemProjectLink>> {
    state.with_lib(|l| l.list_item_projects(item_id))
}

#[tauri::command]
pub fn list_project_papers(
    state: State<AppState>,
    project_id: i64,
) -> AppResult<ProjectPapersReport> {
    state.with_lib(|l| l.list_project_papers(project_id))
}

#[tauri::command]
pub fn link_project_item(
    state: State<AppState>,
    project_id: i64,
    item_id: i64,
    role: String,
    note: String,
) -> AppResult<()> {
    state.with_lib(|l| l.link_project_item(project_id, item_id, &role, &note))
}

#[tauri::command]
pub fn unlink_project_item(
    state: State<AppState>,
    project_id: i64,
    item_id: i64,
) -> AppResult<()> {
    state.with_lib(|l| l.unlink_project_item(project_id, item_id))
}

// ---------- v0.2 Free features: Double-Blind Submission Exporter & Offline TeX Cache ----------

#[tauri::command]
pub async fn scan_submission_package(
    state: State<'_, AppState>,
    project_id: i64,
) -> AppResult<SubmissionScanReport> {
    let (dir, main_file) = state.with_lib(|l| {
        let p = l.get_project(project_id)?;
        Ok((l.project_dir(&p), p.main_file))
    })?;
    tauri::async_runtime::spawn_blocking(move || submission::scan_project(&dir, &main_file))
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
pub async fn export_submission_package(
    state: State<'_, AppState>,
    project_id: i64,
    dest_zip_path: String,
    options: SubmissionExportOptions,
) -> AppResult<SubmissionExportResult> {
    let (dir, main_file) = state.with_lib(|l| {
        let p = l.get_project(project_id)?;
        Ok((l.project_dir(&p), p.main_file))
    })?;
    let dest = PathBuf::from(dest_zip_path);
    tauri::async_runtime::spawn_blocking(move || {
        submission::export_submission_zip(&dir, &main_file, &dest, &options)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
pub async fn get_tex_cache_status() -> AppResult<TexCacheStatus> {
    tauri::async_runtime::spawn_blocking(move || Ok(tex_cache::cache_status()))
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
pub async fn warm_offline_tex_cache() -> AppResult<TexCacheWarmResult> {
    tauri::async_runtime::spawn_blocking(tex_cache::warm_offline_cache)
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}
