//! Turn a TeX .log into structured problems (file, line, message, fix suggestion).
//!
//! TeX prints `(filename` when it opens a file and `)` when it closes it, so we keep
//! a stack of open files to know which file an error belongs to.

use once_cell::sync::Lazy;
use regex::Regex;
use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Problem {
    pub severity: String, // error | warning | info
    pub file: Option<String>,
    pub line: Option<u32>,
    pub message: String,
    pub suggestion: Option<String>,
    pub code: Option<String>,
    pub symbol: Option<String>,
}

impl Problem {
    pub fn simple(
        severity: impl Into<String>,
        file: Option<String>,
        line: Option<u32>,
        message: impl Into<String>,
    ) -> Self {
        let mut p = Self {
            severity: severity.into(),
            file,
            line,
            message: message.into(),
            suggestion: None,
            code: None,
            symbol: None,
        };
        enrich(&mut p);
        p
    }
}

static LINE_NO: Lazy<Regex> = Lazy::new(|| Regex::new(r"^l\.(\d+)").unwrap());
static ON_INPUT_LINE: Lazy<Regex> = Lazy::new(|| Regex::new(r"on input line (\d+)").unwrap());
static AT_LINES: Lazy<Regex> = Lazy::new(|| Regex::new(r"at lines? (\d+)").unwrap());
static WARNING: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"^(?:LaTeX|Package [\w-]+|Class [\w-]+) Warning: (.*)").unwrap()
});
static UNDEF_CMD_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"Undefined control sequence.*?(?:near “([^”]+)”|\\([a-zA-Z@]+))").unwrap());
static CMD_TOKEN_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\\([a-zA-Z@]+)").unwrap());
static QUOTED_CITE_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r#"Citation [“`']([^”'`]+)[”'`] (?:is |on page \d+ )?undefined"#).unwrap());
static QUOTED_REF_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r#"Reference [“`']([^”'`]+)[”'`] (?:is |on page \d+ )?undefined"#).unwrap());
static MISSING_FILE_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"File [`'“]([^`'”]+)[`'”] not found").unwrap());
static UNDEF_ENV_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"Environment ([\w*]+) undefined").unwrap());
static ENV_MISMATCH_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\\begin\{([^}]+)\}.*ended by \\end\{([^}]+)\}").unwrap());
static MULTI_LABEL_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"Label [`'“]([^`'”]+)[`'”] multiply defined").unwrap());

fn package_for_command(cmd: &str) -> Option<&'static str> {
    match cmd {
        "includegraphics" | "resizebox" | "scalebox" | "rotatebox" => Some("graphicx"),
        "mathbb" | "mathfrak" | "checkmark" | "triangleq" | "lesssim" | "gtrsim" => Some("amssymb"),
        "text" | "eqref" | "operatorname" | "xrightarrow" | "underset" | "overset" => Some("amsmath"),
        "toprule" | "midrule" | "bottomrule" | "cmidrule" => Some("booktabs"),
        "href" | "url" | "hyperref" | "autoref" => Some("hyperref"),
        "textcolor" | "color" | "colorbox" | "definecolor" => Some("xcolor"),
        "multirow" => Some("multirow"),
        "multicolumn" => None,
        "SI" | "si" | "num" | "qty" | "unit" => Some("siunitx"),
        "subcaption" | "subcaptionbox" => Some("subcaption"),
        "bm" => Some("bm"),
        "FloatBarrier" => Some("placeins"),
        "xspace" => Some("xspace"),
        "lstinline" | "lstinputlisting" => Some("listings"),
        "tikz" => Some("tikz"),
        "citep" | "citet" | "citealp" | "citeauthor" | "citeyear" => Some("natbib"),
        "cref" | "Cref" => Some("cleveref"),
        "sout" | "uline" => Some("ulem"),
        "lipsum" => Some("lipsum"),
        _ => None,
    }
}

fn package_for_env(env: &str) -> Option<&'static str> {
    match env {
        "align" | "align*" | "gather" | "gather*" | "multline" | "split" | "bmatrix" | "pmatrix"
        | "cases" => Some("amsmath"),
        "subfigure" | "subtable" => Some("subcaption"),
        "algorithm" | "algorithmic" => Some("algorithm2e` or `algpseudocode"),
        "lstlisting" => Some("listings"),
        "tikzpicture" => Some("tikz"),
        "longtable" => Some("longtable"),
        "tabularx" => Some("tabularx"),
        "wrapfigure" => Some("wrapfig"),
        "landscape" | "sidewaystable" | "sidewaysfigure" => Some("rotating` or `pdflscape"),
        "theorem" | "lemma" | "proof" | "corollary" | "definition" => Some("amsthm"),
        _ => None,
    }
}

/// Populate `code`, `symbol`, and `suggestion` on a problem from its message.
pub fn enrich(p: &mut Problem) {
    if p.suggestion.is_some() && p.code.is_some() {
        return;
    }
    let m = &p.message;

    if m.contains("Undefined control sequence") {
        let cmd = UNDEF_CMD_RE
            .captures(m)
            .and_then(|c| c.get(1).or_else(|| c.get(2)).map(|x| x.as_str()))
            .and_then(|ctx| {
                CMD_TOKEN_RE
                    .captures_iter(ctx)
                    .last()
                    .map(|cap| cap[1].to_string())
                    .or_else(|| (!ctx.starts_with('\\')).then(|| ctx.to_string()))
            });
        p.code = Some("undef_cmd".into());
        if let Some(c) = cmd {
            p.symbol = Some(format!("\\{c}"));
            if let Some(pkg) = package_for_command(&c) {
                p.suggestion = Some(format!(
                    "Add \\usepackage{{{pkg}}} to your preamble, or verify the spelling of \\{c}."
                ));
            } else {
                p.suggestion = Some(format!(
                    "Check the spelling of \\{c} or load the package that defines it in your preamble."
                ));
            }
        } else {
            p.suggestion = Some(
                "Check for a misspelled LaTeX command or a missing \\usepackage{...} in your preamble."
                    .into(),
            );
        }
        return;
    }

    if let Some(c) = QUOTED_CITE_RE.captures(m) {
        let key = c[1].to_string();
        p.code = Some("undef_cite".into());
        p.symbol = Some(key.clone());
        p.suggestion = Some(format!(
            "Add “{key}” to your Library (or a .bib file in this project), or use Cite (⌘⇧C) to pick an existing key."
        ));
        return;
    }

    if let Some(c) = QUOTED_REF_RE.captures(m) {
        let key = c[1].to_string();
        p.code = Some("undef_ref".into());
        p.symbol = Some(key.clone());
        p.suggestion = Some(format!(
            "Ensure a matching \\label{{{key}}} exists in your manuscript (labels are case-sensitive) and run a full compile."
        ));
        return;
    }

    if let Some(c) = MULTI_LABEL_RE.captures(m) {
        let key = c[1].to_string();
        p.code = Some("multi_label".into());
        p.symbol = Some(key.clone());
        p.suggestion = Some(format!(
            "Rename one of the duplicate \\label{{{key}}} definitions so each figure, table, or section has a unique label."
        ));
        return;
    }

    if let Some(c) = UNDEF_ENV_RE.captures(m) {
        let env = c[1].to_string();
        p.code = Some("undef_env".into());
        p.symbol = Some(format!("\\begin{{{env}}}"));
        if let Some(pkg) = package_for_env(&env) {
            p.suggestion = Some(format!(
                "Load \\usepackage{{{pkg}}} in your preamble (or check the spelling of \\begin{{{env}}})."
            ));
        } else {
            p.suggestion = Some(format!(
                "Check the spelling of \\begin{{{env}}} or load the package that provides it."
            ));
        }
        return;
    }

    if let Some(c) = ENV_MISMATCH_RE.captures(m) {
        let open = &c[1];
        let close = &c[2];
        p.code = Some("env_mismatch".into());
        p.symbol = Some(format!("\\end{{{close}}}"));
        p.suggestion = Some(format!(
            "Close \\begin{{{open}}} with \\end{{{open}}} before \\end{{{close}}}."
        ));
        return;
    }

    if let Some(c) = MISSING_FILE_RE.captures(m) {
        let name = c[1].to_string();
        p.code = Some("missing_file".into());
        p.symbol = Some(name.clone());
        p.suggestion = Some(format!(
            "Upload “{name}” into the project Files panel or verify its relative path (e.g. figures/{name})."
        ));
        return;
    }

    if m.contains("Missing $ inserted") {
        p.code = Some("missing_math".into());
        p.suggestion = Some(
            "An unescaped `_`, `^`, or math symbol appeared in text mode. Escape underscores as `\\_` or wrap math expressions in `$...$`."
                .into(),
        );
        return;
    }

    if m.contains("Extra alignment tab has been changed to \\cr") {
        p.code = Some("extra_tab".into());
        p.suggestion = Some(
            "This table row has more `&` separators than columns declared in `\\begin{tabular}{...}` (or you forgot `\\\\` at the end of the previous row)."
                .into(),
        );
        return;
    }

    if m.contains("Missing } inserted")
        || m.contains("Runaway argument")
        || m.contains("File ended while scanning")
    {
        p.code = Some("unclosed_brace".into());
        p.suggestion = Some(
            "Check for a missing closing `}` brace or unclosed environment on or just above this line."
                .into(),
        );
        return;
    }

    if m.contains("Extra }") || m.contains("Too many }'s") {
        p.code = Some("extra_brace".into());
        p.suggestion = Some("Remove the stray closing `}` brace on this line.".into());
        return;
    }

    if m.contains("Missing \\begin{document}") {
        p.code = Some("missing_begin_doc".into());
        p.suggestion = Some(
            "Plain text appeared in the preamble before \\begin{document}. Move body text below \\begin{document}."
                .into(),
        );
        return;
    }

    if m.contains("Illegal parameter number") {
        p.code = Some("illegal_param".into());
        p.suggestion = Some(
            "Escape literal `#` characters as `\\#` (or use `##` inside nested macro definitions)."
                .into(),
        );
        return;
    }

    if m.contains("Misplaced alignment tab character &") {
        p.code = Some("misplaced_amp".into());
        p.suggestion = Some(
            "Escape literal ampersands as `\\&` outside tables and align environments.".into(),
        );
        return;
    }

    if m.starts_with("Overfull \\hbox") {
        p.code = Some("overfull_hbox".into());
        p.suggestion = Some(
            "Content extends past the margin. Wrap long URLs in `\\url{...}`, resize wide tables (`\\resizebox{\\linewidth}{!}{...}`), or slightly rephrase this line."
                .into(),
        );
        return;
    }

    if m.contains("Float too large") {
        p.code = Some("float_large".into());
        p.suggestion = Some(
            "Reduce the figure/table height (e.g. `height=0.8\\textheight`) so it fits inside a single page."
                .into(),
        );
        return;
    }

    if m.contains("citations are undefined") {
        p.code = Some("undef_cite_many".into());
        p.suggestion = Some(
            "Add the missing papers to your Library or upload the project's `.bib` file in the Files sidebar."
                .into(),
        );
        return;
    }

    if m.contains("grey placeholder is shown") {
        p.code = Some("missing_figure".into());
        p.suggestion = Some(
            "Drop the image file onto the editor or upload it to `figures/` using the Files sidebar."
                .into(),
        );
    }
}

pub fn enrich_all(problems: &mut [Problem]) {
    for p in problems {
        enrich(p);
    }
}

/// Fill in missing `file` or `line` on parsed problems by scanning project `.tex` files
/// for the problem's extracted symbol (citation key, ref label, command, env, or file).
pub fn locate_missing_positions(problems: &mut [Problem], root: &Path, main_file: &str) {
    let needs_scan = problems.iter().any(|p| p.file.is_none() || p.line.is_none());
    if !needs_scan {
        return;
    }
    let tex_files = collect_tex_files(root, main_file);
    for p in problems.iter_mut() {
        if p.file.is_some() && p.line.is_some() {
            continue;
        }
        if let Some(sym) = p.symbol.as_deref() {
            let needle = match p.code.as_deref() {
                Some("undef_cite") => Some(format!("cite:{sym}")),
                Some("undef_ref") => Some(format!("ref:{sym}")),
                Some("multi_label") => Some(format!("\\label{{{sym}}}")),
                _ => Some(sym.to_string()),
            };
            if let Some((f, ln)) =
                needle.and_then(|n| find_symbol_in_tex(&tex_files, &n, p.file.as_deref()))
            {
                p.file = Some(f);
                p.line = Some(ln);
                continue;
            }
        }
        if p.file.is_none() {
            p.file = Some(main_file.replace('\\', "/"));
        }
    }
}

fn collect_tex_files(root: &Path, main_file: &str) -> Vec<(String, String)> {
    let mut paths = Vec::new();
    let main_norm = main_file.replace('\\', "/");
    let main_abs = root.join(&main_norm);
    if main_abs.is_file() {
        paths.push((main_norm.clone(), main_abs));
    }
    fn walk_tex(root: &Path, dir: &Path, main_norm: &str, out: &mut Vec<(String, std::path::PathBuf)>) {
        let Ok(rd) = fs::read_dir(dir) else { return };
        for entry in rd.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || (dir == root && name == "build") {
                continue;
            }
            let p = entry.path();
            if p.is_dir() {
                walk_tex(root, &p, main_norm, out);
            } else if p.extension().is_some_and(|e| e == "tex") {
                let rel = super::rel_path(root, &p);
                if rel != main_norm {
                    out.push((rel, p));
                }
            }
        }
    }
    walk_tex(root, root, &main_norm, &mut paths);
    paths
        .into_iter()
        .filter_map(|(rel, abs)| fs::read_to_string(abs).ok().map(|body| (rel, body)))
        .collect()
}

fn find_symbol_in_tex(
    files: &[(String, String)],
    needle: &str,
    preferred_file: Option<&str>,
) -> Option<(String, u32)> {
    let ordered = files
        .iter()
        .filter(|(f, _)| preferred_file.is_none_or(|pf| pf == f))
        .chain(
            files
                .iter()
                .filter(|(f, _)| preferred_file.is_some_and(|pf| pf != f)),
        );
    for (rel, body) in ordered {
        for (idx, raw) in body.lines().enumerate() {
            let trimmed = raw.trim_start();
            if trimmed.starts_with('%') {
                continue;
            }
            let matched = if let Some(key) = needle.strip_prefix("cite:") {
                raw.contains("cite") && raw.contains(key)
            } else if let Some(key) = needle.strip_prefix("ref:") {
                (raw.contains("\\ref{")
                    || raw.contains("\\eqref{")
                    || raw.contains("\\autoref{")
                    || raw.contains("\\cref{")
                    || raw.contains("\\Cref{"))
                    && raw.contains(key)
            } else {
                raw.contains(needle)
            };
            if matched {
                return Some((rel.clone(), (idx + 1) as u32));
            }
        }
    }
    None
}

/// TeX wraps log lines at 79 chars. Re-join lines that were hard-wrapped.
fn unwrap_lines(log: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let mut carry = false;
    for raw in log.lines() {
        if carry {
            if let Some(last) = out.last_mut() {
                last.push_str(raw);
            }
        } else {
            out.push(raw.to_string());
        }
        carry = raw.chars().count() == 79;
    }
    out
}

/// Update the open-file stack with the parens on one log line.
fn track_files(line: &str, stack: &mut Vec<String>) {
    let chars: Vec<char> = line.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        match chars[i] {
            '(' => {
                let start = i + 1;
                let mut j = start;
                while j < chars.len() && !matches!(chars[j], ' ' | '(' | ')' | '\t') {
                    j += 1;
                }
                let name: String = chars[start..j].iter().collect();
                // Push even if it's not obviously a file so parens stay balanced.
                stack.push(name.replace('\\', "/"));
                i = j;
            }
            ')' => {
                stack.pop();
                i += 1;
            }
            _ => i += 1,
        }
    }
}

/// The innermost open file that is one of the project's own sources.
fn current_file(stack: &[String], is_project_file: &dyn Fn(&str) -> Option<String>) -> Option<String> {
    stack.iter().rev().find_map(|f| is_project_file(f))
}

/// Parse a log. `is_project_file` maps a name TeX printed (e.g. `./sec`, `main.tex`)
/// to a project-relative path if it belongs to the project.
pub fn parse_log(log: &str, is_project_file: &dyn Fn(&str) -> Option<String>) -> Vec<Problem> {
    let lines = unwrap_lines(log);
    let mut stack: Vec<String> = vec![];
    let mut problems: Vec<Problem> = vec![];
    let mut i = 0;
    while i < lines.len() {
        let line = &lines[i];
        if let Some(msg) = line.strip_prefix("! ") {
            let file = current_file(&stack, is_project_file);
            // Find "l.<n>" within the next few lines.
            let mut ln = None;
            let mut context = String::new();
            for next in lines.iter().skip(i + 1).take(8) {
                if let Some(c) = LINE_NO.captures(next) {
                    ln = c[1].parse().ok();
                    context = next[c[0].len()..].trim().to_string();
                    break;
                }
            }
            let mut message = msg.trim().to_string();
            if !context.is_empty() && message.len() < 60 {
                message = format!("{message} — near “{context}”");
            }
            problems.push(Problem::simple("error", file, ln, message));
            i += 1;
            continue;
        }
        if let Some(c) = WARNING.captures(line) {
            // Warnings can continue on following indented lines.
            let mut message = c[1].trim().to_string();
            let mut k = i + 1;
            while k < lines.len() && lines[k].starts_with("  ") && !lines[k].trim().is_empty() {
                message.push(' ');
                message.push_str(lines[k].trim());
                k += 1;
            }
            let ln = ON_INPUT_LINE
                .captures(&message)
                .and_then(|c| c[1].parse().ok());
            let message = ON_INPUT_LINE.replace(&message, "").trim_end_matches(['.', ' ']).to_string();
            problems.push(Problem::simple(
                "warning",
                current_file(&stack, is_project_file),
                ln,
                message,
            ));
            track_files(line, &mut stack);
            i = k;
            continue;
        }
        if line.starts_with("Overfull \\hbox") || line.starts_with("Underfull \\hbox") {
            let ln = AT_LINES.captures(line).and_then(|c| c[1].parse().ok());
            if line.starts_with("Overfull") {
                problems.push(Problem::simple(
                    "info",
                    current_file(&stack, is_project_file),
                    ln,
                    line.split(" in paragraph").next().unwrap_or(line),
                ));
            }
            i += 1;
            continue;
        }
        track_files(line, &mut stack);
        i += 1;
    }
    // Drop exact duplicates (TeX reruns repeat warnings).
    let mut seen = vec![];
    problems.retain(|p| {
        if seen.contains(p) {
            false
        } else {
            seen.push(p.clone());
            true
        }
    });
    problems
}

static UNDEF_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"^(Citation|Reference) `([^']+)' on page \d+ undefined").unwrap());

/// Make the list readable: one warning per undefined key instead of one per page, and a
/// single summary when there are many undefined citations (e.g. a missing .bib file).
pub fn summarize(problems: Vec<Problem>) -> Vec<Problem> {
    let mut out: Vec<Problem> = vec![];
    let mut cites: Vec<(String, Problem)> = vec![];
    let mut refs_seen: Vec<String> = vec![];
    for p in problems {
        if let Some(c) = UNDEF_RE.captures(&p.message) {
            let key = c[2].to_string();
            if &c[1] == "Citation" {
                if !cites.iter().any(|(k, _)| *k == key) {
                    cites.push((key, p));
                }
            } else if !refs_seen.contains(&key) {
                refs_seen.push(key.clone());
                out.push(Problem::simple(
                    p.severity,
                    p.file,
                    p.line,
                    format!("Reference “{key}” is undefined (no matching \\label)"),
                ));
            }
            continue;
        }
        // Rerun bookkeeping, not something the author needs to act on.
        const NOISE: &[&str] = &[
            "There were undefined references",
            "There were undefined citations",
            "Label(s) may have changed",
            "Citation(s) may have changed",
            "Rerun to get",
            "File `",
        ];
        if NOISE.iter().any(|n| p.message.starts_with(n)) {
            continue;
        }
        out.push(p);
    }
    if cites.len() > 5 {
        let keys: Vec<&str> = cites.iter().take(6).map(|(k, _)| k.as_str()).collect();
        let first = &cites[0].1;
        out.insert(
            0,
            Problem::simple(
                "warning",
                first.file.clone(),
                first.line,
                format!(
                    "{} citations are undefined ({}…). Their entries aren't in your library or in any .bib file in this project. If you copied this paper from Overleaf, upload its .bib file too.",
                    cites.len(),
                    keys.join(", ")
                ),
            ),
        );
    } else {
        for (key, p) in cites {
            out.push(Problem::simple(
                p.severity,
                p.file,
                p.line,
                format!("Citation “{key}” is undefined"),
            ));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const LOG: &str = r#"This is XeTeX, Version 3.141592653-2.6-0.999994 (Tectonic) (preloaded format=latex 2022.2.25)
**err.tex
(err.tex
LaTeX2e <2021-11-15> patch level 1
(article.cls
Document Class: article 2021/10/04 v1.4n Standard LaTeX document class
(size10.clo)) (l3backend-xetex.def)
! Undefined control sequence.
l.3 Hello \foo
               bar \ref{nope}

LaTeX Warning: Reference `nope' on page 1 undefined on input line 3.


LaTeX Warning: Citation `missing' on page 1 undefined on input line 3.

(sec
! Undefined control sequence.
l.2 \badcmd

) [1]
Overfull \hbox (12.3pt too wide) in paragraph at lines 7--9
LaTeX Warning: There were undefined references.
)
"#;

    fn map(name: &str) -> Option<String> {
        let n = name.trim_start_matches("./");
        match n {
            "err.tex" | "err" => Some("err.tex".into()),
            "sec" | "sec.tex" => Some("sec.tex".into()),
            _ => None,
        }
    }

    #[test]
    fn summarizes_undefined_citations() {
        let mk = |m: &str| Problem::simple("warning", Some("main.tex".into()), Some(1), m);
        let mut ps = vec![];
        for page in 1..4 {
            for k in ["a", "b", "c", "d", "e", "f", "g"] {
                ps.push(mk(&format!("Citation `{k}' on page {page} undefined")));
            }
        }
        ps.push(mk("Reference `fig:x' on page 2 undefined"));
        ps.push(mk("There were undefined references"));
        let s = summarize(ps);
        assert_eq!(s.len(), 2, "{s:?}");
        assert!(s[0].message.starts_with("7 citations are undefined (a, b, c, d, e, f…)"));
        assert!(s[1].message.contains("fig:x"));
        assert!(s[1].suggestion.as_deref().unwrap_or("").contains("\\label{fig:x}"));

        let few = summarize(vec![
            mk("Citation `a' on page 1 undefined"),
            mk("Citation `a' on page 2 undefined"),
        ]);
        assert_eq!(few.len(), 1);
        assert_eq!(few[0].message, "Citation “a” is undefined");
        assert_eq!(few[0].code.as_deref(), Some("undef_cite"));
        assert_eq!(few[0].symbol.as_deref(), Some("a"));
    }

    #[test]
    fn parses_errors_and_warnings_with_files_and_suggestions() {
        let p = parse_log(LOG, &map);
        assert_eq!(p[0].severity, "error");
        assert_eq!(p[0].file.as_deref(), Some("err.tex"));
        assert_eq!(p[0].line, Some(3));
        assert!(p[0].message.starts_with("Undefined control sequence"));
        assert!(p[0].suggestion.is_some());

        let pkg = Problem::simple(
            "error",
            Some("main.tex".into()),
            Some(5),
            "Undefined control sequence. — near “\\toprule”",
        );
        assert!(pkg.suggestion.as_deref().unwrap().contains("booktabs"));

        let sec = p.iter().find(|x| x.file.as_deref() == Some("sec.tex")).unwrap();
        assert_eq!(sec.line, Some(2));
        assert_eq!(sec.severity, "error");

        let over = p.iter().find(|x| x.severity == "info").unwrap();
        assert_eq!(over.line, Some(7));
        assert_eq!(over.file.as_deref(), Some("err.tex"));
        assert_eq!(over.code.as_deref(), Some("overfull_hbox"));
    }

    #[test]
    fn locates_missing_file_and_line_in_project_sources() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(
            dir.path().join("main.tex"),
            "\\documentclass{article}\n\\begin{document}\nSee \\cite{smith2024}.\n\\end{document}\n",
        )
        .unwrap();
        let mut probs = vec![Problem::simple("warning", None, None, "Citation “smith2024” is undefined")];
        locate_missing_positions(&mut probs, dir.path(), "main.tex");
        assert_eq!(probs[0].file.as_deref(), Some("main.tex"));
        assert_eq!(probs[0].line, Some(3));
    }
}
