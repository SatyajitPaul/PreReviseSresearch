import { save } from "@tauri-apps/plugin-dialog";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { writeText } from "./clipboard";

export async function exportBib(itemIds: number[], suggestedName = "references.bib") {
  if (!itemIds.length) return toast.info("Nothing to export");
  const path = await save({
    defaultPath: suggestedName,
    filters: [{ name: "BibTeX", extensions: ["bib"] }],
  });
  if (!path) return;
  try {
    const n = await api.exportBibtex(itemIds, path);
    toast.success(`Exported ${n} entr${n === 1 ? "y" : "ies"}`);
  } catch (e) {
    toast.error(errorMessage(e));
  }
}

export async function copyBib(itemIds: number[]) {
  try {
    await writeText(await api.bibtexForItems(itemIds));
    toast.success(`Copied BibTeX for ${itemIds.length} item${itemIds.length > 1 ? "s" : ""}`);
  } catch (e) {
    toast.error(errorMessage(e));
  }
}
