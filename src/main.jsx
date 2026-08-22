import React from "react";
import ReactDOM from "react-dom/client";
import { get as idbGet, set as idbSet, del as idbDel, keys as idbKeys } from "idb-keyval";
import App from "./App.jsx";

/* ------------------------------------------------------------
   Storage adapter.
   The app talks to window.storage (get/set/delete/list).
   Here it's backed by IndexedDB — persistent, per-device,
   and large enough for hundreds of pattern photos.
   Swap this file for a cloud backend later (Supabase /
   Cloudflare D1) without touching App.jsx.
------------------------------------------------------------- */
window.storage = {
  async get(key) {
    const value = await idbGet(key);
    if (value === undefined) throw new Error("Key not found: " + key);
    return { key, value };
  },
  async set(key, value) {
    await idbSet(key, value);
    return { key, value };
  },
  async delete(key) {
    await idbDel(key);
    return { key, deleted: true };
  },
  async list(prefix = "") {
    const all = await idbKeys();
    return { keys: all.filter((k) => typeof k === "string" && k.startsWith(prefix)), prefix };
  },
};

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
