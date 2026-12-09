import React, { useEffect, useRef, useState } from "react";
const keys = [
  "ui",
  "ux21",
  "drawings",
  "chart-scale",
  "study-settings",
  "study-pane",
  "avwap-anchor",
]
  .map((k) => "btc-terminal-" + k + "-v1")
  .concat("btc-terminal-avwap-settings-v2", "btc-terminal-tdi-scale-v1");
const backup = "chart-before-import";
function snapshot() {
  return JSON.stringify({
    version: 1,
    values: Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k)])),
  });
}
function restore(raw: string) {
  const doc = JSON.parse(raw);
  if (doc.version !== 1 || !doc.values || !doc.values["btc-terminal-ui-v1"])
    throw Error("Invalid chart file");
  for (const key of keys) {
    const v = doc.values[key];
    if (v !== null && (typeof v !== "string" || !JSON.parse(v)))
      throw Error("Invalid layout");
  }
  if (
    !confirm(
      "Replace this device’s chart with the selected layout? Your current layout will be backed up locally.",
    )
  )
    return false;
  const old = snapshot();
  localStorage.setItem(backup, old);
  const apply = (values: Record<string, string | null>) =>
    keys.forEach((k) =>
      values[k] === null
        ? localStorage.removeItem(k)
        : localStorage.setItem(k, values[k]!),
    );
  try {
    apply(doc.values);
  } catch (e) {
    apply(JSON.parse(old).values);
    throw e;
  }
  return true;
}
type Handle = FileSystemFileHandle & {
  requestPermission: (o: { mode: "readwrite" }) => Promise<string>;
};
type Picker = Window & {
  showSaveFilePicker?: (o: object) => Promise<Handle>;
  showOpenFilePicker?: (o: object) => Promise<Handle[]>;
};
async function link(value?: Handle | null) {
  const db = await new Promise<IDBDatabase>((ok, bad) => {
    const r = indexedDB.open("chart-link", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("file");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error);
  });
  return new Promise<Handle | undefined>((ok, bad) => {
    const tx = db.transaction("file", "readwrite"),
      s = tx.objectStore("file"),
      r = s.get("active");
    if (value === null) s.delete("active");
    else if (value) s.put(value, "active");
    tx.oncomplete = () => {
      db.close();
      ok(r.result);
    };
    tx.onabort = () => bad(tx.error);
  });
}
async function write(h: Handle, raw: string) {
  const w = await h.createWritable();
  await w.write(raw);
  await w.close();
}
export default function LayoutFile() {
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null);
  const handle = useRef<Handle | null>(null),
    busy = useRef(false);
  const [status, set] = useState("Local layout");
  const [mounted, setMounted] = useState(false);
  useEffect(()=>setMounted(true),[]);
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      set(e instanceof Error ? e.message : "File unavailable");
    }
  };
  async function attach(h: Handle, raw: string) {
    await link(h);
    localStorage.setItem("linked-base", raw);
    handle.current = h;
    set("File linked");
  }
  async function load(raw: string, h?: Handle) {
    if (!restore(raw)) return;
    handle.current = null;
    if (h) await attach(h, raw);
    else await link(null).catch(() => {});
    document.documentElement.dataset.restoringLayout="yes";
    location.reload();
  }
  useEffect(() => {
    let live = true;
    let offered = "";
    link()
      .then((h) => {
        if (live && h) handle.current = h;
      })
      .catch(() => {});
    const timer = setInterval(async () => {
      const h = handle.current;
      if (!h || busy.current) return;
      busy.current = true;
      try {
        const remote = await (await h.getFile()).text(),
          base = localStorage.getItem("linked-base"),
          local = snapshot();
        if (remote !== base) {
          set("File changed. Open Layout to restore");
          if (document.visibilityState==="visible" && offered!==remote && !dialog.current?.open) {
            offered=remote;
            await load(remote,h);
          }
          return;
        }
        if (local !== base) {
          await write(h, local);
          localStorage.setItem("linked-base", local);
        }
        set("File linked");
      } catch {
        set("Reconnect file in Layout");
      } finally {
        busy.current = false;
      }
    }, 2000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  return (
    <>
      <button
        className="text-xs"
        title={status}
        onClick={() => dialog.current?.showModal()}
      >
        Layout
        {status === "Local layout"
          ? ""
          : status === "File linked"
            ? " ✓"
            : " !"}
      </button>
      <dialog
        ref={dialog}
        className="m-auto max-w-sm rounded-lg bg-slate-900 p-5 text-sm text-slate-100 backdrop:bg-black/50"
      >
        <div className="flex flex-col gap-3 [&_button]:rounded [&_button]:bg-slate-700 [&_button]:p-2">
          <strong>Chart layout · {status}</strong>
          <p>
            This browser saves locally. For other devices, keep a private layout
            file in a synced folder. Use one editor at a time. Linked browsers
            check every two seconds. Open the newer file to apply changes.
          </p>
          <button
            onClick={() => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(
                new Blob([snapshot()], { type: "application/json" }),
              );
              a.download = "BTC-layout.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 30000);
            }}
          >
            Download layout
          </button>
          <button onClick={() => input.current?.click()}>
            Restore file once
          </button>
          <input
            hidden
            type="file"
            accept=".json"
            ref={input}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void run(async () => load(await f.text()));
              e.target.value = "";
            }}
          />
          {mounted &&
            (window as Picker).showSaveFilePicker && (
              <>
                <button
                  onClick={() =>
                    run(async () => {
                      const h = await (window as Picker).showSaveFilePicker!({
                        suggestedName: "BTC-layout.json",
                      });
                      const raw = snapshot();
                      await write(h, raw);
                      await attach(h, raw);
                    })
                  }
                >
                  Save and link a new file
                </button>
                <button
                  onClick={() =>
                    run(async () => {
                      const [h] = await (window as Picker).showOpenFilePicker!({
                        mode: "readwrite",
                      });
                      if (
                        (await h.requestPermission({ mode: "readwrite" })) !==
                        "granted"
                      )
                        throw Error("Write permission unavailable");
                      await load(await (await h.getFile()).text(), h);
                    })
                  }
                >
                  Open and link existing file
                </button>
                <button
                  onClick={() =>
                    run(async () => {
                      handle.current = null;
                      await link(null);
                      set("Local layout");
                    })
                  }
                >
                  Disconnect file
                </button>
              </>
            )}
          <button
            onClick={() =>
              run(async () => {
                const raw = localStorage.getItem(backup);
                if (raw) await load(raw);
                else set("No backup yet");
              })
            }
          >
            Restore previous local backup
          </button>
          <button onClick={() => dialog.current?.close()}>Close</button>
        </div>
      </dialog>
    </>
  );
}
