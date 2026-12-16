import "server-only";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { EvalLabel } from "./types";

export const EVAL_DIR = path.join(process.cwd(), "eval");
const IMAGES = path.join(EVAL_DIR, "images");
const LABELS = path.join(EVAL_DIR, "labels");

export const evalEnabled = () => process.env.NODE_ENV !== "production";

const IMAGE_RE = /\.(jpe?g|png|webp)$/i;

export async function listImages(): Promise<string[]> {
  const files = await readdir(IMAGES).catch(() => []);
  return files.filter((f) => IMAGE_RE.test(f)).sort();
}

/** Resolves a name only if it is one of the listed images (no path tricks). */
export async function imagePath(name: string): Promise<string | null> {
  return (await listImages()).includes(name) ? path.join(IMAGES, name) : null;
}

const labelFile = (image: string) => path.join(LABELS, `${image.replace(IMAGE_RE, "")}.json`);

export async function readLabel(image: string): Promise<EvalLabel | null> {
  try {
    return JSON.parse(await readFile(labelFile(image), "utf8")) as EvalLabel;
  } catch {
    return null;
  }
}

export async function writeLabel(label: EvalLabel) {
  await writeFile(labelFile(label.image), JSON.stringify(label, null, 1) + "\n");
}
