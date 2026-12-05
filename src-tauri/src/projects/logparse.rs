//! Turn a TeX .log into structured problems (file, line, message).
//!
//! TeX prints `(filename` when it opens a file and `)` when it closes it, so we keep
//! a stack of open files to know which file an error belongs to.

use once_cell::sync::Lazy;
use regex::Regex;
use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Problem {
    pub severity: String, // error | warning | info
    pub file: Option<String>,
    pub line: Option<u32>,
    pub message: String,
}

static LINE_NO: Lazy<Regex> = Lazy::new(|| Regex::new(r"^l\.(\d+)").unwrap());
static ON_INPUT_LINE: Lazy<Regex> = Lazy::new(|| Regex::new(r"on input line (\d+)").unwrap());
static AT_LINES: Lazy<Regex> = Lazy::new(|| Regex::new(r"at lines? (\d+)").unwrap());
static WARNING: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"^(?:LaTeX|Package [\w-]+|Class [\w-]+) Warning: (.*)").unwrap()
});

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
                stack.push(name);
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
            problems.push(Problem {
                severity: "error".into(),
                file,
                line: ln,
                message,
            });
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
            problems.push(Problem {
                severity: "warning".into(),
                file: current_file(&stack, is_project_file),
                line: ln,
                message,
            });
            track_files(line, &mut stack);
            i = k;
            continue;
        }
        if line.starts_with("Overfull \\hbox") || line.starts_with("Underfull \\hbox") {
            let ln = AT_LINES.captures(line).and_then(|c| c[1].parse().ok());
            if line.starts_with("Overfull") {
                problems.push(Problem {
                    severity: "info".into(),
                    file: current_file(&stack, is_project_file),
                    line: ln,
                    message: line.split(" in paragraph").next().unwrap_or(line).to_string(),
                });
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
                out.push(Problem { message: format!("Reference “{key}” is undefined (no matching \\label)"), ..p });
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
            Problem {
                severity: "warning".into(),
                file: first.file.clone(),
                line: first.line,
                message: format!(
                    "{} citations are undefined ({}…). Their entries aren't in your library or in any .bib file in this project. If you copied this paper from Overleaf, upload its .bib file too.",
                    cites.len(),
                    keys.join(", ")
                ),
            },
        );
    } else {
        for (key, p) in cites {
            out.push(Problem { message: format!("Citation “{key}” is undefined"), ..p });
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
        let mk = |m: &str| Problem { severity: "warning".into(), file: Some("main.tex".into()), line: Some(1), message: m.into() };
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

        let few = summarize(vec![mk("Citation `a' on page 1 undefined"), mk("Citation `a' on page 2 undefined")]);
        assert_eq!(few.len(), 1);
        assert_eq!(few[0].message, "Citation “a” is undefined");
    }

    #[test]
    fn parses_errors_and_warnings_with_files() {
        let p = parse_log(LOG, &map);
        assert_eq!(p[0].severity, "error");
        assert_eq!(p[0].file.as_deref(), Some("err.tex"));
        assert_eq!(p[0].line, Some(3));
        assert!(p[0].message.starts_with("Undefined control sequence"));

        assert_eq!(p[1].severity, "warning");
        assert_eq!(p[1].message, "Reference `nope' on page 1 undefined");
        assert_eq!(p[1].line, Some(3));

        let sec = p.iter().find(|x| x.file.as_deref() == Some("sec.tex")).unwrap();
        assert_eq!(sec.line, Some(2));
        assert_eq!(sec.severity, "error");

        let over = p.iter().find(|x| x.severity == "info").unwrap();
        assert_eq!(over.line, Some(7));
        assert_eq!(over.file.as_deref(), Some("err.tex"));
    }
}
