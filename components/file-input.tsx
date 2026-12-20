"use client";

import { useRef, useState } from "react";

// Native file inputs render their button in the browser's language
// (e.g. 选择文件), so hide the input and show our own English button.
export function FileInput({
  name,
  accept,
  multiple = false,
  required = false,
  ariaLabel,
  onChange,
}: {
  name: string;
  accept?: string;
  multiple?: boolean;
  required?: boolean;
  ariaLabel?: string;
  onChange?: (files: File[]) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [names, setNames] = useState<string[]>([]);
  return (
    <span className="flex items-center gap-3">
      <input
        ref={ref}
        type="file"
        name={name}
        accept={accept}
        multiple={multiple}
        required={required}
        aria-label={ariaLabel}
        className="sr-only"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          setNames(files.map((file) => file.name));
          onChange?.(files);
        }}
      />
      <button
        type="button"
        onClick={() => ref.current?.click()}
        className="shrink-0 rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-forest"
      >
        Choose file
      </button>
      <span className="min-w-0 truncate text-sm text-muted">
        {names.length > 0 ? names.join(", ") : "No file chosen"}
      </span>
    </span>
  );
}
