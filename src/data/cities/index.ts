import type { CityRules } from "@/lib/types";
import newYork from "./new-york-city.json";
import sanFrancisco from "./san-francisco.json";
import toronto from "./toronto.json";

// Preloaded cities, generated from each city's official guide via POST /api/cities.
// Every rule's quote was verified word-for-word against the source at import time.
export const PRELOADED = [sanFrancisco, newYork, toronto] as CityRules[];
