mod ai_detector;
mod assistant;
mod assistant_commands;
mod commands;
mod db;
mod error;
mod github;
mod github_commands;
mod library;
mod project_commands;
mod projects;
mod settings;
mod annotations;
mod annotation_commands;
mod tracker;
mod tracker_commands;

use commands::AppState;
use std::path::PathBuf;
use tauri::{Manager, RunEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let settings = settings::Settings::load();
    // Re-open the last library unless another machine holds its lock (or a debug build
    // points at the installed production library).
    let library = settings
        .library_path
        .as_ref()
        .map(PathBuf::from)
        .filter(|p| {
            settings::guard_not_production_library(p).is_ok()
                && db::Library::is_library(p)
                && db::Library::check_lock(p).is_none()
        })
        .and_then(|p| db::Library::open(&p).ok());

    let state = AppState {
        library: std::sync::Mutex::new(library),
        settings: std::sync::Mutex::new(settings),
    };

    let app = tauri::Builder::default()
        .setup(|app| {
            if !cfg!(debug_assertions) {
                return Ok(());
            }
            if let Some(win) = app.get_webview_window("main") {
                let current = win.title().unwrap_or_else(|_| "PreReviseResearch".into());
                if !current.contains("[DEV]") {
                    let _ = win.set_title(&format!("{current} [DEV]"));
                }
            }
            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .manage(state)
        .manage(assistant::service::AssistantRuntime::default())
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::save_settings,
            commands::check_library,
            commands::open_library,
            commands::current_library,
            commands::close_library,
            commands::list_items,
            commands::get_item,
            commands::create_item,
            commands::update_item,
            commands::set_item_status,
            commands::delete_items,
            commands::lookup_identifier,
            commands::add_by_identifier,
            commands::import_pdf,
            commands::attach_pdf,
            commands::pdf_abs_path,
            commands::list_tags,
            commands::set_item_tags,
            commands::add_tag_to_items,
            commands::list_collections,
            commands::create_collection,
            commands::rename_collection,
            commands::delete_collection,
            commands::add_to_collection,
            commands::remove_from_collection,
            commands::import_references,
            commands::default_zotero_path,
            commands::export_bibtex,
            commands::bibtex_for_items,
            project_commands::list_templates,
            project_commands::list_projects,
            project_commands::get_project,
            project_commands::create_project,
            project_commands::update_project,
            project_commands::delete_project,
            project_commands::list_project_files,
            project_commands::read_project_file,
            project_commands::write_project_file,
            project_commands::create_project_entry,
            project_commands::rename_project_entry,
            project_commands::delete_project_entry,
            project_commands::import_into_project,
            project_commands::compile_project,
            project_commands::synctex_forward,
            project_commands::synctex_inverse,
            project_commands::tectonic_available,
            project_commands::import_project_bib,
            annotation_commands::list_annotations,
            annotation_commands::create_annotation,
            annotation_commands::update_annotation,
            annotation_commands::delete_annotation,
            annotation_commands::get_item_note,
            annotation_commands::save_item_note,
            annotation_commands::set_last_page,
            annotation_commands::export_annotations_markdown,
            annotation_commands::export_annotated_pdf,
            tracker_commands::list_tracker_cards,
            tracker_commands::set_project_stage,
            tracker_commands::list_stage_history,
            tracker_commands::list_review_rounds,
            tracker_commands::create_review_round,
            tracker_commands::update_review_round,
            tracker_commands::delete_review_round,
            tracker_commands::list_review_comments,
            tracker_commands::split_review_text,
            tracker_commands::add_review_comments,
            tracker_commands::update_review_comment,
            tracker_commands::delete_review_comment,
            tracker_commands::reorder_review_comments,
            tracker_commands::generate_response_letter,
            tracker_commands::upcoming_deadlines,
            tracker_commands::snapshot_project,
            tracker_commands::list_snapshots,
            tracker_commands::diff_snapshots,
            tracker_commands::restore_snapshot,
            // M9: relations, offline hybrid AI detector & Research Hub
            project_commands::list_items_usage_summary,
            project_commands::list_item_projects,
            project_commands::list_project_papers,
            project_commands::link_project_item,
            project_commands::unlink_project_item,
            tracker_commands::analyze_project_ai,
            tracker_commands::analyze_item_ai,
            tracker_commands::get_project_note,
            tracker_commands::save_project_note,
            tracker_commands::list_brainstorm_items,
            tracker_commands::create_brainstorm_item,
            tracker_commands::update_brainstorm_item,
            tracker_commands::delete_brainstorm_item,
            tracker_commands::list_discussions,
            tracker_commands::create_discussion,
            tracker_commands::update_discussion,
            tracker_commands::delete_discussion,
            tracker_commands::list_project_tasks,
            tracker_commands::create_project_task,
            tracker_commands::update_project_task,
            tracker_commands::delete_project_task,
            tracker_commands::get_project_readiness,
            // v0.2 free features
            tracker_commands::generate_revision_diff_pdf,
            tracker_commands::get_git_remote_status,
            tracker_commands::set_git_remote,
            tracker_commands::git_push_remote,
            tracker_commands::git_pull_remote,
            project_commands::scan_submission_package,
            project_commands::export_submission_package,
            project_commands::get_tex_cache_status,
            project_commands::warm_offline_tex_cache,
            // Phase 1: Professor-friendly GitHub collaboration & unified snapshots
            github_commands::github_auth_status,
            github_commands::github_set_client_id,
            github_commands::github_start_device_login,
            github_commands::github_poll_device_login,
            github_commands::github_sign_in_with_token,
            github_commands::github_sign_out,
            github_commands::github_list_repos,
            github_commands::github_list_invitations,
            github_commands::github_accept_and_import_invitation,
            github_commands::github_import_repo,
            github_commands::github_publish_project,
            github_commands::github_unlink_project,
            github_commands::github_list_collaborators,
            github_commands::github_invite_collaborator,
            github_commands::github_remove_collaborator,
            github_commands::github_sync_project,
            github_commands::github_list_commits,
            github_commands::github_diff_commits,
            github_commands::github_generate_revision_diff_pdf,
            github_commands::github_restore_commit,
            // M10 Paper Intelligence (Phases 1-3: setup, PDF & Editor Q&A)
            assistant_commands::assistant_get_status,
            assistant_commands::assistant_profile_device,
            assistant_commands::assistant_propose_ceiling,
            assistant_commands::assistant_start_setup,
            assistant_commands::assistant_list_models,
            assistant_commands::assistant_download_model,
            assistant_commands::assistant_ensure_starter_model,
            assistant_commands::assistant_cancel_job,
            assistant_commands::assistant_calibrate,
            assistant_commands::assistant_set_ceiling,
            assistant_commands::assistant_reset_safe_defaults,
            assistant_commands::assistant_disable,
            assistant_commands::assistant_remove_data,
            assistant_commands::assistant_enable,
            assistant_commands::assistant_hf_auth_status,
            assistant_commands::assistant_set_hf_token,
            assistant_commands::assistant_clear_hf_token,
            assistant_commands::assistant_index_paper,
            assistant_commands::assistant_reindex_project,
            assistant_commands::assistant_index_status,
            assistant_commands::assistant_ask,
            assistant_commands::assistant_list_chat,
            assistant_commands::assistant_clear_chat,
        ])
        .build(tauri::generate_context!())
        .expect("error while building PreReviseResearch");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            handle.state::<assistant::service::AssistantRuntime>().shutdown();
            let state = handle.state::<AppState>();
            let lib = state.library.lock().ok().and_then(|mut g| g.take());
            if let Some(lib) = lib {
                lib.close();
            }
        }
    });
}
