//! Response-to-reviewers letter (LaTeX). See docs/contracts/m7-tracker.md.

use super::ReviewComment;
use crate::error::AppResult;
use std::fs;
use std::path::Path;

/// Escape LaTeX special characters in plain text, in a single pass.
pub fn latex_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + s.len() / 8);
    for ch in s.chars() {
        match ch {
            '\\' => out.push_str("\\textbackslash{}"),
            '{' | '}' | '$' | '&' | '#' | '_' | '%' => {
                out.push('\\');
                out.push(ch);
            }
            '~' => out.push_str("\\textasciitilde{}"),
            '^' => out.push_str("\\textasciicircum{}"),
            _ => out.push(ch),
        }
    }
    out
}

const PREAMBLE: &str = r"\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage[T1]{fontenc}
\usepackage{xcolor}
\usepackage{framed}
\definecolor{reviewbar}{gray}{0.6}
\renewcommand{\FrameCommand}{{\color{reviewbar}\vrule width 2pt}\hspace{8pt}}
\newenvironment{reviewercomment}{\begin{leftbar}\itshape}{\end{leftbar}}
\setlength{\parindent}{0pt}
\setlength{\parskip}{6pt}
\begin{document}
\section*{Response to Reviewers}
";

pub fn render_response_letter(
    project_title: &str,
    venue: &str,
    round_no: i64,
    comments: &[ReviewComment],
) -> String {
    let mut s = String::from(PREAMBLE);
    s.push_str(&format!("\\textbf{{Paper:}} {}\\\\\n", latex_escape(project_title)));
    if !venue.trim().is_empty() {
        s.push_str(&format!("\\textbf{{Venue:}} {}\\\\\n", latex_escape(venue.trim())));
    }
    s.push_str(&format!("\\textbf{{Round:}} {round_no}\n\n"));
    s.push_str("We thank the editor and reviewers for their careful reading and helpful comments. Our responses to each comment follow.\n");

    // Group by reviewer, in order of first appearance.
    let mut groups: Vec<(&str, Vec<&ReviewComment>)> = vec![];
    for c in comments {
        let name = c.reviewer.trim();
        match groups.iter_mut().find(|(r, _)| *r == name) {
            Some((_, list)) => list.push(c),
            None => groups.push((name, vec![c])),
        }
    }

    for (reviewer, list) in groups {
        let heading = if reviewer.is_empty() { "General comments".to_string() } else { latex_escape(reviewer) };
        s.push_str(&format!("\n\\subsection*{{{heading}}}\n"));
        for (k, c) in list.iter().enumerate() {
            s.push_str(&format!("\n\\paragraph{{Comment {}.}}\n", k + 1));
            s.push_str("\\begin{reviewercomment}\n");
            s.push_str(&latex_escape(c.text.trim()));
            s.push_str("\n\\end{reviewercomment}\n");
            let response = c.response.trim();
            s.push_str("\\textbf{Response.} ");
            s.push_str(if response.is_empty() { "\\textit{[Response pending]}" } else { response });
            if let Some(f) = c.linked_file.as_deref().filter(|f| !f.is_empty()) {
                s.push_str(&format!(" (See \\texttt{{{}}}", latex_escape(f)));
                if let Some(n) = c.linked_line {
                    s.push_str(&format!(", line {n}"));
                }
                s.push_str(".)");
            }
            s.push('\n');
        }
    }
    s.push_str("\n\\end{document}\n");
    s
}

/// Write-then-rename in the same directory so a crash or a sync client never sees
/// a half-written file. Creates parent directories.
pub fn write_atomic(path: &Path, content: &str) -> AppResult<()> {
    let parent = path.parent().unwrap_or(Path::new("."));
    fs::create_dir_all(parent)?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tmp = parent.join(format!(".{name}.prr-tmp"));
    fs::write(&tmp, content)?;
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(())
}

#[cfg(test)]
mod unit_tests {
    use super::*;

    fn c(reviewer: &str, text: &str, response: &str, file: Option<&str>, line: Option<i64>) -> ReviewComment {
        ReviewComment {
            id: 0,
            round_id: 0,
            position: 0,
            reviewer: reviewer.into(),
            text: text.into(),
            status: "open".into(),
            response: response.into(),
            linked_file: file.map(Into::into),
            linked_line: line,
        }
    }

    #[test]
    fn escapes_once() {
        assert_eq!(
            latex_escape(r"a\b {x} $5 & #1 _ 50% ~ ^"),
            r"a\textbackslash{}b \{x\} \$5 \& \#1 \_ 50\% \textasciitilde{} \textasciicircum{}"
        );
    }

    #[test]
    fn renders_groups_and_links() {
        let tex = render_response_letter(
            "A & B",
            "",
            2,
            &[
                c("Reviewer 1", "Fix 50%.\n\nAlso this.", "Done in \\S3.", Some("sec/intro.tex"), Some(12)),
                c("", "General.", "", None, None),
                c("Reviewer 1", "Second.", "", Some("main.tex"), None),
            ],
        );
        let lines: Vec<&str> = tex.lines().collect();
        assert!(lines.contains(&r"\textbf{Paper:} A \& B\\"));
        assert!(!tex.contains("Venue:"));
        assert!(lines.contains(&r"\textbf{Round:} 2"));
        assert!(lines.contains(&r"\textbf{Response.} Done in \S3. (See \texttt{sec/intro.tex}, line 12.)"));
        assert!(lines.contains(&r"\textbf{Response.} \textit{[Response pending]} (See \texttt{main.tex}.)"));
        assert!(tex.contains("Fix 50\\%.\n\nAlso this."));
        let r1 = tex.find(r"\subsection*{Reviewer 1}").unwrap();
        let gen = tex.find(r"\subsection*{General comments}").unwrap();
        assert!(r1 < gen);
        assert!(lines.contains(&r"\paragraph{Comment 2.}"));
        assert!(tex.ends_with("\\end{document}\n"));
    }
}
