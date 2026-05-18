import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";

// Native-app behaviour: suppress the webview's default context menu
// (the "Reload" popup) everywhere. Candidate rows opt back in by calling
// stopPropagation() in their own onContextMenu handler before this runs —
// listeners on a child fire before this document-level one, and our row
// handler renders a custom menu instead.
document.addEventListener(
  "contextmenu",
  (e) => {
    const el = e.target as HTMLElement;
    // Allow the native menu inside real text inputs/areas so users keep
    // cut/copy/paste while typing.
    if (el.closest("input, textarea, [contenteditable='true']")) return;
    e.preventDefault();
  },
  { capture: false },
);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
