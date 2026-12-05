pub mod bibparse;
pub mod bibtex;
pub mod ids;
pub mod import;
pub mod items;
pub mod metadata;
pub mod organize;

use crate::db::Library;
use crate::error::{AppError, AppResult};
use std::fs;
use std::path::Path;

impl Library {
    /// Copy a PDF into `<library>/pdfs/<citekey>.pdf` and attach it to the item.
    /// Returns the relative path stored in the database.
    pub fn attach_pdf(&self, item_id: i64, source: &Path, fulltext: &str) -> AppResult<String> {
        if !source.is_file() {
            return Err(AppError::msg(format!("File not found: {}", source.display())));
        }
        let item = self.get_item(item_id)?;
        let pdf_dir = self.root.join("pdfs");
        fs::create_dir_all(&pdf_dir)?;
        let mut name = format!("{}.pdf", item.citekey);
        let mut n = 2;
        while pdf_dir.join(&name).exists()
            && item.pdf_path.as_deref() != Some(&format!("pdfs/{name}"))
        {
            name = format!("{}-{n}.pdf", item.citekey);
            n += 1;
        }
        let dest = pdf_dir.join(&name);
        if source.canonicalize().ok() != dest.canonicalize().ok() {
            fs::copy(source, &dest)?;
        }
        let rel = format!("pdfs/{name}");
        // Remove a previously attached, different file.
        if let Some(old) = item.pdf_path.filter(|o| o != &rel) {
            let _ = fs::remove_file(self.root.join(old));
        }
        // Keep the index size sane for very long PDFs.
        let text: String = fulltext.chars().take(400_000).collect();
        self.set_item_pdf(item_id, Some(&rel), &text)?;
        Ok(rel)
    }
}
