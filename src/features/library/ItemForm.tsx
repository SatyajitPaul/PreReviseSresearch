import { Field, Input, Select, Textarea } from "@/components/ui";
import { authorsToText, textToAuthors } from "@/lib/format";
import { ITEM_TYPES, type ItemInput } from "@/lib/types";
import { useState } from "react";

/** Editable metadata form shared by the Add dialog and the details panel. */
export function ItemForm({
  value,
  onChange,
  showCitekey = false,
  compact = false,
}: {
  value: ItemInput;
  onChange: (v: ItemInput) => void;
  showCitekey?: boolean;
  compact?: boolean;
}) {
  // Keep the raw author text so typing "Smith, J" isn't re-formatted mid-keystroke.
  const [authorsText, setAuthorsText] = useState(() => authorsToText(value.authors));
  const set = <K extends keyof ItemInput>(k: K, v: ItemInput[K]) => onChange({ ...value, [k]: v });
  const gap = compact ? "gap-2.5" : "gap-3";

  return (
    <div className={`grid grid-cols-2 ${gap}`}>
      <Field label="Title" className="col-span-2">
        <Textarea
          rows={2}
          value={value.title}
          onChange={(e) => set("title", e.target.value)}
          className="font-medium"
        />
      </Field>
      <Field label="Authors" hint="Family, Given; Family, Given" className="col-span-2">
        <Textarea
          rows={2}
          value={authorsText}
          onChange={(e) => {
            setAuthorsText(e.target.value);
            set("authors", textToAuthors(e.target.value));
          }}
        />
      </Field>
      <Field label="Type">
        <Select value={value.itemType} onChange={(e) => set("itemType", e.target.value)}>
          {ITEM_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Year">
        <Input
          type="number"
          value={value.year ?? ""}
          onChange={(e) => set("year", e.target.value ? Number(e.target.value) : null)}
        />
      </Field>
      <Field label="Journal / conference" className="col-span-2">
        <Input value={value.venue} onChange={(e) => set("venue", e.target.value)} />
      </Field>
      <div className="col-span-2 grid grid-cols-3 gap-2">
        <Field label="Volume">
          <Input value={value.volume} onChange={(e) => set("volume", e.target.value)} />
        </Field>
        <Field label="Issue">
          <Input value={value.issue} onChange={(e) => set("issue", e.target.value)} />
        </Field>
        <Field label="Pages">
          <Input value={value.pages} onChange={(e) => set("pages", e.target.value)} />
        </Field>
      </div>
      <Field label="DOI">
        <Input
          value={value.doi ?? ""}
          onChange={(e) => set("doi", e.target.value || null)}
          className="font-mono text-[12px]"
        />
      </Field>
      <Field label="arXiv ID">
        <Input
          value={value.arxivId ?? ""}
          onChange={(e) => set("arxivId", e.target.value || null)}
          className="font-mono text-[12px]"
        />
      </Field>
      <Field label="Publisher">
        <Input value={value.publisher} onChange={(e) => set("publisher", e.target.value)} />
      </Field>
      <Field label="URL">
        <Input value={value.url} onChange={(e) => set("url", e.target.value)} />
      </Field>
      {showCitekey && (
        <Field label="Citation key" hint="Used in \cite{…}" className="col-span-2">
          <Input
            value={value.citekey ?? ""}
            onChange={(e) => set("citekey", e.target.value.replace(/\s/g, ""))}
            className="font-mono text-[12px]"
          />
        </Field>
      )}
      <Field label="Abstract" className="col-span-2">
        <Textarea
          rows={compact ? 5 : 4}
          value={value.abstract}
          onChange={(e) => set("abstract", e.target.value)}
          className="font-serif text-[13px] leading-relaxed"
        />
      </Field>
    </div>
  );
}
