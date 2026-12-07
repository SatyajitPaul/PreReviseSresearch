//! Tauri IPC commands for the PDF reader (M4). Thin wrappers over `Library`.

use crate::annotations::pdf_embed::{self, PdfAnnotExportResult};
use crate::annotations::{Annotation, AnnotationInput, ItemNote};
use crate::commands::AppState;
use crate::error::{AppError, AppResult};
use std::path::PathBuf;
use tauri::State;

#[tauri::command]
pub fn list_annotations(state: State<AppState>, item_id: i64) -> AppResult<Vec<Annotation>> {
    state.with_lib(|l| l.list_annotations(item_id))
}

#[tauri::command]
pub fn create_annotation(state: State<AppState>, input: AnnotationInput) -> AppResult<Annotation> {
    state.with_lib(|l| l.create_annotation(input))
}

#[tauri::command]
pub fn update_annotation(
    state: State<AppState>,
    id: i64,
    color: Option<String>,
    comment: Option<String>,
) -> AppResult<Annotation> {
    state.with_lib(|l| l.update_annotation(id, color, comment))
}

#[tauri::command]
pub fn delete_annotation(state: State<AppState>, id: i64) -> AppResult<()> {
    state.with_lib(|l| l.delete_annotation(id))
}

#[tauri::command]
pub fn get_item_note(state: State<AppState>, item_id: i64) -> AppResult<Option<ItemNote>> {
    state.with_lib(|l| l.get_item_note(item_id))
}

#[tauri::command]
pub fn save_item_note(state: State<AppState>, item_id: i64, body: String) -> AppResult<ItemNote> {
    state.with_lib(|l| l.save_item_note(item_id, &body))
}

#[tauri::command]
pub fn set_last_page(state: State<AppState>, item_id: i64, page: i64) -> AppResult<()> {
    state.with_lib(|l| l.set_last_page(item_id, page))
}

#[tauri::command]
pub fn export_annotations_markdown(state: State<AppState>, item_id: i64) -> AppResult<String> {
    state.with_lib(|l| l.export_annotations_markdown(item_id))
}

#[tauri::command]
pub async fn export_annotated_pdf(
    state: State<'_, AppState>,
    item_id: i64,
    dest_path: String,
) -> AppResult<PdfAnnotExportResult> {
    let (src_pdf, annotations) = state.with_lib(|l| {
        let rel = l
            .get_item(item_id)?
            .pdf_path
            .ok_or_else(|| AppError::msg("This paper has no PDF attached."))?;
        let src = l.abs(&rel);
        let anns = l.list_annotations(item_id)?;
        Ok((src, anns))
    })?;
    let dest = PathBuf::from(dest_path);
    tauri::async_runtime::spawn_blocking(move || {
        pdf_embed::export_annotated_pdf(&src_pdf, &dest, &annotations)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}
