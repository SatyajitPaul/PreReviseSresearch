//! Minimal SyncTeX reader for forward (source → PDF) and inverse (PDF → source) search.
//!
//! Coordinates returned are PDF points (1/72 in) measured from the TOP-LEFT of the page.

use crate::error::{AppError, AppResult};
use flate2::read::GzDecoder;
use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::Path;

#[derive(Debug, Clone)]
struct Node {
    page: u32,
    tag: u32,
    line: u32,
    h: f64,
    v: f64,
    w: f64,
    height: f64,
    depth: f64,
    is_box: bool,
}

pub struct SyncTex {
    inputs: HashMap<u32, String>,
    nodes: Vec<Node>,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PdfLocation {
    pub page: u32,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SourceLocation {
    pub file: String, // absolute path as recorded by TeX
    pub line: u32,
}

fn parse_nums(s: &str) -> Vec<f64> {
    s.split([',', ':'])
        .map(|x| x.trim().parse::<f64>().unwrap_or(0.0))
        .collect()
}

impl SyncTex {
    pub fn load(path: &Path) -> AppResult<Self> {
        let bytes = std::fs::read(path)?;
        let mut text = String::new();
        GzDecoder::new(&bytes[..])
            .read_to_string(&mut text)
            .map_err(|e| AppError::msg(format!("Unreadable SyncTeX file: {e}")))?;
        Ok(Self::parse(&text))
    }

    pub fn parse(text: &str) -> Self {
        let mut inputs = HashMap::new();
        let mut nodes = vec![];
        let mut unit = 1.0f64;
        let mut mag = 1000.0f64;
        let (mut xoff, mut yoff) = (0.0f64, 0.0f64);
        let mut page = 0u32;
        let mut in_content = false;

        for line in text.lines() {
            if !in_content {
                if let Some(rest) = line.strip_prefix("Input:") {
                    if let Some((tag, path)) = rest.split_once(':') {
                        if let Ok(t) = tag.parse() {
                            if !path.is_empty() {
                                inputs.insert(t, path.to_string());
                            }
                        }
                    }
                } else if let Some(v) = line.strip_prefix("Unit:") {
                    unit = v.trim().parse().unwrap_or(1.0);
                } else if let Some(v) = line.strip_prefix("Magnification:") {
                    mag = v.trim().parse().unwrap_or(1000.0);
                } else if let Some(v) = line.strip_prefix("X Offset:") {
                    xoff = v.trim().parse().unwrap_or(0.0);
                } else if let Some(v) = line.strip_prefix("Y Offset:") {
                    yoff = v.trim().parse().unwrap_or(0.0);
                } else if line.starts_with("Content:") {
                    in_content = true;
                }
                continue;
            }
            // Inputs can also appear inside content.
            if let Some(rest) = line.strip_prefix("Input:") {
                if let Some((tag, path)) = rest.split_once(':') {
                    if let Ok(t) = tag.parse() {
                        inputs.insert(t, path.to_string());
                    }
                }
                continue;
            }
            let mut chars = line.chars();
            let Some(kind) = chars.next() else { continue };
            let rest = chars.as_str();
            match kind {
                '{' => page = rest.parse().unwrap_or(page + 1),
                '[' | '(' | 'h' | 'v' | 'x' | 'k' | 'g' | '$' => {
                    let n = parse_nums(rest);
                    if n.len() < 4 {
                        continue;
                    }
                    // tag,line[,col]:h,v[:w,H,d]   — column is optional
                    let (tag, ln, rest_n) = if rest.split(':').next().unwrap_or("").matches(',').count() == 2 {
                        (n[0], n[1], &n[3..])
                    } else {
                        (n[0], n[1], &n[2..])
                    };
                    let to_bp = |sp: f64, off: f64| (sp * unit + off) / 65536.0 * (mag / 1000.0) * 72.0 / 72.27;
                    let h = to_bp(rest_n[0], xoff);
                    let v = to_bp(*rest_n.get(1).unwrap_or(&0.0), yoff);
                    let (w, height, depth) = if rest_n.len() >= 5 {
                        (
                            to_bp(rest_n[2], 0.0),
                            to_bp(rest_n[3], 0.0),
                            to_bp(rest_n[4], 0.0),
                        )
                    } else {
                        (0.0, 0.0, 0.0)
                    };
                    nodes.push(Node {
                        page,
                        tag: tag as u32,
                        line: ln as u32,
                        h,
                        v,
                        w,
                        height,
                        depth,
                        is_box: matches!(kind, '[' | '(' | 'h' | 'v'),
                    });
                }
                _ => {}
            }
        }
        SyncTex { inputs, nodes }
    }

    fn tags_for(&self, file: &Path) -> Vec<u32> {
        let want = file.canonicalize().unwrap_or_else(|_| file.to_path_buf());
        self.inputs
            .iter()
            .filter(|(_, p)| {
                let p = Path::new(p);
                let canon = p.canonicalize().unwrap_or_else(|_| p.to_path_buf());
                canon == want
                    || (p.is_relative() && want.ends_with(p.strip_prefix("./").unwrap_or(p)))
            })
            .map(|(t, _)| *t)
            .collect()
    }

    /// Source line → PDF location. Falls back to the closest earlier line.
    pub fn forward(&self, file: &Path, line: u32) -> Option<PdfLocation> {
        let tags = self.tags_for(file);
        let candidates: Vec<&Node> = self.nodes.iter().filter(|n| tags.contains(&n.tag)).collect();
        if candidates.is_empty() {
            return None;
        }
        let best_line = candidates
            .iter()
            .map(|n| n.line)
            .filter(|l| *l <= line)
            .max()
            .or_else(|| candidates.iter().map(|n| n.line).min())?;
        let on_line: Vec<&&Node> = candidates.iter().filter(|n| n.line == best_line).collect();
        // Prefer horizontal boxes (they carry a width) for a visible highlight.
        let first_page = on_line.iter().map(|n| n.page).min()?;
        let same_page: Vec<&&&Node> = on_line.iter().filter(|n| n.page == first_page).collect();
        let x = same_page.iter().map(|n| n.h).fold(f64::INFINITY, f64::min);
        let top = same_page
            .iter()
            .map(|n| n.v - n.height)
            .fold(f64::INFINITY, f64::min);
        let bottom = same_page
            .iter()
            .map(|n| n.v + n.depth)
            .fold(f64::NEG_INFINITY, f64::max);
        let right = same_page
            .iter()
            .map(|n| n.h + n.w)
            .fold(f64::NEG_INFINITY, f64::max);
        Some(PdfLocation {
            page: first_page,
            x,
            y: top,
            width: (right - x).max(0.0),
            height: (bottom - top).max(10.0),
        })
    }

    /// PDF point (top-left origin, in points) → source location.
    ///
    /// Glyph/kern/glue records carry the exact source line, whereas paragraph boxes
    /// carry the line where the paragraph *ended*, so prefer the nearest point record
    /// on the same text line and fall back to boxes.
    pub fn inverse(&self, page: u32, x: f64, y: f64) -> Option<SourceLocation> {
        let on_page = || self.nodes.iter().filter(move |n| n.page == page && n.line > 0);

        let nearest_point = on_page()
            .filter(|n| !n.is_box)
            .map(|n| {
                // Baseline is n.v; a click usually lands a few points above it.
                let dy = (n.v - 3.0 - y).abs();
                (n, (n.h - x).abs() + dy * 6.0, dy)
            })
            .filter(|(_, _, dy)| *dy < 14.0)
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(n, _, _)| n);

        let node = nearest_point.or_else(|| {
            on_page()
                .filter(|n| n.is_box && n.w > 0.0)
                .map(|n| {
                    let dx = if x < n.h { n.h - x } else if x > n.h + n.w { x - n.h - n.w } else { 0.0 };
                    let (top, bottom) = (n.v - n.height, n.v + n.depth);
                    let dy = if y < top { top - y } else if y > bottom { y - bottom } else { 0.0 };
                    let area = n.w * (n.height + n.depth);
                    // Inside: smallest box wins; outside: closest box wins.
                    let score = if dx == 0.0 && dy == 0.0 { -1.0 / (1.0 + area) } else { dx + dy * 4.0 };
                    (n, score)
                })
                .min_by(|a, b| a.1.total_cmp(&b.1))
                .map(|(n, _)| n)
        })?;
        Some(SourceLocation {
            file: self.inputs.get(&node.tag)?.clone(),
            line: node.line,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "SyncTeX Version:1
Input:1:/proj/main.tex
Input:8:/proj/main.tex
Output:pdf
Magnification:1000
Unit:1
X Offset:0
Y Offset:0
Content:
!296
{1
[1,8:4736287,46220575:26673152,41484288,0
(1,4:8799519,8865055:22609920,647391,5661
g1,4:8799519,8865055
)
(1,5:8799519,10301145:22609920,491520,163839
g1,5:10492314,10301145
)
}1
";

    #[test]
    fn forward_and_inverse() {
        let s = SyncTex::parse(SAMPLE);
        let loc = s.forward(Path::new("/proj/main.tex"), 5).unwrap();
        assert_eq!(loc.page, 1);
        // 8799519 sp ≈ 133.9 bp
        assert!((loc.x - 133.9).abs() < 0.5, "x = {}", loc.x);

        // A line with no nodes falls back to the previous line that has some.
        assert_eq!(s.forward(Path::new("/proj/main.tex"), 6).unwrap().page, 1);

        let src = s.inverse(1, 200.0, 155.0).unwrap();
        assert_eq!(src.line, 5);
        assert_eq!(src.file, "/proj/main.tex");
    }
}
