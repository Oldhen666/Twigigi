"use client";

import { useEffect, useState } from "react";

export function SavedPopup({ message }: { message: string }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setOpen(false), 4000);
    return () => clearTimeout(timer);
  }, []);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 px-5" role="alertdialog" aria-label={message}>
      <div className="w-full max-w-sm rounded-3xl bg-card p-6 text-center shadow-[0_24px_50px_rgba(28,25,21,0.25)]">
        <p className="font-serif text-2xl text-forest">Saved</p>
        <p className="mt-2 text-sm text-muted">{message}</p>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="mt-5 inline-flex h-11 items-center rounded-full bg-forest px-6 text-sm text-card"
        >
          OK
        </button>
      </div>
    </div>
  );
}
