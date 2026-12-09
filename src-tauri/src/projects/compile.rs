//! Running the bundled Tectonic engine.

use super::logparse::{parse_log, Problem};
use crate::error::{AppError, AppResult};
use serde::Serialize;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Instant;

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CompileResult {
    pub success: bool,
    pub pdf_path: Option<String>,
    pub problems: Vec<Problem>,
    pub output: String,
    pub duration_ms: u64,
}

const EXE: &str = if cfg!(windows) { "tectonic.exe" } else { "tectonic" };

/// Find the Tectonic binary: next to our executable (bundled sidecar / dev build),
/// then the dev `binaries/` folder, then PATH.
pub fn tectonic_path() -> Option<PathBuf> {
    if let Some(dir) = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf)) {
        let p = dir.join(EXE);
        if p.is_file() {
            return Some(p);
        }
    }
    if cfg!(debug_assertions) {
        let bin = Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries");
        if let Ok(entries) = std::fs::read_dir(&bin) {
            for e in entries.flatten() {
                let name = e.file_name().to_string_lossy().into_owned();
                // binaries/ may hold sidecars for several platforms; skip the other OS's.
                if name.starts_with("tectonic-") && name.ends_with(".exe") == cfg!(windows) {
                    return Some(e.path());
                }
            }
        }
    }
    which(EXE)
}

fn which(exe: &str) -> Option<PathBuf> {
    std::env::var_os("PATH").and_then(|paths| {
        std::env::split_paths(&paths)
            .map(|d| d.join(exe))
            .find(|p| p.is_file())
    })
}

/// Map a file name as TeX printed it in the log to a project-relative path.
fn project_file_mapper(root: &Path) -> impl Fn(&str) -> Option<String> + '_ {
    move |name: &str| {
        let n = name.trim_matches(['"', '\'']).replace('\\', "/");
        let n = n.strip_prefix("./").unwrap_or(&n);
        if n.is_empty() || n.contains("texmf") {
            return None;
        }
        let as_path = Path::new(n);
        let rel = if as_path.is_absolute() {
            if let Ok(r) = as_path.strip_prefix(root) {
                r.to_path_buf()
            } else {
                #[cfg(windows)]
                {
                    let root_norm = root.to_string_lossy().replace('\\', "/").to_ascii_lowercase();
                    let n_lower = n.to_ascii_lowercase();
                    let prefix = if root_norm.ends_with('/') {
                        root_norm
                    } else {
                        format!("{root_norm}/")
                    };
                    if n_lower.starts_with(&prefix) {
                        PathBuf::from(&n[prefix.len()..])
                    } else {
                        return None;
                    }
                }
                #[cfg(not(windows))]
                {
                    return None;
                }
            }
        } else {
            as_path.to_path_buf()
        };
        for candidate in [rel.clone(), rel.with_extension("tex")] {
            if root.join(&candidate).is_file()
                && candidate.extension().map(|e| e == "tex").unwrap_or(false)
            {
                return Some(super::rel_path(root, &root.join(candidate)));
            }
        }
        None
    }
}

/// Compile `main_file` inside `root`. `on_line` receives Tectonic's progress notes.
///
/// `quick` runs a single TeX pass reusing the previous run's .aux/.bbl (about 3x faster);
/// it is used for compile-on-save. It falls back to a full run when there is no previous run.
pub fn compile(
    root: &Path,
    main_file: &str,
    quick: bool,
    mut on_line: impl FnMut(&str),
) -> AppResult<CompileResult> {
    let tectonic = tectonic_path().ok_or_else(|| {
        AppError::msg("The Tectonic LaTeX engine was not found. Reinstall PreReviseResearch or run `pnpm fetch:tectonic`.")
    })?;
    let main = super::safe_join(root, main_file)?;
    if !main.is_file() {
        return Err(AppError::msg(format!("Main file {main_file} not found")));
    }
    let out_dir = root.join("build");
    std::fs::create_dir_all(&out_dir)?;
    let started = Instant::now();
    let stem = Path::new(main_file)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "main".into());

    // Missing figures would make the PDF step fail entirely; substitute placeholders.
    let missing_figures = super::figures::prepare_placeholders(root, &out_dir.join(".missing"))?;
    let quick = quick && out_dir.join(format!("{stem}.aux")).is_file();

    let mut cmd = Command::new(&tectonic);
    cmd.current_dir(root)
        .args(["-Z", "continue-on-errors", "-Z", "search-path=build/.missing"])
        .args(["--keep-intermediates", "--synctex", "--keep-logs", "--outdir", "build"]);
    if quick {
        // Single pass; the previous run's .aux/.bbl in build/ provide references and citations.
        cmd.args(["--reruns", "0", "-Z", "search-path=build"]);
    }
    cmd.arg(main_file)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS keeps 4 GB laptops responsive.
        cmd.creation_flags(0x0800_0000 | 0x0000_4000);
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| AppError::msg(format!("Could not start Tectonic: {e}")))?;

    // Cap captured stdout/stderr at 4 MB so looping TeX macros cannot OOM a 4 GB system.
    const MAX_LOG_BYTES: usize = 4 * 1024 * 1024;
    let mut stdout = child.stdout.take().unwrap();
    let stdout_thread = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = stdout.by_ref().take(MAX_LOG_BYTES as u64).read_to_end(&mut buf);
        // Drain any remaining bytes so the child never blocks on a full stdout pipe.
        let _ = std::io::copy(&mut stdout, &mut std::io::sink());
        String::from_utf8_lossy(&buf).into_owned()
    });
    let mut output = String::new();
    let mut engine_errors = vec![];
    for line in BufReader::new(child.stderr.take().unwrap()).lines().map_while(Result::ok) {
        if let Some(msg) = line.strip_prefix("error: ") {
            if engine_errors.len() < 200 {
                engine_errors.push(msg.to_string());
            }
        }
        on_line(&line);
        if output.len() < MAX_LOG_BYTES {
            output.push_str(&line);
            output.push('\n');
        }
    }
    let status = child.wait()?;
    let tex_out = stdout_thread.join().unwrap_or_default();

    let pdf = out_dir.join(format!("{stem}.pdf"));
    let log_path = out_dir.join(format!("{stem}.log"));
    let log = std::fs::read_to_string(&log_path).unwrap_or(tex_out);

    // A quick pass can't settle changed labels/citations; finish with a full run then.
    if quick
        && (log.contains("Label(s) may have changed") || log.contains("Citation(s) may have changed"))
    {
        let mut full = compile(root, main_file, false, on_line)?;
        full.duration_ms = started.elapsed().as_millis() as u64;
        return Ok(full);
    }

    let mapper = project_file_mapper(root);
    let mut problems = super::logparse::summarize(parse_log(&log, &mapper));
    for f in &missing_figures {
        problems.insert(
            0,
            Problem::simple(
                "warning",
                Some(f.tex_file.clone()),
                Some(f.line),
                format!(
                    "Figure “{}” is missing, so a grey placeholder is shown. Upload it with the ⤒ button in Files.",
                    f.name
                ),
            ),
        );
    }
    if !status.success() {
        for e in engine_errors {
            if !problems.iter().any(|p| p.message == e) {
                problems.push(Problem::simple("error", None, None, e));
            }
        }
    }
    super::logparse::enrich_all(&mut problems);
    super::logparse::locate_missing_positions(&mut problems, root, main_file);
    let pdf_fresh = pdf
        .metadata()
        .and_then(|m| m.modified())
        .map(|t| t.elapsed().map(|e| e < started.elapsed() + std::time::Duration::from_secs(2)).unwrap_or(true))
        .unwrap_or(false);

    Ok(CompileResult {
        success: status.success() && pdf_fresh,
        pdf_path: pdf.is_file().then(|| pdf.to_string_lossy().into_owned()),
        problems,
        output,
        duration_ms: started.elapsed().as_millis() as u64,
    })
}

#[cfg(test)]
mod tests {
    use crate::db::Library;
    use crate::library::items::{Author, ItemInput};
    use crate::projects::synctex::SyncTex;

    /// End-to-end: template -> cite from library -> Tectonic -> PDF + SyncTeX.
    /// Skipped when Tectonic isn't available (run `pnpm fetch:tectonic`).
    #[test]
    fn compiles_template_with_citation() {
        if super::tectonic_path().is_none() {
            eprintln!("tectonic not found; skipping");
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::open(dir.path()).unwrap();
        lib.create_item(ItemInput {
            title: "Deep learning".into(),
            authors: vec![Author { given: "Yann".into(), family: "LeCun".into() }],
            year: Some(2015),
            venue: "Nature".into(),
            ..Default::default()
        })
        .unwrap();
        let p = lib.create_project("Compile Test", "article", "").unwrap();
        let main = lib.read_project_file(p.id, "main.tex").unwrap();
        let main = main.replace("Start writing here.", "Start writing here \\cite{lecun2015deep}. \\undefinedmacro");
        lib.write_project_file(p.id, "main.tex", &main).unwrap();
        assert!(lib.sync_project_bibliography(p.id).unwrap().missing.is_empty());

        let root = lib.project_dir(&p);
        let res = super::compile(&root, "main.tex", false, |_| {}).unwrap();
        assert!(res.pdf_path.is_some(), "no pdf: {}", res.output);
        let err = res.problems.iter().find(|p| p.severity == "error").expect("expected an error");
        assert_eq!(err.file.as_deref(), Some("main.tex"));
        assert!(err.line.is_some());
        // Bibliography resolved: no undefined-citation warning.
        assert!(!res.problems.iter().any(|p| p.message.contains("Citation `lecun2015deep'")), "{:?}", res.problems);

        let st = SyncTex::load(&root.join("build/main.synctex.gz")).unwrap();
        let line = main.lines().position(|l| l.contains("lecun2015deep")).unwrap() as u32 + 1;
        let loc = st.forward(&root.join("main.tex"), line).expect("forward search");
        assert_eq!(loc.page, 1);
        let back = st.inverse(loc.page, loc.x + 5.0, loc.y + loc.height / 2.0).expect("inverse search");
        assert!(back.file.ends_with("main.tex"));
        assert!((back.line as i64 - line as i64).abs() <= 1, "got {} want {}", back.line, line);

        // Quick pass reuses the previous run: citation and \\ref stay resolved.
        let main2 = main.replace("\\undefinedmacro", "See Section~\\ref{sec:intro}.");
        lib.write_project_file(p.id, "main.tex", &main2).unwrap();
        let q = super::compile(&root, "main.tex", true, |_| {}).unwrap();
        assert!(q.pdf_path.is_some());
        assert!(
            !q.problems.iter().any(|p| p.message.contains("undefined")),
            "quick pass lost references: {:?}",
            q.problems
        );
        // A brand-new label is settled by the automatic follow-up full run.
        let main3 = main2.replace("See Section", "New \\label{sec:new}\\ref{sec:new}. See Section");
        lib.write_project_file(p.id, "main.tex", &main3).unwrap();
        let q2 = super::compile(&root, "main.tex", true, |_| {}).unwrap();
        assert!(!q2.problems.iter().any(|p| p.message.contains("sec:new")), "{:?}", q2.problems);
    }
}

#[cfg(test)]
mod manual {
    /// `PRR_COMPILE_DIR=/path/to/project cargo test manual_compile -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn manual_compile() {
        let dir = std::path::PathBuf::from(std::env::var("PRR_COMPILE_DIR").unwrap());
        for quick in [false, true] {
            let r = super::compile(&dir, "main.tex", quick, |_| {}).unwrap();
            println!("quick={quick} success={} pdf={:?} {} ms", r.success, r.pdf_path.is_some(), r.duration_ms);
            for p in &r.problems {
                println!("  [{}] {:?}:{:?} {}", p.severity, p.file, p.line, p.message);
            }
        }
    }
}
