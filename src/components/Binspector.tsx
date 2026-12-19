"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CityRules, DetectedItem, Rule, Sample, Status, Verdict } from "@/lib/types";
import { BinIcon, binFor, Cloud, ItemCrop, Logo, Wave } from "./ui";

const STORAGE_KEY = "binspector.cities.v1";

const STATUS: Record<Status, { label: string; color: string; ink: string; soft: string; order: number; verb: string }> = {
  contaminant: { label: "Contaminant", color: "var(--st-contaminant)", ink: "var(--st-contaminant-ink)", soft: "var(--st-contaminant-soft)", order: 0, verb: "Move it to" },
  fix: { label: "Needs a fix", color: "var(--st-fix)", ink: "var(--st-fix-ink)", soft: "var(--mustard-soft)", order: 1, verb: "Fix it, then" },
  unclear: { label: "Not covered", color: "var(--st-unclear)", ink: "var(--navy-2)", soft: "var(--st-unclear-soft)", order: 2, verb: "" },
  ok: { label: "OK", color: "var(--st-ok)", ink: "var(--st-ok)", soft: "var(--st-ok-soft)", order: 3, verb: "Keep it in" },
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
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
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
  const [dragging, setDragging] = useState(false);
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

  function resetScan() {
    setError(null);
    setItems([]);
    setVerdicts({});
    setPending([]);
    setCityErrors({});
    setSelected(null);
    setTiming({});
    setNatural(null);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    const token = ++scanToken.current;
    resetScan();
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
    resetScan();
    setSample(s);
    setImage(s.image);
    setItems(s.items);
    setVerdicts(s.verdicts);
    setTiming({ model: s.model, note: "sample scan, precomputed" });
    setPhase("done");
    const target = cities.find((c) => c.id === cityId);
    if (target && !s.verdicts[target.id]) void judge(target, s.items, scanToken.current);
  }

  function startOver() {
    scanToken.current++;
    resetScan();
    setSample(null);
    setImage(null);
    setPhase("idle");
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
        .sort((a, b) => STATUS[a.v?.status ?? "unclear"].order - STATUS[b.v?.status ?? "unclear"].order || a.n - b.n),
    [items, verdictById],
  );
  const visibleRows = onlyProblems ? rows.filter((r) => r.v?.status === "contaminant" || r.v?.status === "fix") : rows;

  const counts = useMemo(() => {
    const c: Record<Status, number> = { contaminant: 0, fix: 0, unclear: 0, ok: 0 };
    current?.forEach((v) => c[v.status]++);
    return c;
  }, [current]);
  const rate = items.length && current ? Math.round((counts.contaminant / items.length) * 100) : null;

  const busy = phase === "detecting";
  const judging = !!city && pending.includes(city.id);
  const cityError = city ? cityErrors[city.id] : undefined;
  const hasImage = !!image;

  const pickers = (
    <>
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={uploadInput} type="file" accept="image/*" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
    </>
  );

  return (
    <div className="flex min-h-full flex-col">
      {/* ---------- Green band ---------- */}
      <div className={`bs-band ${hasImage ? "short" : ""}`}>
        <Cloud style={{ top: 26, left: "48%" }} />
        <Cloud style={{ top: 70, right: "4%" }} w={56} />
        {!hasImage && <Cloud style={{ top: 330, left: "46%" }} w={58} />}
        {!hasImage && <Cloud style={{ top: 160, left: "2%" }} w={50} />}

        <div className="bs-wrap">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <button onClick={startOver} className="flex items-center gap-3 text-left" aria-label="Binspector, back to start">
              <Logo />
              <span>
                <span className="block text-[28px] font-extrabold leading-none tracking-tight">Binspector</span>
                <span className="mt-1 block text-[15px] text-white/90">Catch recycling contamination before pickup</span>
              </span>
            </button>
            {timing.model && (
              <p className="text-[13px] font-medium text-white/90">
                {timing.note ?? `Scanned in ${((timing.detect ?? 0) / 1000).toFixed(1)}s`}
                {timing.judge ? ` · rules ${(timing.judge / 1000).toFixed(1)}s` : ""} · {timing.model}
              </p>
            )}
          </header>

          <nav className="mt-5 flex flex-wrap items-center gap-2" aria-label="City rules">
            <span className="mr-1 text-[15px] font-medium text-white/90">City rules:</span>
            {cities.map((c) => {
              const isCustom = custom.some((x) => x.id === c.id);
              return (
                <span key={c.id} className="inline-flex items-center">
                  <button className="bs-city" aria-pressed={c.id === cityId} onClick={() => switchCity(c.id)}>
                    {c.name}
                    {verdicts[c.id] && c.id !== cityId && <span className="ml-1.5 font-bold text-[var(--green-deep)]">✓</span>}
                  </button>
                  {isCustom && (
                    <button onClick={() => removeCity(c.id)} className="ml-1 px-1 text-white/80 hover:text-white" aria-label={`Remove ${c.name}`}>
                      ×
                    </button>
                  )}
                </span>
              );
            })}
            <button className="bs-city-add" onClick={() => setShowAdd((s) => !s)}>
              + Add your city
            </button>
          </nav>

          {!hasImage && (
            <div className="mt-9 grid items-center gap-10 lg:grid-cols-[1.1fr_1fr]">
              <div>
                <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[var(--lime)]">One photo · whole bin · your city&apos;s rules</p>
                <h1 className="mt-4 text-[40px] font-extrabold leading-[1.04] tracking-tight sm:text-[58px]">
                  Scan the <span className="rounded-[10px] bg-[var(--lime)] px-2 text-[var(--navy)] [box-decoration-break:clone] [-webkit-box-decoration-break:clone]">whole bin</span> before it goes out
                </h1>
                <p className="mt-5 max-w-[540px] text-[18px] leading-relaxed text-white/95">
                  Open your recycling bin and take one photo from above. Binspector shows which items <b>don&apos;t belong</b> and where they go instead, using{" "}
                  <b>your city&apos;s official rules</b>.
                </p>
                <div className="mt-7 flex flex-wrap gap-3">
                  <button className="bs-btn-primary" onClick={() => cameraInput.current?.click()} disabled={!city}>
                    Take photo
                  </button>
                  <button className="bs-btn bs-btn-ghost" onClick={() => uploadInput.current?.click()} disabled={!city}>
                    Upload photo
                  </button>
                </div>
                {samples.length > 0 && (
                  <div className="mt-7">
                    <p className="text-[15px] font-medium text-white/90">No bin handy? Try a sample scan. It&apos;s instant and free.</p>
                    <div className="mt-2.5 flex flex-wrap gap-2.5">
                      {samples.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => loadSample(s)}
                          className="flex items-center gap-2.5 rounded-xl border border-white/35 bg-white/[0.18] py-1.5 pl-1.5 pr-3.5 text-left text-[14px] font-semibold text-white transition hover:bg-white/25"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- tiny static thumbnail */}
                          <img src={s.image} alt="" className="h-10 w-10 rounded-lg object-cover" />
                          {s.title}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <button
                onClick={() => uploadInput.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); void onFile(e.dataTransfer.files?.[0]); }}
                className="relative rounded-[24px] bg-white px-10 py-14 text-center text-[var(--navy)] transition"
                style={{ boxShadow: `0 0 0 8px ${dragging ? "rgba(255,255,255,.75)" : "rgba(214,236,138,.55)"}` }}
              >
                <i className="bs-corner tl" style={{ top: 18, left: 18, width: 46, height: 46, borderTopLeftRadius: 16 }} />
                <i className="bs-corner tr" style={{ top: 18, right: 18, width: 46, height: 46, borderTopRightRadius: 16 }} />
                <i className="bs-corner bl" style={{ bottom: 18, left: 18, width: 46, height: 46, borderBottomLeftRadius: 16 }} />
                <i className="bs-corner br" style={{ bottom: 18, right: 18, width: 46, height: 46, borderBottomRightRadius: 16 }} />
                <svg className="mx-auto" width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#0e3a5b" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 7h1a2 2 0 0 0 2-2 1 1 0 0 1 1-1h6a1 1 0 0 1 1 1 2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2" />
                  <circle cx="12" cy="13" r="3.5" />
                </svg>
                <span className="mt-4 block text-[24px] font-bold">Drop a photo here</span>
                <span className="mt-2 block text-[16px] text-[var(--navy-2)]">Shoot straight down into the bin, in good light.</span>
              </button>
            </div>
          )}
        </div>
        <Wave />
      </div>

      {/* ---------- Content ---------- */}
      <main className="bs-wrap w-full flex-1 pb-16">
        {showAdd && <AddCity onAdded={addCity} onCancel={() => setShowAdd(false)} />}

        {!city && !showAdd && (
          <p className="bs-card mt-4 px-5 py-4 text-[16px] text-[var(--navy-2)]">Add a city first: paste a link to its official recycling guide.</p>
        )}

        {!hasImage ? (
          <HowItWorks />
        ) : (
          <div className="mt-2 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
            {/* Photo */}
            <section className="lg:sticky lg:top-4 lg:self-start">
              <div className="bs-card p-5">
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element -- local data URL or sample */}
                  <img
                    src={image!}
                    alt={sample ? sample.title : "Your recycling bin"}
                    className="block w-full select-none rounded-xl"
                    onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                  />
                  <i className="bs-corner tl" style={{ top: -8, left: -8, width: 30, height: 30, borderTopLeftRadius: 14 }} />
                  <i className="bs-corner tr" style={{ top: -8, right: -8, width: 30, height: 30, borderTopRightRadius: 14 }} />
                  <i className="bs-corner bl" style={{ bottom: -8, left: -8, width: 30, height: 30, borderBottomLeftRadius: 14 }} />
                  <i className="bs-corner br" style={{ bottom: -8, right: -8, width: 30, height: 30, borderBottomRightRadius: 14 }} />
                  {busy && (
                    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl bg-[rgba(79,191,63,0.12)]">
                      <div className="scan-line absolute left-0 right-0 h-1 bg-[var(--lime)] shadow-[0_0_14px_4px_rgba(214,236,138,0.8)]" />
                    </div>
                  )}
                  {rows.map(({ item, n, v }, idx) => {
                    const status = v?.status;
                    if (onlyProblems && status !== "contaminant" && status !== "fix") return null;
                    const color = status ? STATUS[status].color : "#ffffff";
                    const [y0, x0, y1, x1] = item.box;
                    const isSel = selected === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => setSelected(isSel ? null : item.id)}
                        onMouseEnter={() => setSelected(item.id)}
                        aria-label={`${n}. ${item.label}`}
                        className="box-in absolute rounded-lg"
                        style={{
                          top: `${y0 / 10}%`,
                          left: `${x0 / 10}%`,
                          width: `${(x1 - x0) / 10}%`,
                          height: `${(y1 - y0) / 10}%`,
                          border: `${isSel ? 5 : status === "contaminant" ? 4 : 3}px ${status ? "solid" : "dashed"} ${color}`,
                          boxShadow: "0 0 0 1px rgba(0,0,0,.3)",
                          background: isSel ? "rgba(255,255,255,0.15)" : "transparent",
                          animationDelay: `${idx * 60}ms`,
                          zIndex: isSel ? 20 : status === "contaminant" ? 10 : 1,
                        }}
                      >
                        <span
                          className="absolute flex h-7 w-7 items-center justify-center rounded-full text-[14px] font-bold"
                          style={{ top: -14, left: -14, background: status ? color : "rgba(14,58,91,.8)", color: status === "fix" ? "var(--navy)" : "#fff", boxShadow: "0 0 0 2px #fff" }}
                        >
                          {n}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex gap-2.5">
                    <button className="bs-btn-primary" onClick={() => cameraInput.current?.click()} disabled={busy}>
                      New photo
                    </button>
                    <button className="bs-btn" onClick={() => uploadInput.current?.click()} disabled={busy}>
                      Upload
                    </button>
                  </div>
                  {items.length > 0 && (
                    <label className="flex cursor-pointer items-center gap-2.5 text-[15px] font-medium text-[var(--navy-2)]">
                      <input type="checkbox" className="peer sr-only" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
                      <span className="relative h-6 w-[42px] rounded-full bg-[#cfd8cb] transition peer-checked:bg-[var(--green)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--navy)] after:absolute after:left-[3px] after:top-[3px] after:h-[18px] after:w-[18px] after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-[18px]" />
                      Only show problems
                    </label>
                  )}
                </div>
                {sample && (
                  <p className="mt-3.5 text-[13px] text-[var(--navy-3)]">
                    Sample photo by{" "}
                    <a href={sample.sourceUrl} target="_blank" rel="noreferrer" className="underline">
                      {sample.credit}
                    </a>
                    , {sample.license}
                  </p>
                )}
                {samples.length > 0 && (
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-4">
                    <span className="mr-1 text-[14px] text-[var(--navy-3)]">Samples:</span>
                    {samples.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => loadSample(s)}
                        disabled={busy}
                        className={`flex items-center gap-2 rounded-xl border-2 bg-white py-1 pl-1 pr-3 text-[13px] font-semibold transition disabled:opacity-50 ${
                          sample?.id === s.id ? "border-[var(--green)]" : "border-[var(--line)] hover:border-[#c5d3c0]"
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static thumbnail */}
                        <img src={s.image} alt="" className="h-8 w-8 rounded-lg object-cover" />
                        {s.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Results */}
            <section aria-live="polite">
              {busy && <StatusLine text="Finding every item in the bin…" />}
              {judging && <StatusLine text={`Checking against ${city?.name ?? "city"} rules…`} />}
              {error && <ErrorLine text={error} />}
              {cityError && city && !judging && <ErrorLine text={cityError} onRetry={() => void judge(city, items, scanToken.current)} />}

              {phase === "done" && items.length === 0 && (
                <p className="bs-card px-5 py-4 text-[16px] text-[var(--navy-2)]">No items found. Try a photo looking straight down into the bin, in good light.</p>
              )}

              {current && city && items.length > 0 && (
                <>
                  <div className="bs-card px-6 py-6">
                    <div className="flex items-center gap-5">
                      <p className="text-[84px] font-extrabold leading-[0.9] tracking-[-0.04em] sm:text-[96px]" style={{ color: rate ? "var(--st-contaminant)" : "var(--st-ok)" }}>
                        {rate}
                        <span className="align-top text-[40px]">%</span>
                      </p>
                      <p className="text-[18px] leading-snug text-[var(--navy-2)] sm:text-[19px]">
                        of items would contaminate this bin in {city.name}.
                        {counts.fix > 0 && (
                          <>
                            {" "}
                            <b className="text-[var(--navy)]">{counts.fix} more</b> need{counts.fix === 1 ? "s" : ""} a quick fix.
                          </>
                        )}
                      </p>
                    </div>
                    <div className="mt-5 flex h-3 gap-[3px] overflow-hidden rounded-md bg-[var(--mint)]" role="img" aria-label="Item breakdown">
                      {(["contaminant", "fix", "unclear", "ok"] as Status[]).map((s) =>
                        counts[s] ? <i key={s} style={{ width: `${(counts[s] / items.length) * 100}%`, background: STATUS[s].color }} /> : null,
                      )}
                    </div>
                    <ul className="mt-3.5 flex flex-wrap gap-x-5 gap-y-2 text-[15px] font-medium text-[var(--navy-2)]">
                      {(["contaminant", "fix", "unclear", "ok"] as Status[]).map((s) => (
                        <li key={s} className="flex items-center gap-2">
                          <i className="inline-block h-3 w-3 rounded-full" style={{ background: STATUS[s].color }} />
                          <b className="text-[var(--navy)]">{counts[s]}</b>
                          {s === "contaminant" ? (counts[s] === 1 ? "contaminant" : "contaminants") : s === "fix" ? "need a fix" : STATUS[s].label === "OK" ? "OK" : "not covered"}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <ol className="mt-3.5 grid gap-3">
                    {visibleRows.map(({ item, n, v }) => (
                      <ItemCard
                        key={item.id}
                        n={n}
                        item={item}
                        verdict={v}
                        city={city}
                        image={image!}
                        natural={natural}
                        selected={selected === item.id}
                        onHover={() => setSelected(item.id)}
                      />
                    ))}
                  </ol>
                  {visibleRows.length === 0 && (
                    <p className="bs-card mt-3.5 px-5 py-4 text-[16px] text-[var(--navy-2)]">Nothing to fix in this bin under {city.name} rules.</p>
                  )}

                  <p className="mt-4 text-[14px] leading-relaxed text-[var(--navy-3)]">
                    Rules from{" "}
                    <a href={city.sourceUrl} target="_blank" rel="noreferrer" className="underline">
                      {city.authority}
                    </a>{" "}
                    · {city.rules.length} rules, each quoted word for word from the guide · fetched {city.fetchedAt}
                  </p>
                </>
              )}
            </section>
          </div>
        )}
        {pickers}
      </main>
    </div>
  );
}

function HowItWorks() {
  const steps = [
    ["One photo of the open bin", "Not one item at a time. Contamination happens in the bin."],
    ["Every item outlined", "What it's made of and its condition: greasy, cap on, bagged, food left inside."],
    ["Your city's rules, quoted", "Each answer shows the exact line from the official guide it's based on."],
  ];
  return (
    <section className="pt-2">
      <h2 className="text-center text-[28px] font-extrabold uppercase tracking-[0.02em]">How it works</h2>
      <p className="mt-2 text-center text-[17px] text-[var(--navy-2)]">Three steps, one photo.</p>
      <div className="mt-6 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1.1fr]">
        {steps.map(([title, body], i) => (
          <div key={title} className="rounded-[18px] bg-[var(--mint)] p-5">
            <span className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-[var(--green)] text-[17px] font-bold text-white">{i + 1}</span>
            <h3 className="mt-3.5 text-[18px] font-bold leading-snug">{title}</h3>
            <p className="mt-1.5 text-[16px] leading-relaxed text-[var(--navy-2)]">{body}</p>
          </div>
        ))}
        <div className="rounded-[18px] bg-[var(--mustard-soft)] p-5">
          <h3 className="text-[18px] font-bold leading-snug">Rules differ by city</h3>
          <p className="mt-2 text-[16px] leading-relaxed text-[var(--navy-2)]">
            Plastic bags are <b className="text-[var(--navy)]">accepted in Toronto</b> but <b className="text-[var(--navy)]">banned in New York</b>. Switch cities to see the difference.
          </p>
        </div>
      </div>
    </section>
  );
}

function StatusLine({ text }: { text: string }) {
  return (
    <div className="bs-card mb-3.5 flex items-center gap-3 px-5 py-4 text-[16px] font-medium">
      <span className="h-5 w-5 animate-spin rounded-full border-[3px] border-[var(--green)] border-t-transparent" />
      {text}
    </div>
  );
}

function ErrorLine({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="mb-3.5 rounded-[18px] border border-[#f5c2bb] bg-[var(--st-contaminant-soft)] px-5 py-4 text-[16px] text-[var(--st-contaminant-ink)]">
      {text}
      {onRetry && (
        <button onClick={onRetry} className="ml-2 font-semibold underline">
          Retry
        </button>
      )}
    </div>
  );
}

function ItemCard({
  n,
  item,
  verdict,
  city,
  image,
  natural,
  selected,
  onHover,
}: {
  n: number;
  item: DetectedItem;
  verdict?: Verdict;
  city: CityRules;
  image: string;
  natural: { w: number; h: number } | null;
  selected: boolean;
  onHover: () => void;
}) {
  const [open, setOpen] = useState(false);
  const status = verdict?.status ?? "unclear";
  const meta = STATUS[status];
  const bin = status === "unclear" ? null : binFor(verdict?.destination, city);
  const rules = (verdict?.ruleIds ?? []).map((id) => city.rules.find((r) => r.id === id)).filter(Boolean) as Rule[];

  return (
    <li
      onMouseEnter={onHover}
      className="bs-card px-5 py-4 transition sm:px-[18px]"
      style={{ borderColor: selected ? "var(--navy-3)" : undefined }}
    >
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="bs-tag" style={{ color: meta.ink }}>
          <i style={{ background: meta.color }} />
          {meta.label}
        </span>
        <span className="text-[14px] text-[var(--navy-3)]">· {item.label}</span>
      </p>
      <p className="mt-1.5 text-[20px] font-extrabold leading-snug tracking-[-0.01em] sm:text-[21px]">{verdict?.action || item.label}</p>

      <div className="mt-3.5 flex items-center rounded-[14px] bg-[var(--mint)] px-3.5 py-3">
        <div className="relative">
          <ItemCrop src={image} box={item.box} natural={natural} ring={meta.color} size={92} />
          <span
            className="absolute -left-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full text-[14px] font-bold"
            style={{ background: meta.color, color: status === "fix" ? "var(--navy)" : "#fff", boxShadow: "0 0 0 2px #fff" }}
          >
            {n}
          </span>
        </div>

        {bin ? (
          <>
            <div className="flex flex-1 flex-col items-center gap-1.5 px-3 text-center text-[12px] font-semibold text-[var(--navy-3)]">
              {meta.verb}
              <svg viewBox="0 0 100 14" preserveAspectRatio="none" className="h-3.5 w-full" aria-hidden="true">
                <path d="M2 7H90" stroke={bin.hex} strokeWidth="3" strokeDasharray="6 5" fill="none" />
                <path d="M88 1l10 6-10 6z" fill={bin.hex} />
              </svg>
            </div>
            <div className="w-[92px] text-center" style={{ color: bin.hex }}>
              <span className="flex justify-center">
                <BinIcon color={bin.hex} size={52} />
              </span>
              <p className="mt-1 text-[12px] font-extrabold uppercase leading-tight tracking-[0.03em]">{bin.label}</p>
            </div>
          </>
        ) : (
          <p className="flex-1 px-4 text-[15px] leading-snug text-[var(--navy-2)]">
            {status === "unclear" ? `${city.name}'s guide doesn't cover this item. Check with your city before putting it in.` : verdict?.destination}
          </p>
        )}
      </div>

      <div className="mt-2.5 flex items-start justify-between gap-4">
        <p className="text-[15px] leading-snug text-[var(--navy-3)]">{verdict?.reason}</p>
        {rules.length > 0 && (
          <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="shrink-0 whitespace-nowrap text-[14px] font-semibold text-[var(--green-deep)]">
            Why? {open ? "▾" : "›"}
          </button>
        )}
      </div>
      {open && (
        <div className="mt-2.5 grid gap-2">
          {rules.map((r) => (
            <blockquote key={r.id} className="rounded-xl bg-[var(--mint)] px-4 py-3">
              <q className="text-[15px] italic leading-relaxed">{r.quote}</q>
              <a href={citeHref(city, r)} target="_blank" rel="noreferrer" className="mt-1.5 block text-[14px] font-semibold text-[var(--green-deep)] underline underline-offset-[3px]">
                {city.authority}
                {r.page ? `, page ${r.page}` : ""}
              </a>
            </blockquote>
          ))}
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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await postJson<{ city: CityRules; dropped: number }>("/api/cities", { url, name: name || undefined });
      onAdded(res.city);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="bs-card mb-6 mt-2 p-5">
      <p className="text-[19px] font-bold">Load any city&apos;s rules</p>
      <p className="mt-1 text-[15px] text-[var(--navy-2)]">Paste a link to your city&apos;s official recycling guide (PDF or web page). Every rule we keep is quoted word for word from it.</p>
      <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
        <input
          type="url"
          required
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://yourcity.gov/recycling-guide.pdf"
          className="min-w-0 flex-[3] rounded-xl border-2 border-[var(--line)] px-3.5 py-3 text-[15px] outline-none focus:border-[var(--green)]"
        />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="City name (optional)"
          className="min-w-0 flex-1 rounded-xl border-2 border-[var(--line)] px-3.5 py-3 text-[15px] outline-none focus:border-[var(--green)]"
        />
        <button className="bs-btn-primary" disabled={busy}>
          {busy ? "Reading guide…" : "Import"}
        </button>
        <button type="button" className="bs-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {busy && <p className="mt-2.5 text-[14px] text-[var(--navy-3)]">This reads the whole guide and can take up to a minute.</p>}
      {error && <p className="mt-2.5 text-[15px] text-[var(--st-contaminant-ink)]">{error}</p>}
    </form>
  );
}
