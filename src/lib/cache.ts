import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Disk cache for model results. The free tier allows ~20 requests per model per
 * day, so the same photo or the same city check should never be paid for twice.
 * On Vercel only /tmp is writable, so the cache there lasts as long as the instance.
 */
const DIR = process.env.BINSPECTOR_CACHE_DIR || (process.env.VERCEL ? "/tmp/binspector-cache" : path.join(process.cwd(), ".cache"));

export const hashKey = (...parts: string[]) =>
  createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 32);

export async function cached<T>(namespace: string, key: string, compute: () => Promise<T>): Promise<T & { cached: boolean }> {
  const file = path.join(DIR, namespace, `${key}.json`);
  try {
    const hit = JSON.parse(await readFile(file, "utf8")) as T;
    return { ...hit, cached: true };
  } catch {
    /* miss */
  }
  const value = await compute();
  try {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(value));
  } catch (err) {
    console.warn("[cache] write failed:", (err as Error).message);
  }
  return { ...value, cached: false };
}
