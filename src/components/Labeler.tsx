"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Box, DetectedItem, EvalItem, EvalLabel, ExpectedStatus, Verdict } from "@/lib/types";

type City = { id: string; name: string };
type ImageInfo = { name: string; status: "unlabeled" | "draft" | "reviewed"; items: number };

const OPTIONS: { value: ExpectedStatus; label: string; color: string }[] = [
  { value: "ok", label: "OK", color: "var(--st-ok)" },
  { value: "fix", label: "Fix", color: "var(--st-fix)" },
  { value: "contaminant", label: "Contam.", color: "var(--st-contaminant)" },
];

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json as T;
}

const imageUrl = (name: string) => `/api/labels/image?name=${encodeURIComponent(name)}`;

function complete(label: EvalLabel, cities: City[]) {
  return label.items.length > 0 && label.items.every((it) => it.label.trim() && cities.every((c) => it.expected[c.id]));
}

export default function Labeler({ cities }: { cities: City[] }) {
  const [images, setImages] = useState<ImageInfo[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [label, setLabel] = useState<EvalLabel | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const overlay = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/labels").then((r) => r.json());
    setImages(res.images ?? []);
    return res.images as ImageInfo[];
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/labels")
      .then((r) => r.json())
      .then((res: { images?: ImageInfo[] }) => {
        if (cancelled) return;
        setImages(res.images ?? []);
        if (res.images?.length) void open(res.images[0].name);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  async function open(name: string) {
    if (dirty && !confirm("Discard unsaved changes?")) return;
    setCurrent(name);
    setSelected(null);
    setDirty(false);
    setMessage(null);
    const res = await fetch(`/api/labels?image=${encodeURIComponent(name)}`).then((r) => r.json());
    setLabel(res.label ?? { image: name, reviewed: false, items: [] });
  }

  function update(fn: (l: EvalLabel) => EvalLabel) {
    setLabel((l) => (l ? fn(l) : l));
    setDirty(true);
  }

  function updateItem(i: number, patch: Partial<EvalItem>) {
    update((l) => ({ ...l, reviewed: false, items: l.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  }

  /** Pre-fill from Binspector's own answers. The reviewer must check every one. */
  async function draft() {
    if (!current) return;
    setBusy("Asking Binspector for a draft…");
    setMessage(null);
    try {
      const blob = await fetch(imageUrl(current)).then((r) => r.blob());
      const dataUrl = await new Promise<string>((resolve) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result as string);
        fr.readAsDataURL(blob);
      });
      const scan = await postJson<{ items: DetectedItem[] }>("/api/scan", { image: dataUrl });
      const expected: Record<string, Record<string, ExpectedStatus>> = {};
      for (const c of cities) {
        setBusy(`Drafting ${c.name} verdicts…`);
        const res = await postJson<{ verdicts: Verdict[] }>("/api/judge", { cityId: c.id, items: scan.items });
        for (const v of res.verdicts) {
          if (v.status === "unclear") continue; // leave for the reviewer to decide
          (expected[v.itemId] ??= {})[c.id] = v.status;
        }
      }
      update((l) => ({
        ...l,
        reviewed: false,
        items: scan.items.map((it) => ({ label: it.label, box: it.box, expected: expected[it.id] ?? {} })),
      }));
      setMessage(`Draft: ${scan.items.length} items. Check every box and verdict against the photo and the city's rules.`);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!label) return;
    setBusy("Saving…");
    try {
      await postJson("/api/labels", label);
      setDirty(false);
      setMessage("Saved.");
      await refresh();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // Drawing a box for an item Binspector missed.
  function toUnits(e: React.PointerEvent) {
    const r = overlay.current!.getBoundingClientRect();
    const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(n)));
    return { x: clamp(((e.clientX - r.left) / r.width) * 1000), y: clamp(((e.clientY - r.top) / r.height) * 1000) };
  }
  function onPointerDown(e: React.PointerEvent) {
    if (e.target !== overlay.current) return;
    const p = toUnits(e);
    overlay.current!.setPointerCapture(e.pointerId);
    setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!drag) return;
    const p = toUnits(e);
    setDrag({ ...drag, x1: p.x, y1: p.y });
  }
  function onPointerUp() {
    if (!drag) return;
    const box: Box = [Math.min(drag.y0, drag.y1), Math.min(drag.x0, drag.x1), Math.max(drag.y0, drag.y1), Math.max(drag.x0, drag.x1)];
    setDrag(null);
    if (box[2] - box[0] < 15 || box[3] - box[1] < 15) return;
    update((l) => ({ ...l, reviewed: false, items: [...l.items, { label: "", box, expected: {} }] }));
    setSelected(label?.items.length ?? 0);
  }

  const ready = label ? complete(label, cities) : false;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pb-16 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line py-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-brand">Label test photos</h1>
          <p className="text-sm text-muted">
            Ground truth for <code className="font-mono text-xs">npm run eval</code>. Photos go in <code className="font-mono text-xs">eval/images/</code>; labels are saved to{" "}
            <code className="font-mono text-xs">eval/labels/</code>. Drag on the photo to add a missed item.
          </p>
        </div>
        <Link href="/" className="text-sm text-brand underline">
          Back to the app
        </Link>
      </header>

      <div className="mt-5 grid gap-6 lg:grid-cols-[200px_minmax(0,1.2fr)_minmax(0,1fr)]">
        <nav className="space-y-1" aria-label="Test photos">
          {images.length === 0 && <p className="text-sm text-muted">No photos in eval/images yet.</p>}
          {images.map((img) => (
            <button
              key={img.name}
              onClick={() => void open(img.name)}
              className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs ${
                img.name === current ? "border-brand bg-white" : "border-transparent hover:bg-white"
              }`}
            >
              <span className="truncate">{img.name}</span>
              <span
                className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white"
                style={{ background: img.status === "reviewed" ? "var(--st-ok)" : img.status === "draft" ? "var(--st-fix)" : "var(--st-unclear)" }}
              >
                {img.status}
              </span>
            </button>
          ))}
        </nav>

        <section>
          {current && (
            <div
              ref={overlay}
              className="relative cursor-crosshair touch-none select-none overflow-hidden rounded-2xl bg-black/5"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- local eval image */}
              <img src={imageUrl(current)} alt={current} className="pointer-events-none block w-full" draggable={false} />
              {label?.items.map((it, i) => {
                const [y0, x0, y1, x1] = it.box;
                return (
                  <button
                    key={i}
                    onClick={() => setSelected(i)}
                    className="absolute rounded"
                    style={{
                      top: `${y0 / 10}%`,
                      left: `${x0 / 10}%`,
                      width: `${(x1 - x0) / 10}%`,
                      height: `${(y1 - y0) / 10}%`,
                      border: `${selected === i ? 4 : 2}px solid ${selected === i ? "#fff" : "#38bdf8"}`,
                      boxShadow: "0 0 0 1px rgba(0,0,0,0.5)",
                    }}
                  >
                    <span className="absolute -left-0.5 -top-0.5 rounded-br bg-sky-500 px-1 text-[11px] font-bold text-white">{i + 1}</span>
                  </button>
                );
              })}
              {drag && (
                <div
                  className="pointer-events-none absolute border-2 border-dashed border-white"
                  style={{
                    top: `${Math.min(drag.y0, drag.y1) / 10}%`,
                    left: `${Math.min(drag.x0, drag.x1) / 10}%`,
                    width: `${Math.abs(drag.x1 - drag.x0) / 10}%`,
                    height: `${Math.abs(drag.y1 - drag.y0) / 10}%`,
                  }}
                />
              )}
            </div>
          )}
        </section>

        <section>
          {label && (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <button onClick={() => void draft()} disabled={!!busy} className="rounded-lg border border-line bg-white px-3 py-1.5 text-sm disabled:opacity-50">
                  {label.items.length ? "Re-draft from Binspector" : "Draft from Binspector"}
                </button>
                <button onClick={() => void save()} disabled={!!busy || !dirty} className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
                  Save
                </button>
                <label className={`flex items-center gap-1.5 text-sm ${ready ? "" : "text-muted"}`} title={ready ? "" : "Every item needs a name and a verdict for every city"}>
                  <input
                    type="checkbox"
                    disabled={!ready}
                    checked={label.reviewed && ready}
                    onChange={(e) => update((l) => ({ ...l, reviewed: e.target.checked }))}
                  />
                  Reviewed
                </label>
              </div>
              <input
                value={label.labeledBy ?? ""}
                onChange={(e) => update((l) => ({ ...l, labeledBy: e.target.value }))}
                placeholder="Labeled by"
                className="mb-3 w-full rounded-lg border border-line px-3 py-1.5 text-sm"
              />
              {busy && <p className="mb-2 text-sm text-muted">{busy}</p>}
              {message && <p className="mb-2 rounded-lg bg-white px-3 py-2 text-sm">{message}</p>}

              <ol className="space-y-2">
                {label.items.map((it, i) => (
                  <li
                    key={i}
                    onClick={() => setSelected(i)}
                    className={`rounded-xl border bg-white p-3 ${selected === i ? "border-foreground/40" : "border-line"}`}
                  >
                    <div className="mb-2 flex items-center gap-2">
                      <span className="flex h-5 min-w-5 items-center justify-center rounded bg-sky-500 px-1 text-[11px] font-bold text-white">{i + 1}</span>
                      <input
                        value={it.label}
                        onChange={(e) => updateItem(i, { label: e.target.value })}
                        placeholder="What is it? e.g. greasy pizza box"
                        className={`min-w-0 flex-1 rounded border px-2 py-1 text-sm ${it.label.trim() ? "border-line" : "border-red-400"}`}
                      />
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          update((l) => ({ ...l, reviewed: false, items: l.items.filter((_, j) => j !== i) }));
                          setSelected(null);
                        }}
                        className="px-1 text-sm text-muted hover:text-red-700"
                        aria-label={`Delete item ${i + 1}`}
                      >
                        ✕
                      </button>
                    </div>
                    {cities.map((c) => (
                      <div key={c.id} className="mt-1 flex items-center justify-between gap-2 text-xs">
                        <span className={it.expected[c.id] ? "text-muted" : "font-medium text-red-700"}>{c.name}</span>
                        <span className="flex gap-1">
                          {OPTIONS.map((o) => {
                            const on = it.expected[c.id] === o.value;
                            return (
                              <button
                                key={o.value}
                                onClick={() => updateItem(i, { expected: { ...it.expected, [c.id]: o.value } })}
                                className="rounded border px-2 py-0.5"
                                style={on ? { background: o.color, borderColor: o.color, color: "white" } : { borderColor: "var(--line)" }}
                              >
                                {o.label}
                              </button>
                            );
                          })}
                        </span>
                      </div>
                    ))}
                  </li>
                ))}
              </ol>
              {label.items.length === 0 && !busy && (
                <p className="text-sm text-muted">No items yet. Draft from Binspector, or drag on the photo to add items yourself.</p>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
