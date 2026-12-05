//! Detect `\includegraphics` files that don't exist and create grey placeholders for them,
//! so one missing image doesn't stop the whole PDF from being produced (Tectonic's PDF
//! backend aborts on missing images, unlike Overleaf's pdfLaTeX).

use crate::error::AppResult;
use once_cell::sync::Lazy;
use regex::Regex;
use std::fs;
use std::path::{Path, PathBuf};

static PLACEHOLDER_PNG: &[u8] = include_bytes!("missing-figure.png");

static INCLUDE_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\\includegraphics\*?\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}").unwrap());
static GRAPHICSPATH_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\\graphicspath\s*\{((?:\s*\{[^}]*\})+)\s*\}").unwrap());
static INNER_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\{([^}]*)\}").unwrap());

const EXTS: &[&str] = &["pdf", "png", "jpg", "jpeg", "eps"];

#[derive(Debug, Clone, PartialEq)]
pub struct MissingFigure {
    pub name: String,
    pub tex_file: String,
    pub line: u32,
}

fn strip_comments(line: &str) -> &str {
    let b = line.as_bytes();
    for i in 0..b.len() {
        if b[i] == b'%' && (i == 0 || b[i - 1] != b'\\') {
            return &line[..i];
        }
    }
    line
}

fn tex_files(root: &Path) -> Vec<PathBuf> {
    fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
        if let Ok(rd) = fs::read_dir(dir) {
            for e in rd.flatten() {
                let p = e.path();
                let name = e.file_name().to_string_lossy().into_owned();
                if name.starts_with('.') || name == "build" {
                    continue;
                }
                if p.is_dir() {
                    walk(&p, out);
                } else if name.ends_with(".tex") {
                    out.push(p);
                }
            }
        }
    }
    let mut out = vec![];
    walk(root, &mut out);
    out
}

fn exists_with_any_ext(base: &Path) -> bool {
    if base.extension().is_some() && base.is_file() {
        return true;
    }
    EXTS.iter().any(|e| {
        let mut s = base.as_os_str().to_owned();
        s.push(".");
        s.push(e);
        Path::new(&s).is_file()
    })
}

/// Find missing figures and (re)create placeholders under `placeholder_dir`.
pub fn prepare_placeholders(root: &Path, placeholder_dir: &Path) -> AppResult<Vec<MissingFigure>> {
    let _ = fs::remove_dir_all(placeholder_dir);
    let files = tex_files(root);
    let mut graphics_paths = vec![String::new()];
    let mut uses: Vec<(String, String, u32)> = vec![];
    for f in &files {
        let Ok(text) = fs::read_to_string(f) else { continue };
        let rel = super::rel_path(root, f);
        for (i, raw) in text.lines().enumerate() {
            let line = strip_comments(raw);
            if let Some(c) = GRAPHICSPATH_RE.captures(line) {
                for p in INNER_RE.captures_iter(&c[1]) {
                    graphics_paths.push(p[1].trim().to_string());
                }
            }
            for c in INCLUDE_RE.captures_iter(line) {
                uses.push((c[1].trim().to_string(), rel.clone(), i as u32 + 1));
            }
        }
    }

    let mut missing = vec![];
    for (name, tex_file, line) in uses {
        if name.contains('#') || name.contains('\\') || Path::new(&name).is_absolute() {
            continue; // macro argument or absolute path: can't check reliably
        }
        let found = graphics_paths
            .iter()
            .any(|gp| exists_with_any_ext(&root.join(gp).join(&name)));
        if found || missing.iter().any(|m: &MissingFigure| m.name == name) {
            continue;
        }
        let ext = Path::new(&name)
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase());
        let target_name = match ext.as_deref() {
            Some("png") | Some("jpg") | Some("jpeg") | Some("pdf") => name.clone(),
            Some(_) => continue, // .eps etc: no placeholder; TeX will report it
            None => format!("{name}.png"),
        };
        let target = placeholder_dir.join(&target_name);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        if ext.as_deref() == Some("pdf") {
            fs::write(&target, placeholder_pdf())?;
        } else {
            // xdvipdfmx sniffs the format from the content, so PNG data works for .jpg too.
            fs::write(&target, PLACEHOLDER_PNG)?;
        }
        missing.push(MissingFigure { name, tex_file, line });
    }
    Ok(missing)
}

/// A one-page grey PDF (4:3) with a crossed box.
fn placeholder_pdf() -> Vec<u8> {
    let content = "0.92 g 0 0 400 300 re f 0.6 G 3 w 2 2 396 296 re S 0 0 m 400 300 l S 0 300 m 400 0 l S";
    let objects = [
        "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_string(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Contents 4 0 R /Resources << >> >>".to_string(),
        format!("<< /Length {} >>\nstream\n{content}\nendstream", content.len()),
    ];
    let mut out = String::from("%PDF-1.4\n");
    let mut offsets = vec![];
    for (i, o) in objects.iter().enumerate() {
        offsets.push(out.len());
        out.push_str(&format!("{} 0 obj\n{o}\nendobj\n", i + 1));
    }
    let xref = out.len();
    out.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1));
    for off in offsets {
        out.push_str(&format!("{off:010} 00000 n \n"));
    }
    out.push_str(&format!(
        "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n",
        objects.len() + 1
    ));
    out.into_bytes()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_missing_and_respects_graphicspath() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("figures")).unwrap();
        fs::write(root.join("figures/present.png"), b"x").unwrap();
        fs::write(root.join("figures/noext.pdf"), b"x").unwrap();
        fs::write(
            root.join("main.tex"),
            "\\graphicspath{{figures/}{img/}}\n\
             \\includegraphics[width=3cm]{present.png}\n\
             \\includegraphics{noext}\n\
             \\includegraphics{gone.png}\n\
             % \\includegraphics{commented.png}\n\
             \\includegraphics{sub/also-gone}\n\
             \\includegraphics{chart.pdf}\n",
        )
        .unwrap();
        let ph = root.join("build/.missing");
        let missing = prepare_placeholders(root, &ph).unwrap();
        let names: Vec<_> = missing.iter().map(|m| m.name.as_str()).collect();
        assert_eq!(names, vec!["gone.png", "sub/also-gone", "chart.pdf"]);
        assert_eq!(missing[0].line, 4);
        assert!(ph.join("gone.png").is_file());
        assert!(ph.join("sub/also-gone.png").is_file());
        assert!(fs::read(ph.join("chart.pdf")).unwrap().starts_with(b"%PDF"));
    }
}
