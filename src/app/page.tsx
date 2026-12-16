import Binspector from "@/components/Binspector";
import { PRELOADED } from "@/data/cities";
import samples from "@/data/samples.json";
import type { Sample } from "@/lib/types";

export default function Home() {
  return <Binspector preloaded={PRELOADED} samples={samples as unknown as Sample[]} />;
}
