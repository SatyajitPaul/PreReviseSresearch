//! M10 Paper Intelligence — AnswerProvider seam (§2.1) and managed local llama-server runner.
//!
//! - `AnswerProvider` takes a self-contained `AnswerRequest` (never file paths or whole PDFs).
//! - `ManagedLlamaServer` keeps a warm `llama-server` process across follow-up questions in the
//!   same session, auto-reaps after `IDLE_UNLOAD_SECS` (5 minutes) so 4 GB RAM devices never hold
//!   a model in RAM forever, falls back from GPU to CPU if needed, and shares the exact same
//!   `Child` slot with `AssistantRuntime` so disable / exit / calibrate kill it cleanly.
//! - `MockProvider` allows deterministic end-to-end testing in CI with zero hardware/network.
use super::*;
use std::collections::VecDeque;
use std::future::Future;
use std::pin::Pin;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Auto-unload idle llama-server after 5 minutes to protect RAM on 4-8 GB laptops.
pub const IDLE_UNLOAD_SECS: u64 = 300;
const HEALTH_TIMEOUT: Duration = Duration::from_secs(120);
const CHAT_TIMEOUT: Duration = Duration::from_secs(180);

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// §2.1 Seam 1: `LocalProvider` today; a future `CloudProvider` plugs into this exact trait.
pub trait AnswerProvider: Send + Sync {
    fn kind(&self) -> ProviderKind;
    fn generate<'a>(
        &'a self,
        request: &'a AnswerRequest,
        built: &'a prompt::BuiltPrompt,
    ) -> BoxFuture<'a, AppResult<String>>;
}

/// Metadata of the currently warm `llama-server` process.
#[derive(Debug, Clone)]
pub struct WarmServerMeta {
    pub model_id: String,
    pub plan: RuntimePlan,
    pub port: u16,
    pub api_key: String,
    pub last_used: Instant,
}

/// Coordinates a single warm `llama-server` instance inside `AssistantRuntime`.
#[derive(Clone)]
pub struct LocalServerPool {
    slot: Arc<Mutex<Option<Child>>>,
    meta: Arc<Mutex<Option<WarmServerMeta>>>,
    /// Serializes inference requests (`parallel = 1` per contract §5).
    infer_lock: Arc<tokio::sync::Mutex<()>>,
}

impl LocalServerPool {
    pub fn new(slot: Arc<Mutex<Option<Child>>>) -> Self {
        Self {
            slot,
            meta: Arc::new(Mutex::new(None)),
            infer_lock: Arc::new(tokio::sync::Mutex::new(())),
        }
    }

    pub fn stop(&self) {
        *self.meta.lock().unwrap_or_else(|e| e.into_inner()) = None;
        calibrate::kill_slot(&self.slot);
    }

    pub fn reap_if_idle(&self) {
        let should_stop = {
            let g = self.meta.lock().unwrap_or_else(|e| e.into_inner());
            g.as_ref()
                .is_some_and(|m| m.last_used.elapsed() >= Duration::from_secs(IDLE_UNLOAD_SECS))
        };
        if should_stop {
            self.stop();
        }
    }

    fn is_alive(&self) -> bool {
        let mut g = self.slot.lock().unwrap_or_else(|e| e.into_inner());
        matches!(g.as_mut().map(|c| c.try_wait()), Some(Ok(None)))
    }

    fn exited_status(&self) -> Option<String> {
        let mut g = self.slot.lock().unwrap_or_else(|e| e.into_inner());
        match g.as_mut().map(|c| c.try_wait()) {
            Some(Ok(Some(status))) => Some(status.to_string()),
            None => Some("stopped".into()),
            _ => None,
        }
    }

    async fn spawn_and_wait(
        &self,
        server_bin: &Path,
        model_id: &str,
        model_path: &Path,
        plan: &RuntimePlan,
    ) -> AppResult<WarmServerMeta> {
        self.stop();

        let port = calibrate::free_port()?;
        let api_key = calibrate::random_api_key();

        let mut cmd = Command::new(server_bin);
        cmd.args(runtime::server_args(model_path, plan, port, &api_key, false))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        if let Some(dir) = server_bin.parent() {
            cmd.current_dir(dir);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS
            cmd.creation_flags(0x0800_0000 | 0x0000_4000);
        }
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            extern "C" {
                fn setpriority(which: i32, who: u32, prio: i32) -> i32;
            }
            unsafe {
                cmd.pre_exec(|| {
                    let _ = setpriority(0, 0, 10);
                    Ok(())
                });
            }
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| AppError::msg(format!("Couldn't start the Paper Intelligence runtime: {e}")))?;

        let stderr_tail: Arc<Mutex<VecDeque<String>>> =
            Arc::new(Mutex::new(VecDeque::with_capacity(8)));
        let mut stderr_handle = child.stderr.take().map(|stderr| {
            let tail = stderr_tail.clone();
            std::thread::spawn(move || {
                use std::io::{BufRead, BufReader};
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    let mut g = tail.lock().unwrap_or_else(|e| e.into_inner());
                    if g.len() >= 8 {
                        g.pop_front();
                    }
                    g.push_back(trimmed.chars().take(200).collect());
                }
            })
        });

        *self.slot.lock().unwrap_or_else(|e| e.into_inner()) = Some(child);

        let client = reqwest::Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(10))
            .build()?;
        let base = format!("http://127.0.0.1:{port}");
        let started = Instant::now();

        loop {
            if let Some(status) = self.exited_status() {
                self.stop();
                if let Some(h) = stderr_handle.take() {
                    let _ = h.join();
                }
                let detail = stderr_tail
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .iter()
                    .cloned()
                    .collect::<Vec<_>>()
                    .join(" | ");
                let suffix = if detail.is_empty() {
                    String::new()
                } else {
                    format!(" ({detail})")
                };
                return Err(AppError::msg(format!(
                    "The local model server stopped while loading ({status}){suffix}."
                )));
            }
            if started.elapsed() > HEALTH_TIMEOUT {
                self.stop();
                return Err(AppError::msg("The local model took too long to load."));
            }
            let ok = client
                .get(format!("{base}/health"))
                .bearer_auth(&api_key)
                .send()
                .await
                .map(|r| r.status().is_success())
                .unwrap_or(false);
            if ok {
                break;
            }
            tokio::time::sleep(Duration::from_millis(200)).await;
        }

        let warm = WarmServerMeta {
            model_id: model_id.to_string(),
            plan: plan.clone(),
            port,
            api_key,
            last_used: Instant::now(),
        };
        *self.meta.lock().unwrap_or_else(|e| e.into_inner()) = Some(warm.clone());

        // Schedule a lightweight background idle check so RAM is freed after inactivity.
        let pool_weak = self.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_secs(IDLE_UNLOAD_SECS + 5)).await;
            pool_weak.reap_if_idle();
        });

        Ok(warm)
    }

    async fn ensure_ready(
        &self,
        server_bin: &Path,
        model_id: &str,
        model_path: &Path,
        plan: &RuntimePlan,
    ) -> AppResult<WarmServerMeta> {
        if self.is_alive() {
            let mut g = self.meta.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(m) = g.as_mut() {
                if m.model_id == model_id && m.plan == *plan {
                    m.last_used = Instant::now();
                    return Ok(m.clone());
                }
            }
        }
        match self.spawn_and_wait(server_bin, model_id, model_path, plan).await {
            Ok(warm) => Ok(warm),
            Err(first_err) if plan.gpu_layers > 0 => {
                // Automatic CPU fallback when Vulkan/Metal init fails on a user's machine.
                let mut cpu_plan = plan.clone();
                cpu_plan.gpu_layers = 0;
                self.spawn_and_wait(server_bin, model_id, model_path, &cpu_plan)
                    .await
                    .map_err(|_| first_err)
            }
            Err(e) => Err(e),
        }
    }

    pub async fn chat_json(
        &self,
        server_bin: &Path,
        model_id: &str,
        model_path: &Path,
        plan: &RuntimePlan,
        system: &str,
        user: &str,
    ) -> AppResult<String> {
        let _guard = self.infer_lock.lock().await;
        let warm = self
            .ensure_ready(server_bin, model_id, model_path, plan)
            .await?;

        let client = reqwest::Client::builder()
            .no_proxy()
            .timeout(CHAT_TIMEOUT)
            .build()?;
        let url = format!("http://127.0.0.1:{}/v1/chat/completions", warm.port);

        let body_strict = serde_json::json!({
            "messages": [
                { "role": "system", "content": system },
                { "role": "user", "content": user }
            ],
            "temperature": 0.0,
            "max_tokens": 512,
            "response_format": { "type": "json_object" },
            "chat_template_kwargs": { "enable_thinking": false }
        });

        let mut resp = client
            .post(&url)
            .bearer_auth(&warm.api_key)
            .json(&body_strict)
            .send()
            .await
            .map_err(|e| AppError::msg(format!("Local model request failed: {e}")))?;

        // Fallback for llama-server builds that don't accept `chat_template_kwargs` or `response_format`.
        if resp.status() == reqwest::StatusCode::BAD_REQUEST
            || resp.status() == reqwest::StatusCode::UNPROCESSABLE_ENTITY
        {
            let body_compat = serde_json::json!({
                "messages": [
                    { "role": "system", "content": system },
                    { "role": "user", "content": format!("{user}\n/no_think") }
                ],
                "temperature": 0.0,
                "max_tokens": 512
            });
            resp = client
                .post(&url)
                .bearer_auth(&warm.api_key)
                .json(&body_compat)
                .send()
                .await
                .map_err(|e| AppError::msg(format!("Local model request failed: {e}")))?;
        }

        if !resp.status().is_success() {
            return Err(AppError::msg(format!(
                "The local model server returned HTTP {}.",
                resp.status().as_u16()
            )));
        }

        let json: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| AppError::msg(format!("Unreadable reply from local model: {e}")))?;

        if let Some(m) = self.meta.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            m.last_used = Instant::now();
        }

        let content = json
            .pointer("/choices/0/message/content")
            .and_then(|v| v.as_str())
            .or_else(|| json.get("content").and_then(|v| v.as_str()))
            .ok_or_else(|| AppError::msg("The local model returned an empty reply."))?;

        Ok(content.to_string())
    }
}

/// Local llama-server implementation of `AnswerProvider`.
pub struct LocalProvider {
    pub pool: LocalServerPool,
    pub server_bin: PathBuf,
    pub model_id: String,
    pub model_path: PathBuf,
    pub plan: RuntimePlan,
}

impl AnswerProvider for LocalProvider {
    fn kind(&self) -> ProviderKind {
        ProviderKind::Local
    }

    fn generate<'a>(
        &'a self,
        _request: &'a AnswerRequest,
        built: &'a prompt::BuiltPrompt,
    ) -> BoxFuture<'a, AppResult<String>> {
        Box::pin(async move {
            self.pool
                .chat_json(
                    &self.server_bin,
                    &self.model_id,
                    &self.model_path,
                    &self.plan,
                    &built.system,
                    &built.user,
                )
                .await
        })
    }
}

/// Deterministic provider for unit & integration tests (zero hardware, zero network).
#[cfg(test)]
pub struct MockProvider {
    pub reply: String,
}

#[cfg(test)]
impl AnswerProvider for MockProvider {
    fn kind(&self) -> ProviderKind {
        ProviderKind::Local
    }

    fn generate<'a>(
        &'a self,
        _request: &'a AnswerRequest,
        _built: &'a prompt::BuiltPrompt,
    ) -> BoxFuture<'a, AppResult<String>> {
        let out = self.reply.clone();
        Box::pin(async move { Ok(out) })
    }
}

/// Pure, testable answer pipeline: retrieval output -> prompt -> provider -> deterministic verifier -> ChatAnswer.
pub async fn run_answer_pipeline(
    provider: &dyn AnswerProvider,
    scope: &AskScope,
    question: &str,
    retrieval: &retrieve::RetrievalOutput,
    ctx_size: u32,
) -> AppResult<ChatAnswer> {
    let evidence: Vec<Evidence> = retrieval.units.iter().map(|u| u.evidence.clone()).collect();
    if !retrieval.gate_passed || evidence.is_empty() {
        let res = AnswerResult {
            answerable: false,
            claims: vec![],
            confidence: (retrieval.top_score * 0.5).clamp(0.0, 1.0),
            abstained: true,
            abstain_reason: Some(AbstainReason::NotInDocument),
            index_version: retrieval.index_version,
            provider: provider.kind(),
        };
        return Ok(verifier::build_chat_answer(res, &evidence, false));
    }

    let req = AnswerRequest {
        question: question.trim().to_string(),
        evidence: evidence.clone(),
        policy_version: POLICY_VERSION.to_string(),
        scope: scope.clone(),
    };
    let built = prompt::build_prompt(&req, ctx_size);
    let raw = provider.generate(&req, &built).await?;
    let verified = verifier::verify_raw_reply(
        &raw,
        &req,
        &built.alias_to_id,
        retrieval.index_version,
        retrieval.top_score,
        provider.kind(),
    );
    Ok(verifier::build_chat_answer(verified, &evidence, false))
}
