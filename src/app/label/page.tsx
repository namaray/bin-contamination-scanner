import { notFound } from "next/navigation";
import Labeler from "@/components/Labeler";
import { PRELOADED } from "@/data/cities";
import { evalEnabled } from "@/lib/evalFiles";

export const metadata = { title: "Binspector: label test photos" };

export default function LabelPage() {
  if (!evalEnabled()) notFound();
  return <Labeler cities={PRELOADED.map((c) => ({ id: c.id, name: c.name }))} />;
}
