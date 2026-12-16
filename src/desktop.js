"use strict";

// The renderer sends versioned documents. The Rust side owns the SQLite path,
// all SQL, native file dialogs and the allowlist of external resources.
function createDesktopStore(invoke, status) {
  let revision = 0;
  let persisted = null;
  let requested = null;
  let inFlight = null;
  let failure = null;
  let loaded = false;
  let backupWarning = false;

  async function load() {
    const data = await invoke("load_budget");
    revision = data.revision;
    persisted = requested = data.document;
    loaded = true;
    return persisted;
  }

  async function drain() {
    // Never race writes. While one is on disk retain only the most recent edit.
    while (requested !== persisted) {
      const document = requested;
      const saved = await invoke("save_budget", { document, expectedRevision: revision });
      revision = saved.revision;
      persisted = document;
      backupWarning = saved.backupWarning;
    }
  }
  function write(document) {
    requested = document;
    if (!loaded || failure || inFlight) return;
    if (requested === persisted) {
      status(backupWarning ? "backup" : "saved");
      return;
    }
    status("saving");
    inFlight = drain().then(() => {
      inFlight = null;
      if (requested !== persisted) write(requested);
      else status(backupWarning ? "backup" : "saved");
    }, error => {
      inFlight = null;
      failure = String(error);
      status("error",failure);
    });
  }
  async function flush() {
    while (inFlight) await inFlight;
    return loaded && !failure && requested === persisted;
  }
  function retry() {
    if (!loaded || inFlight) return;
    failure = null;
    write(requested);
  }
  return {load, write, flush, retry};
}

if (typeof module !== "undefined" && module.exports) module.exports = createDesktopStore;
else {
  const bridge = window.__TAURI__;
  if (bridge) {
    const invoke = (cmd,args) => bridge.core.invoke(cmd,args);
    window.HearthDesktop = {
      createStore: status => createDesktopStore(invoke,status),
      invoke,
      async onQuit(callback) {
        await bridge.event.listen("hearth-before-quit", callback);
        await invoke("renderer_ready");
      }
    };
  }
}
