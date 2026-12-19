import { Paperclip, X } from "lucide-react";

interface Props {
  label: string;
  required?: boolean;
  hint?: string;
  accept?: string;
  multiple?: boolean;
  files: File[];
  onFiles: (files: File[]) => void;
}

/** Styled file chooser: dashed drop-box, selected file chips with size + remove. */
export function FilePicker({ label, required, hint, accept, multiple, files, onFiles }: Props) {
  const inputId = `file-picker-${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
  return (
    <div>
      <label htmlFor={inputId} className="block text-sm font-medium">
        {label} {required && <span className="text-destructive">*</span>}
      </label>
      {files.length === 0 ? (
        <label
          htmlFor={inputId}
          className="border-border bg-muted/40 hover:border-primary/60 mt-1 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-6 text-center transition-colors"
        >
          <Paperclip className="text-muted-foreground h-5 w-5" />
          <span className="text-sm font-medium">Click to choose file</span>
          {hint && <span className="text-muted-foreground text-xs">{hint}</span>}
        </label>
      ) : (
        <ul className="mt-1 space-y-1">
          {files.map((f, i) => (
            <li
              key={`${f.name}-${i}`}
              className="border-border bg-muted/40 flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
            >
              <span className="truncate">
                <Paperclip className="text-muted-foreground mr-1.5 inline h-3.5 w-3.5" />
                {f.name}
                <span className="text-muted-foreground ml-1.5 text-xs">
                  {(f.size / 1024 / 1024).toFixed(2)} MB
                </span>
              </span>
              <button
                type="button"
                aria-label="Remove file"
                className="text-muted-foreground hover:text-destructive shrink-0"
                onClick={() => onFiles(files.filter((_, j) => j !== i))}
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
          {multiple && (
            <li>
              <label htmlFor={inputId} className="text-primary inline-block cursor-pointer text-xs underline">
                Add more
              </label>
            </li>
          )}
        </ul>
      )}
      <input
        id={inputId}
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
    </div>
  );
}
