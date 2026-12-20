"use client";

import { useState } from "react";

// Toggles "editing" class on the profile card section; elements marked
// data-edit-only are hidden until Edit mode (see globals.css).
export function ProfileEditToggle() {
  const [editing, setEditing] = useState(false);
  return (
    <button
      type="button"
      onClick={(event) => {
        const card = event.currentTarget.closest("[data-profile-card]");
        card?.classList.toggle("editing", !editing);
        setEditing(!editing);
      }}
      className="inline-flex h-8 items-center rounded-full border border-line bg-white px-3 text-xs font-medium text-forest"
    >
      {editing ? "Done" : "Edit profile"}
    </button>
  );
}
