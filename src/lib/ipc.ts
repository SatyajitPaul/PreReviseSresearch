import { invoke } from "@tauri-apps/api/core";
import type {
  AddResult,
  CommentDraft,
  DeadlineAlert,
  FileDiff,
  ReviewComment,
  ReviewCommentUpdate,
  ReviewRound,
  Snapshot,
  Stage,
  StageEvent,
  TrackerCard,
  Annotation,
  AnnotationInput,
  ItemNote,
  Collection,
  CompileResponse,
  FileEntry,
  ImportSummary,
  PdfLocation,
  Project,
  SourceHit,
  TemplateInfo,
  Item,
  ItemFilter,
  ItemInput,
  LibraryInfo,
  OpenCheck,
  PdfImport,
  ReadStatus,
  Settings,
  Tag,
  // M9
  AiReport,
  BrainstormItem,
  BrainstormSection,
  BrainstormStatus,
  DiscussionEntry,
  DiscussionKind,
  ItemProjectLink,
  ItemUsageSummary,
  PaperRole,
  ProjectNote,
  ProjectPapersReport,
  ProjectReadiness,
  ProjectTask,
  TaskKind,
  // v0.2 free features
  GitRemoteStatus,
  GitSyncResult,
  RevisionDiffResult,
  SubmissionExportOptions,
  SubmissionExportResult,
  SubmissionScanReport,
  TexCacheStatus,
  TexCacheWarmResult,
  // Phase 1 GitHub collaboration
  ConflictResolution,
  GitHubAuthStatus,
  GitHubCollaborator,
  GitHubCommitEntry,
  GitHubDevicePoll,
  GitHubDeviceStart,
  GitHubImportResult,
  GitHubInvitation,
  GitHubRepoSummary,
  GitHubSyncResult,
  PdfAnnotExportResult,
  // M10 Paper Intelligence
  AskScope,
  AssistantStatus,
  Ceiling,
  CeilingMode,
  CeilingProposal,
  CalibrationResult,
  ChatMessage,
  DeviceProfile,
  HfAuthStatus,
  IndexStatus,
  ModelList,
  PdfUnitInput,
  RemoveScope,
} from "./types";

// Typed wrappers around Tauri commands (see src-tauri/src/commands.rs).
export const api = {
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<Settings>("save_settings", { settings }),

  checkLibrary: (path: string) => invoke<OpenCheck>("check_library", { path }),
  openLibrary: (path: string) => invoke<LibraryInfo>("open_library", { path }),
  currentLibrary: () => invoke<LibraryInfo | null>("current_library"),
  closeLibrary: () => invoke<void>("close_library"),

  listItems: (filter: ItemFilter) => invoke<Item[]>("list_items", { filter }),
  getItem: (id: number) => invoke<Item>("get_item", { id }),
  createItem: (input: ItemInput) => invoke<AddResult>("create_item", { input }),
  updateItem: (id: number, input: ItemInput) => invoke<Item>("update_item", { id, input }),
  setItemStatus: (id: number, readStatus: ReadStatus, rating: number) =>
    invoke<void>("set_item_status", { id, readStatus, rating }),
  deleteItems: (ids: number[]) => invoke<void>("delete_items", { ids }),
  lookupIdentifier: (input: string) => invoke<ItemInput>("lookup_identifier", { input }),
  addByIdentifier: (input: string) => invoke<AddResult>("add_by_identifier", { input }),
  importPdf: (args: {
    path: string;
    firstPagesText: string;
    fulltext: string;
    fallbackTitle: string;
  }) => invoke<PdfImport>("import_pdf", args),
  attachPdf: (itemId: number, path: string, fulltext: string) =>
    invoke<Item>("attach_pdf", { itemId, path, fulltext }),
  pdfAbsPath: (itemId: number) => invoke<string | null>("pdf_abs_path", { itemId }),

  listTags: () => invoke<Tag[]>("list_tags"),
  setItemTags: (itemId: number, tags: string[]) => invoke<void>("set_item_tags", { itemId, tags }),
  addTagToItems: (itemIds: number[], tag: string) =>
    invoke<void>("add_tag_to_items", { itemIds, tag }),

  listCollections: () => invoke<Collection[]>("list_collections"),
  createCollection: (name: string, parentId?: number | null) =>
    invoke<number>("create_collection", { name, parentId: parentId ?? null }),
  renameCollection: (id: number, name: string) => invoke<void>("rename_collection", { id, name }),
  deleteCollection: (id: number) => invoke<void>("delete_collection", { id }),
  addToCollection: (collectionId: number, itemIds: number[]) =>
    invoke<void>("add_to_collection", { collectionId, itemIds }),
  removeFromCollection: (collectionId: number, itemIds: number[]) =>
    invoke<void>("remove_from_collection", { collectionId, itemIds }),

  importReferences: (kind: "bibtex" | "csl" | "zotero", path: string, intoCollection?: string | null) =>
    invoke<ImportSummary>("import_references", { kind, path, intoCollection: intoCollection ?? null }),
  defaultZoteroPath: () => invoke<string | null>("default_zotero_path"),
  exportBibtex: (itemIds: number[], path: string, includeAbstract = false) =>
    invoke<number>("export_bibtex", { itemIds, path, includeAbstract }),
  bibtexForItems: (itemIds: number[]) => invoke<string>("bibtex_for_items", { itemIds }),

  // reader: annotations & notes (docs/contracts/m4-reader.md)
  listAnnotations: (itemId: number) => invoke<Annotation[]>("list_annotations", { itemId }),
  createAnnotation: (input: AnnotationInput) => invoke<Annotation>("create_annotation", { input }),
  updateAnnotation: (id: number, changes: { color?: string | null; comment?: string | null }) =>
    invoke<Annotation>("update_annotation", {
      id,
      color: changes.color ?? null,
      comment: changes.comment ?? null,
    }),
  deleteAnnotation: (id: number) => invoke<void>("delete_annotation", { id }),
  getItemNote: (itemId: number) => invoke<ItemNote | null>("get_item_note", { itemId }),
  saveItemNote: (itemId: number, body: string) => invoke<ItemNote>("save_item_note", { itemId, body }),
  setLastPage: (itemId: number, page: number) => invoke<void>("set_last_page", { itemId, page }),
  exportAnnotationsMarkdown: (itemId: number) =>
    invoke<string>("export_annotations_markdown", { itemId }),
  exportAnnotatedPdf: (itemId: number, destPath: string) =>
    invoke<PdfAnnotExportResult>("export_annotated_pdf", { itemId, destPath }),

  // writing projects
  listTemplates: () => invoke<TemplateInfo[]>("list_templates"),
  listProjects: () => invoke<Project[]>("list_projects"),
  getProject: (id: number) => invoke<Project>("get_project", { id }),
  createProject: (title: string, template: string, venue: string) =>
    invoke<Project>("create_project", { title, template, venue }),
  updateProject: (p: Pick<Project, "id" | "title" | "venue" | "deadline" | "mainFile">) =>
    invoke<Project>("update_project", {
      id: p.id,
      title: p.title,
      venue: p.venue,
      deadline: p.deadline,
      mainFile: p.mainFile,
    }),
  deleteProject: (id: number) => invoke<void>("delete_project", { id }),
  listProjectFiles: (id: number) => invoke<FileEntry[]>("list_project_files", { id }),
  readProjectFile: (id: number, path: string) => invoke<string>("read_project_file", { id, path }),
  writeProjectFile: (id: number, path: string, content: string) =>
    invoke<void>("write_project_file", { id, path, content }),
  createProjectEntry: (id: number, path: string, isDir: boolean) =>
    invoke<void>("create_project_entry", { id, path, isDir }),
  renameProjectEntry: (id: number, from: string, to: string) =>
    invoke<void>("rename_project_entry", { id, from, to }),
  deleteProjectEntry: (id: number, path: string) =>
    invoke<void>("delete_project_entry", { id, path }),
  importIntoProject: (id: number, source: string, destDir: string) =>
    invoke<string>("import_into_project", { id, source, destDir }),
  /** `mainFile` (project-relative) overrides the project's main file for this compile only. */
  compileProject: (id: number, quick = false, mainFile?: string) =>
    invoke<CompileResponse>("compile_project", { id, quick, mainFile: mainFile ?? null }),
  importProjectBib: (id: number, path: string) =>
    invoke<ImportSummary>("import_project_bib", { id, path }),
  synctexForward: (id: number, path: string, line: number) =>
    invoke<PdfLocation | null>("synctex_forward", { id, path, line }),
  synctexInverse: (id: number, page: number, x: number, y: number) =>
    invoke<SourceHit | null>("synctex_inverse", { id, page, x, y }),
  tectonicAvailable: () => invoke<boolean>("tectonic_available"),

  // ---- M7 tracker (contract: docs/contracts/m7-tracker.md) ----
  listTrackerCards: () => invoke<TrackerCard[]>("list_tracker_cards"),
  setProjectStage: (id: number, stage: Stage, note = "") =>
    invoke<Project>("set_project_stage", { id, stage, note }),
  listStageHistory: (projectId: number) =>
    invoke<StageEvent[]>("list_stage_history", { projectId }),
  listReviewRounds: (projectId: number) =>
    invoke<ReviewRound[]>("list_review_rounds", { projectId }),
  createReviewRound: (projectId: number, receivedAt: string | null = null, dueAt: string | null = null) =>
    invoke<ReviewRound>("create_review_round", { projectId, receivedAt, dueAt }),
  updateReviewRound: (id: number, receivedAt: string | null, dueAt: string | null, decision: string) =>
    invoke<ReviewRound>("update_review_round", { id, receivedAt, dueAt, decision }),
  deleteReviewRound: (id: number) => invoke<void>("delete_review_round", { id }),
  listReviewComments: (roundId: number) =>
    invoke<ReviewComment[]>("list_review_comments", { roundId }),
  splitReviewText: (text: string) => invoke<CommentDraft[]>("split_review_text", { text }),
  addReviewComments: (roundId: number, drafts: CommentDraft[]) =>
    invoke<ReviewComment[]>("add_review_comments", { roundId, drafts }),
  updateReviewComment: (update: ReviewCommentUpdate) =>
    invoke<ReviewComment>("update_review_comment", { update }),
  deleteReviewComment: (id: number) => invoke<void>("delete_review_comment", { id }),
  reorderReviewComments: (roundId: number, ids: number[]) =>
    invoke<void>("reorder_review_comments", { roundId, ids }),
  /** Returns the project-relative path of the generated `.tex`. */
  generateResponseLetter: (roundId: number) =>
    invoke<string>("generate_response_letter", { roundId }),
  upcomingDeadlines: (withinDays: number) =>
    invoke<DeadlineAlert[]>("upcoming_deadlines", { withinDays }),
  snapshotProject: (projectId: number, message: string) =>
    invoke<Snapshot>("snapshot_project", { projectId, message }),
  listSnapshots: (projectId: number) => invoke<Snapshot[]>("list_snapshots", { projectId }),
  /** `to = null` compares against the current working files. */
  diffSnapshots: (projectId: number, from: string, to: string | null = null) =>
    invoke<FileDiff[]>("diff_snapshots", { projectId, from, to }),
  restoreSnapshot: (projectId: number, id: string) =>
    invoke<Snapshot>("restore_snapshot", { projectId, id }),

  // ---- M9 (v0.1.6): Relations, Offline Hybrid AI Detector & Research Hub ----
  listItemsUsageSummary: () => invoke<ItemUsageSummary[]>("list_items_usage_summary"),
  listItemProjects: (itemId: number) => invoke<ItemProjectLink[]>("list_item_projects", { itemId }),
  listProjectPapers: (projectId: number) =>
    invoke<ProjectPapersReport>("list_project_papers", { projectId }),
  linkProjectItem: (projectId: number, itemId: number, role: PaperRole, note = "") =>
    invoke<void>("link_project_item", { projectId, itemId, role, note }),
  unlinkProjectItem: (projectId: number, itemId: number) =>
    invoke<void>("unlink_project_item", { projectId, itemId }),

  analyzeProjectAi: (projectId: number) => invoke<AiReport>("analyze_project_ai", { projectId }),
  analyzeItemAi: (itemId: number) => invoke<AiReport>("analyze_item_ai", { itemId }),

  getProjectNote: (projectId: number) =>
    invoke<ProjectNote | null>("get_project_note", { projectId }),
  saveProjectNote: (projectId: number, body: string) =>
    invoke<ProjectNote>("save_project_note", { projectId, body }),

  listBrainstormItems: (projectId: number) =>
    invoke<BrainstormItem[]>("list_brainstorm_items", { projectId }),
  createBrainstormItem: (
    projectId: number,
    section: BrainstormSection,
    title: string,
    body = "",
    status: BrainstormStatus = "idea",
  ) =>
    invoke<BrainstormItem>("create_brainstorm_item", {
      projectId,
      section,
      title,
      body,
      status,
    }),
  updateBrainstormItem: (
    id: number,
    section: BrainstormSection,
    title: string,
    body: string,
    status: BrainstormStatus,
  ) => invoke<BrainstormItem>("update_brainstorm_item", { id, section, title, body, status }),
  deleteBrainstormItem: (id: number) => invoke<void>("delete_brainstorm_item", { id }),

  listDiscussions: (projectId: number) =>
    invoke<DiscussionEntry[]>("list_discussions", { projectId }),
  createDiscussion: (
    projectId: number,
    author: string,
    kind: DiscussionKind,
    body: string,
    linkedFile: string | null = null,
    linkedLine: number | null = null,
  ) =>
    invoke<DiscussionEntry>("create_discussion", {
      projectId,
      author,
      kind,
      body,
      linkedFile,
      linkedLine,
    }),
  updateDiscussion: (
    id: number,
    author: string,
    kind: DiscussionKind,
    body: string,
    resolved: boolean,
    linkedFile: string | null = null,
    linkedLine: number | null = null,
  ) =>
    invoke<DiscussionEntry>("update_discussion", {
      id,
      author,
      kind,
      body,
      resolved,
      linkedFile,
      linkedLine,
    }),
  deleteDiscussion: (id: number) => invoke<void>("delete_discussion", { id }),

  listProjectTasks: (projectId: number, kind?: TaskKind | null) =>
    invoke<ProjectTask[]>("list_project_tasks", { projectId, kind: kind ?? null }),
  createProjectTask: (projectId: number, kind: TaskKind, category: string, title: string) =>
    invoke<ProjectTask>("create_project_task", { projectId, kind, category, title }),
  updateProjectTask: (id: number, title: string, category: string, done: boolean) =>
    invoke<ProjectTask>("update_project_task", { id, title, category, done }),
  deleteProjectTask: (id: number) => invoke<void>("delete_project_task", { id }),

  getProjectReadiness: (projectId: number) =>
    invoke<ProjectReadiness>("get_project_readiness", { projectId }),

  // v0.2 Free features: Revision Diff PDF, Double-Blind Submission Exporter, Git Remote Sync, Offline TeX Cache
  generateRevisionDiffPdf: (
    projectId: number,
    fromCommit: string,
    toCommit?: string | null,
  ) =>
    invoke<RevisionDiffResult>("generate_revision_diff_pdf", {
      projectId,
      fromCommit,
      toCommit: toCommit ?? null,
    }),

  scanSubmissionPackage: (projectId: number) =>
    invoke<SubmissionScanReport>("scan_submission_package", { projectId }),
  exportSubmissionPackage: (
    projectId: number,
    destZipPath: string,
    options: SubmissionExportOptions,
  ) =>
    invoke<SubmissionExportResult>("export_submission_package", {
      projectId,
      destZipPath,
      options,
    }),

  getGitRemoteStatus: (projectId: number) =>
    invoke<GitRemoteStatus>("get_git_remote_status", { projectId }),
  setGitRemote: (projectId: number, url: string, branch = "main") =>
    invoke<GitRemoteStatus>("set_git_remote", { projectId, url, branch }),
  gitPushRemote: (projectId: number, commitMessage: string, token?: string | null) =>
    invoke<GitSyncResult>("git_push_remote", {
      projectId,
      commitMessage,
      token: token ?? null,
    }),
  gitPullRemote: (projectId: number, token?: string | null) =>
    invoke<GitSyncResult>("git_pull_remote", { projectId, token: token ?? null }),

  getTexCacheStatus: () => invoke<TexCacheStatus>("get_tex_cache_status"),
  warmOfflineTexCache: () => invoke<TexCacheWarmResult>("warm_offline_tex_cache"),

  // Phase 1: Professor-Friendly GitHub Collaboration & Unified Snapshots
  githubAuthStatus: () => invoke<GitHubAuthStatus>("github_auth_status"),
  githubSetClientId: (clientId: string) =>
    invoke<GitHubAuthStatus>("github_set_client_id", { clientId }),
  githubStartDeviceLogin: () => invoke<GitHubDeviceStart>("github_start_device_login"),
  githubPollDeviceLogin: (deviceCode: string) =>
    invoke<GitHubDevicePoll>("github_poll_device_login", { deviceCode }),
  githubSignInWithToken: (token: string) =>
    invoke<GitHubAuthStatus>("github_sign_in_with_token", { token }),
  githubSignOut: () => invoke<void>("github_sign_out"),

  githubListRepos: () => invoke<GitHubRepoSummary[]>("github_list_repos"),
  githubListInvitations: () => invoke<GitHubInvitation[]>("github_list_invitations"),
  githubAcceptAndImportInvitation: (
    invitationId: number,
    owner: string,
    repo: string,
    importBib = true,
  ) =>
    invoke<GitHubImportResult>("github_accept_and_import_invitation", {
      invitationId,
      owner,
      repo,
      importBib,
    }),
  githubImportRepo: (
    repoUrlOrFullName: string,
    branch?: string | null,
    subpath?: string | null,
    importBib = true,
  ) =>
    invoke<GitHubImportResult>("github_import_repo", {
      repoUrlOrFullName,
      branch: branch ?? null,
      subpath: subpath ?? null,
      importBib,
    }),

  githubPublishProject: (
    projectId: number,
    repoName: string,
    isPrivate = true,
    description = "",
  ) =>
    invoke<Project>("github_publish_project", {
      projectId,
      repoName,
      isPrivate,
      description,
    }),
  githubUnlinkProject: (projectId: number) =>
    invoke<Project>("github_unlink_project", { projectId }),

  githubListCollaborators: (projectId: number) =>
    invoke<GitHubCollaborator[]>("github_list_collaborators", { projectId }),
  githubInviteCollaborator: (projectId: number, usernameOrUrl: string) =>
    invoke<GitHubCollaborator[]>("github_invite_collaborator", {
      projectId,
      usernameOrUrl,
    }),
  githubRemoveCollaborator: (
    projectId: number,
    username: string,
    invitationId?: number | null,
  ) =>
    invoke<GitHubCollaborator[]>("github_remove_collaborator", {
      projectId,
      username,
      invitationId: invitationId ?? null,
    }),

  githubSyncProject: (
    projectId: number,
    commitMessage = "",
    coAuthors: string[] = [],
    resolutions: ConflictResolution[] = [],
  ) =>
    invoke<GitHubSyncResult>("github_sync_project", {
      projectId,
      commitMessage,
      coAuthors,
      resolutions,
    }),
  githubListCommits: (projectId: number) =>
    invoke<GitHubCommitEntry[]>("github_list_commits", { projectId }),
  githubDiffCommits: (projectId: number, fromSha: string, toSha?: string | null) =>
    invoke<FileDiff[]>("github_diff_commits", {
      projectId,
      fromSha,
      toSha: toSha ?? null,
    }),
  githubGenerateRevisionDiffPdf: (
    projectId: number,
    fromSha: string,
    toSha?: string | null,
  ) =>
    invoke<RevisionDiffResult>("github_generate_revision_diff_pdf", {
      projectId,
      fromSha,
      toSha: toSha ?? null,
    }),
  githubRestoreCommit: (projectId: number, sha: string) =>
    invoke<Snapshot>("github_restore_commit", { projectId, sha }),

  // M10 Paper Intelligence (Phase 1: setup). Progress arrives on `assistant://progress`,
  // status changes on `assistant://state` (see ASSISTANT_EVENTS in types.ts).
  assistantGetStatus: () => invoke<AssistantStatus>("assistant_get_status"),
  assistantProfileDevice: () => invoke<DeviceProfile>("assistant_profile_device"),
  assistantProposeCeiling: (mode: CeilingMode) =>
    invoke<CeilingProposal>("assistant_propose_ceiling", { mode }),
  assistantStartSetup: (ceiling: Ceiling) =>
    invoke<AssistantStatus>("assistant_start_setup", { ceiling }),
  assistantListModels: () => invoke<ModelList>("assistant_list_models"),
  /** Starts a background download (runtime + default embedder if missing + this model). Returns the job id. */
  assistantDownloadModel: (modelId: string) =>
    invoke<string>("assistant_download_model", { modelId }),
  /** Quietly fetches the tiny starter model in the background if none is installed yet. */
  assistantEnsureStarterModel: () => invoke<string | null>("assistant_ensure_starter_model"),
  /** Cancels (pauses) a job; a later download of the same model resumes from the partial file. */
  assistantCancelJob: (jobId: string) => invoke<void>("assistant_cancel_job", { jobId }),
  assistantCalibrate: (modelId: string) =>
    invoke<CalibrationResult>("assistant_calibrate", { modelId }),
  /** Lower-only: every field must be <= the setup maximum. */
  assistantSetCeiling: (ceiling: Ceiling) =>
    invoke<AssistantStatus>("assistant_set_ceiling", { ceiling }),
  assistantResetSafeDefaults: () => invoke<AssistantStatus>("assistant_reset_safe_defaults"),
  assistantDisable: () => invoke<AssistantStatus>("assistant_disable"),
  /** Re-enable after Disable, keeping setup when it is still valid (no hardware downgrade). */
  assistantEnable: () => invoke<AssistantStatus>("assistant_enable"),
  assistantRemoveData: (scope: RemoveScope) =>
    invoke<AssistantStatus>("assistant_remove_data", { scope }),
  assistantHfAuthStatus: () => invoke<HfAuthStatus>("assistant_hf_auth_status"),
  assistantSetHfToken: (token: string) => invoke<HfAuthStatus>("assistant_set_hf_token", { token }),
  assistantClearHfToken: () => invoke<HfAuthStatus>("assistant_clear_hf_token"),
  // M10 Paper Intelligence (Phases 2 & 3: per-document indexing & grounded Q&A)
  assistantIndexPaper: (itemId: number, units: PdfUnitInput[]) =>
    invoke<IndexStatus>("assistant_index_paper", { itemId, units }),
  assistantReindexProject: (projectId: number) =>
    invoke<IndexStatus>("assistant_reindex_project", { projectId }),
  assistantIndexStatus: (scope: AskScope) =>
    invoke<IndexStatus>("assistant_index_status", { scope }),
  assistantAsk: (scope: AskScope, question: string) =>
    invoke<ChatMessage>("assistant_ask", { scope, question }),
  assistantListChat: (scope: AskScope) =>
    invoke<ChatMessage[]>("assistant_list_chat", { scope }),
  assistantClearChat: (scope: AskScope) =>
    invoke<void>("assistant_clear_chat", { scope }),
};

export function errorMessage(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return JSON.stringify(e);
}
