"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CityRules, DetectedItem, Rule, Sample, Status, Verdict } from "@/lib/types";

const STORAGE_KEY = "binspector.cities.v1";

const STATUS: Record<Status, { label: string; color: string; order: number }> = {
  contaminant: { label: "Contaminant", color: "var(--st-contaminant)", order: 0 },
  fix: { label: "Needs a fix", color: "var(--st-fix)", order: 1 },
  unclear: { label: "Not covered", color: "var(--st-unclear)", order: 2 },
  ok: { label: "OK", color: "var(--st-ok)", order: 3 },
};

type Phase = "idle" | "detecting" | "done" | "error";

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json as T;
}

/** Downscale on the device: faster uploads, fewer tokens, EXIF rotation applied. */
async function fileToDataUrl(file: File, max = 1600): Promise<string> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

function citeHref(city: CityRules, rule: Rule) {
  const base = rule.source ?? city.sourceUrl;
  return city.sourceKind === "pdf" && rule.page ? `${base}#page=${rule.page}` : base;
}

export default function Binspector({ preloaded, samples }: { preloaded: CityRules[]; samples: Sample[] }) {
  const [custom, setCustom] = useState<CityRules[]>([]);
  const [cityId, setCityId] = useState<string | null>(preloaded[0]?.id ?? null);
  const [image, setImage] = useState<string | null>(null);
  const [items, setItems] = useState<DetectedItem[]>([]);
  const [verdicts, setVerdicts] = useState<Record<string, Verdict[]>>({});
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  // Rule checks run per city, so each city tracks its own progress and error.
  const [pending, setPending] = useState<string[]>([]);
  const [cityErrors, setCityErrors] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [timing, setTiming] = useState<{ detect?: number; judge?: number; model?: string; note?: string }>({});
  const [sample, setSample] = useState<Sample | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const scanToken = useRef(0);
  const cameraInput = useRef<HTMLInputElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as CityRules[];
      if (saved.length) {
        setCustom(saved);
        setCityId((id) => id ?? saved[0].id);
      }
    } catch {
      /* ignore corrupt storage */
    }
  }, []);

  const cities = useMemo(() => [...preloaded, ...custom], [preloaded, custom]);
  const city = cities.find((c) => c.id === cityId) ?? null;
  const current = city ? verdicts[city.id] : undefined;

  const judge = useCallback(
    async (target: CityRules, list: DetectedItem[], token: number) => {
      setPending((p) => [...p, target.id]);
      setCityErrors((errs) => {
        const rest = { ...errs };
        delete rest[target.id];
        return rest;
      });
      try {
        const isPreloaded = preloaded.some((c) => c.id === target.id);
        const res = await postJson<{ verdicts: Verdict[]; ms: number; model: string; cached?: boolean }>("/api/judge", {
          items: list,
          ...(isPreloaded ? { cityId: target.id } : { city: target }),
        });
        if (token !== scanToken.current) return;
        setVerdicts((v) => ({ ...v, [target.id]: res.verdicts }));
        setTiming((t) => ({ ...t, judge: res.cached ? 0 : res.ms }));
      } catch (e) {
        if (token !== scanToken.current) return;
        setCityErrors((errs) => ({ ...errs, [target.id]: (e as Error).message }));
      } finally {
        if (token === scanToken.current) setPending((p) => p.filter((id) => id !== target.id));
      }
    },
    [preloaded],
  );

  async function onFile(file: File | undefined) {
    if (!file) return;
    const token = ++scanToken.current;
    setError(null);
    setItems([]);
    setVerdicts({});
    setPending([]);
    setCityErrors({});
    setSelected(null);
    setTiming({});
    setSample(null);
    try {
      const dataUrl = await fileToDataUrl(file);
      setImage(dataUrl);
      setPhase("detecting");
      const res = await postJson<{ items: DetectedItem[]; ms: number; model: string; cached?: boolean }>("/api/scan", { image: dataUrl });
      if (token !== scanToken.current) return;
      setItems(res.items);
      setTiming(res.cached ? { model: res.model, note: "cached result" } : { detect: res.ms, model: res.model });
      setPhase("done");
      if (city && res.items.length) await judge(city, res.items, token);
    } catch (e) {
      if (token !== scanToken.current) return;
      setError((e as Error).message);
      setPhase("error");
    }
  }

  /** Sample scans come with precomputed verdicts for every preloaded city: no quota used. */
  function loadSample(s: Sample) {
    scanToken.current++;
    setError(null);
    setPending([]);
    setCityErrors({});
    setSelected(null);
    setSample(s);
    setImage(s.image);
    setItems(s.items);
    setVerdicts(s.verdicts);
    setTiming({ model: s.model, note: "sample scan, precomputed" });
    setPhase("done");
    const target = cities.find((c) => c.id === cityId);
    if (target && !s.verdicts[target.id]) void judge(target, s.items, scanToken.current);
  }

  function switchCity(id: string) {
    setCityId(id);
    const target = cities.find((c) => c.id === id);
    if (target && items.length && !verdicts[id] && !pending.includes(id) && phase !== "detecting") {
      void judge(target, items, scanToken.current);
    }
  }

  function addCity(c: CityRules) {
    const next = [...custom.filter((x) => x.id !== c.id), c];
    setCustom(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setShowAdd(false);
    setCityId(c.id);
    setVerdicts((v) => {
      const rest = { ...v };
      delete rest[c.id];
      return rest;
    });
    if (items.length) void judge(c, items, scanToken.current);
  }

  function removeCity(id: string) {
    const next = custom.filter((x) => x.id !== id);
    setCustom(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    if (cityId === id) setCityId(preloaded[0]?.id ?? next[0]?.id ?? null);
  }

  const verdictById = useMemo(() => new Map((current ?? []).map((v) => [v.itemId, v])), [current]);
  const rows = useMemo(
    () =>
      items
        .map((it, i) => ({ item: it, n: i + 1, v: verdictById.get(it.id) }))
        .sort((a, b) => (STATUS[a.v?.status ?? "unclear"].order - STATUS[b.v?.status ?? "unclear"].order) || a.n - b.n),
    [items, verdictById],
  );

  const counts = useMemo(() => {
    const c: Record<Status, number> = { contaminant: 0, fix: 0, unclear: 0, ok: 0 };
    current?.forEach((v) => c[v.status]++);
    return c;
  }, [current]);
  const rate = items.length && current ? Math.round((counts.contaminant / items.length) * 100) : null;

  const busy = phase === "detecting";
  const judging = !!city && pending.includes(city.id);
  const cityError = city ? cityErrors[city.id] : undefined;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line py-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-brand">Binspector</h1>
          <p className="text-sm text-muted">Photograph your whole recycling bin. See what would contaminate it, by your city&apos;s rules.</p>
        </div>
        {timing.model && (
          <p className="font-mono text-xs text-muted">
            {timing.model}
            {timing.note ? ` · ${timing.note}` : ` · scan ${((timing.detect ?? 0) / 1000).toFixed(1)}s`}
            {timing.judge ? ` · rules ${(timing.judge / 1000).toFixed(1)}s` : ""}
          </p>
        )}
      </header>

      {/* City picker */}
      <section className="flex flex-wrap items-center gap-2 py-4" aria-label="City rules">
        <span className="mr-1 text-sm font-medium text-muted">City rules:</span>
        {cities.map((c) => {
          const active = c.id === cityId;
          const isCustom = custom.some((x) => x.id === c.id);
          return (
            <span key={c.id} className="inline-flex items-center">
              <button
                onClick={() => switchCity(c.id)}
                aria-pressed={active}
                className={`rounded-full border px-3.5 py-1.5 text-sm transition ${
                  active ? "border-brand bg-brand text-white" : "border-line bg-white hover:border-brand/50"
                }`}
              >
                {c.name}
                {verdicts[c.id] && !active && <span className="ml-1.5 text-xs opacity-60">✓</span>}
              </button>
              {isCustom && (
                <button onClick={() => removeCity(c.id)} className="ml-0.5 px-1 text-xs text-muted hover:text-foreground" aria-label={`Remove ${c.name}`}>
                  ×
                </button>
              )}
            </span>
          );
        })}
        <button
          onClick={() => setShowAdd((s) => !s)}
          className="rounded-full border border-dashed border-brand/50 px-3.5 py-1.5 text-sm text-brand hover:bg-brand/5"
        >
          + Add your city
        </button>
      </section>

      {showAdd && <AddCity onAdded={addCity} onCancel={() => setShowAdd(false)} />}

      {!city && !showAdd && (
        <p className="mb-4 rounded-lg border border-line bg-white px-4 py-3 text-sm text-muted">
          Add a city first: paste a link to its official recycling guide.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        {/* Image + overlay */}
        <section>
          {!image ? (
            <div className="flex aspect-[4/3] flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed border-line bg-white p-6 text-center">
              <p className="max-w-xs text-sm text-muted">Open your recycling bin and take one photo from above, before it goes out.</p>
              <div className="flex flex-wrap justify-center gap-2">
                <button onClick={() => cameraInput.current?.click()} className="rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white hover:bg-brand/90">
                  Take photo
                </button>
                <button onClick={() => uploadInput.current?.click()} className="rounded-lg border border-line bg-white px-4 py-2.5 text-sm font-medium hover:border-brand/50">
                  Upload photo
                </button>
              </div>
              {samples.length > 0 && (
                <div className="mt-2 w-full max-w-sm">
                  <p className="mb-2 text-xs text-muted">No bin handy? Try a sample:</p>
                  <SamplePicker samples={samples} onPick={loadSample} />
                </div>
              )}
            </div>
          ) : (
            <div>
              <div className="relative overflow-hidden rounded-2xl bg-black/5">
                {/* eslint-disable-next-line @next/next/no-img-element -- local data URL or sample */}
                <img src={image} alt={sample ? sample.title : "Your recycling bin"} className="block w-full select-none" />
                {busy && (
                  <div className="pointer-events-none absolute inset-0 bg-brand/10">
                    <div className="scan-line absolute left-0 right-0 h-0.5 bg-emerald-300 shadow-[0_0_14px_4px_rgba(110,231,183,0.7)]" />
                  </div>
                )}
                {rows.map(({ item, n, v }, idx) => {
                  const status = v?.status;
                  if (onlyProblems && (status === "ok" || status === "unclear")) return null;
                  const color = status ? STATUS[status].color : "white";
                  const [y0, x0, y1, x1] = item.box;
                  const isSel = selected === item.id;
                  const strong = status === "contaminant" || status === "fix";
                  return (
                    <button
                      key={item.id}
                      onClick={() => setSelected(isSel ? null : item.id)}
                      onMouseEnter={() => setSelected(item.id)}
                      aria-label={`${n}. ${item.label}`}
                      className="box-in absolute rounded-md"
                      style={{
                        top: `${y0 / 10}%`,
                        left: `${x0 / 10}%`,
                        width: `${(x1 - x0) / 10}%`,
                        height: `${(y1 - y0) / 10}%`,
                        border: `${isSel ? 4 : strong ? 3 : 2}px ${status ? "solid" : "dashed"} ${color}`,
                        background: isSel ? "rgba(255,255,255,0.12)" : "transparent",
                        boxShadow: strong ? `0 0 0 1px rgba(0,0,0,0.35)` : undefined,
                        animationDelay: `${idx * 60}ms`,
                        zIndex: isSel ? 20 : strong ? 10 : 1,
                      }}
                    >
                      <span
                        className="absolute -left-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-br-md rounded-tl-md px-1 text-[11px] font-bold text-white"
                        style={{ background: status ? color : "rgba(0,0,0,0.6)" }}
                      >
                        {n}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2">
                  <button onClick={() => cameraInput.current?.click()} disabled={busy} className="rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white disabled:opacity-50">
                    New photo
                  </button>
                  <button onClick={() => uploadInput.current?.click()} disabled={busy} className="rounded-lg border border-line bg-white px-3.5 py-2 text-sm disabled:opacity-50">
                    Upload
                  </button>
                </div>
                {items.length > 0 && (
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-muted">
                    <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} className="accent-[var(--brand)]" />
                    Only show problems
                  </label>
                )}
              </div>
              {sample && (
                <p className="mt-2 text-xs text-muted">
                  Sample photo by{" "}
                  <a href={sample.sourceUrl} target="_blank" rel="noreferrer" className="underline">
                    {sample.credit}
                  </a>
                  , {sample.license}
                </p>
              )}
              {samples.length > 0 && (
                <div className="mt-4">
                  <p className="mb-2 text-xs text-muted">Sample scans:</p>
                  <SamplePicker samples={samples} onPick={loadSample} activeId={sample?.id} disabled={busy} />
                </div>
              )}
            </div>
          )}
          <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
          <input ref={uploadInput} type="file" accept="image/*" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
        </section>

        {/* Results */}
        <section aria-live="polite">
          {phase === "detecting" && <Status text="Finding every item in the bin…" />}
          {judging && <Status text={`Checking against ${city?.name ?? "city"} rules…`} />}
          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
          )}
          {cityError && city && !judging && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {cityError}
              <button onClick={() => void judge(city, items, scanToken.current)} className="ml-2 font-medium underline">
                Retry
              </button>
            </div>
          )}

          {phase === "done" && items.length === 0 && (
            <p className="rounded-lg border border-line bg-white px-4 py-3 text-sm text-muted">No items found. Try a photo looking straight down into the bin, in good light.</p>
          )}

          {current && city && items.length > 0 && (
            <>
              <div className="mb-4 rounded-2xl border border-line bg-white p-5">
                <div className="flex items-baseline gap-3">
                  <span className="text-5xl font-semibold tabular-nums" style={{ color: rate ? "var(--st-contaminant)" : "var(--st-ok)" }}>
                    {rate}%
                  </span>
                  <span className="text-sm text-muted">of items would contaminate this bin in {city.name}</span>
                </div>
                <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-line" role="img" aria-label="Item breakdown">
                  {(["contaminant", "fix", "unclear", "ok"] as Status[]).map((s) =>
                    counts[s] ? <div key={s} style={{ width: `${(counts[s] / items.length) * 100}%`, background: STATUS[s].color }} /> : null,
                  )}
                </div>
                <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {(["contaminant", "fix", "unclear", "ok"] as Status[]).map((s) => (
                    <li key={s} className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS[s].color }} />
                      <span className="tabular-nums font-medium">{counts[s]}</span>
                      <span className="text-muted">{STATUS[s].label.toLowerCase()}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <ol className="space-y-2">
                {rows.map(({ item, n, v }) => (
                  <ItemRow
                    key={item.id}
                    n={n}
                    item={item}
                    verdict={v}
                    city={city}
                    selected={selected === item.id}
                    onSelect={() => setSelected(selected === item.id ? null : item.id)}
                  />
                ))}
              </ol>

              <p className="mt-4 text-xs text-muted">
                Rules from{" "}
                <a href={city.sourceUrl} target="_blank" rel="noreferrer" className="underline">
                  {city.authority}
                </a>{" "}
                · {city.rules.length} rules, each quoted word-for-word from the guide · fetched {city.fetchedAt}
              </p>
            </>
          )}

          {phase === "idle" && !image && (
            <div className="rounded-2xl border border-line bg-white p-5 text-sm leading-relaxed text-muted">
              <p className="font-medium text-foreground">How it works</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>One photo of the open bin, not one item at a time.</li>
                <li>Every item is outlined, with its material and condition (greasy, cap on, bagged…).</li>
                <li>Each verdict cites the exact line from your city&apos;s official guide.</li>
              </ol>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function SamplePicker({ samples, onPick, activeId, disabled }: { samples: Sample[]; onPick: (s: Sample) => void; activeId?: string; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      {samples.map((s) => (
        <button
          key={s.id}
          onClick={() => onPick(s)}
          disabled={disabled}
          className={`flex items-center gap-2 rounded-lg border bg-white p-1.5 pr-3 text-left text-xs transition disabled:opacity-50 ${
            activeId === s.id ? "border-brand" : "border-line hover:border-brand/50"
          }`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- tiny static thumbnail */}
          <img src={s.image} alt="" className="h-10 w-10 rounded object-cover" />
          {s.title}
        </button>
      ))}
    </div>
  );
}

function Status({ text }: { text: string }) {
  return (
    <div className="mb-4 flex items-center gap-3 rounded-lg border border-line bg-white px-4 py-3 text-sm">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" />
      {text}
    </div>
  );
}

function ItemRow({
  n,
  item,
  verdict,
  city,
  selected,
  onSelect,
}: {
  n: number;
  item: DetectedItem;
  verdict?: Verdict;
  city: CityRules;
  selected: boolean;
  onSelect: () => void;
}) {
  const status = verdict?.status ?? "unclear";
  const meta = STATUS[status];
  const rules = (verdict?.ruleIds ?? []).map((id) => city.rules.find((r) => r.id === id)).filter(Boolean) as Rule[];
  const conditions = item.conditions.filter((c) => c !== "clean");

  return (
    <li
      className={`rounded-xl border bg-white transition ${selected ? "border-foreground/40 shadow-sm" : "border-line"}`}
      style={{ borderLeft: `4px solid ${meta.color}` }}
    >
      <button onClick={onSelect} className="flex w-full items-start gap-3 px-4 py-3 text-left">
        <span className="mt-0.5 flex h-6 min-w-6 items-center justify-center rounded-md text-xs font-bold text-white" style={{ background: meta.color }}>
          {n}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{item.label}</span>
            <span className="rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white" style={{ background: meta.color }}>
              {meta.label}
            </span>
          </span>
          {verdict && <span className="mt-1 block text-sm">{verdict.action}</span>}
          {conditions.length > 0 && (
            <span className="mt-1.5 flex flex-wrap gap-1">
              {conditions.map((c) => (
                <span key={c} className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[11px] text-muted">
                  {c.replace(/_/g, " ")}
                </span>
              ))}
            </span>
          )}
        </span>
      </button>
      {selected && verdict && (
        <div className="space-y-2 border-t border-line px-4 py-3 text-sm">
          <p>
            <span className="text-muted">Goes in: </span>
            <span className="font-medium">{verdict.destination}</span>
          </p>
          <p className="text-muted">{verdict.reason}</p>
          {rules.map((r) => (
            <blockquote key={r.id} className="border-l-2 border-brand/40 pl-3 text-[13px]">
              <span className="italic">&ldquo;{r.quote}&rdquo;</span>
              <a href={citeHref(city, r)} target="_blank" rel="noreferrer" className="mt-0.5 block text-xs text-brand underline">
                {city.authority}
                {r.page ? `, p. ${r.page}` : ""} ↗
              </a>
            </blockquote>
          ))}
          {rules.length === 0 && <p className="text-xs text-muted">No rule in this city&apos;s guide covers this item.</p>}
        </div>
      )}
    </li>
  );
}

function AddCity({ onAdded, onCancel }: { onAdded: (c: CityRules) => void; onCancel: () => void }) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await postJson<{ city: CityRules; dropped: number }>("/api/cities", { url, name: name || undefined });
      setDone(`Imported ${res.city.rules.length} rules from ${res.city.authority}${res.dropped ? ` (${res.dropped} dropped: quote not found in the guide)` : ""}.`);
      onAdded(res.city);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mb-5 rounded-2xl border border-line bg-white p-4">
      <p className="text-sm font-medium">Load any city&apos;s rules</p>
      <p className="mb-3 text-xs text-muted">Paste a link to your city&apos;s official recycling guide (PDF or web page). Every rule we keep is quoted word-for-word from it.</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          type="url"
          required
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://yourcity.gov/recycling-guide.pdf"
          className="min-w-0 flex-[3] rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-brand"
        />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="City name (optional)"
          className="min-w-0 flex-1 rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-brand"
        />
        <button disabled={busy} className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
          {busy ? "Reading guide…" : "Import"}
        </button>
        <button type="button" onClick={onCancel} className="px-2 text-sm text-muted">
          Cancel
        </button>
      </div>
      {busy && <p className="mt-2 text-xs text-muted">This reads the whole guide and can take up to a minute.</p>}
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      {done && <p className="mt-2 text-sm text-emerald-700">{done}</p>}
    </form>
  );
}
