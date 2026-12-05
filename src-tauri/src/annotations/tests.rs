//! Placeholder: the test engineer owns this file (docs/contracts/m4-reader.md).

use super::*;

#[test]
fn smoke_list_empty() {
    let lib = Library::open_in_memory().unwrap();
    assert!(lib.list_annotations(1).unwrap().is_empty());
}
