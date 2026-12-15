import { unstable_cache } from "next/cache";

import { createPublicClient } from "@/lib/supabase/public";

/**
 * Date di ultima modifica vere, per il `<lastmod>` della sitemap.
 *
 * Perché non usare la data della serata: `<lastmod>` non significa "quando
 * succede", significa "quando la pagina è cambiata l'ultima volta". Mettere una
 * data futura (una serata di dicembre) è il modo più rapido per far ignorare il
 * campo a Google.
 *
 * Qui si legge `updated_at` da database, si tiene il valore più recente per
 * città e si scarta tutto ciò che sta nel futuro (orologi diversi fra i server).
 */

export type SiteFreshness = {
  /** `slug` dell'evento → ISO di `updated_at`. */
  events: Record<string, string>;
  artists: Record<string, string>;
  venues: Record<string, string>;
  /** `city_key` → ISO della serata aggiornata più di recente in quella città. */
  cities: Record<string, string>;
};

/** Non più recente di adesso: un `lastmod` nel futuro viene scartato da Google. */
function clamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return null;
  return new Date(Math.min(time, Date.now())).toISOString();
}

/** Tiene la data più recente fra quella già vista e quella nuova. */
function keepLatest(map: Record<string, string>, key: string | null, iso: string | null): void {
  if (!key || !iso) return;
  const current = map[key];
  if (!current || new Date(iso).getTime() > new Date(current).getTime()) {
    map[key] = iso;
  }
}

type TimedRow = { slug: string | null; updated_at: string | null };
type EventTimedRow = TimedRow & { city_key: string | null };

async function readFreshness(): Promise<SiteFreshness> {
  const supabase = createPublicClient();
  const now = new Date().toISOString();

  const [events, artists, venues] = await Promise.all([
    supabase
      .from("events")
      .select("slug, city_key, updated_at")
      .eq("status", "published")
      .gte("starts_at", now)
      .order("starts_at", { ascending: true })
      .limit(2000),
    supabase.from("artists").select("slug, updated_at").limit(2000),
    supabase.from("venues").select("slug, updated_at").limit(2000),
  ]);

  if (events.error) console.error("[seo] freshness events:", events.error.message);
  if (artists.error) console.error("[seo] freshness artists:", artists.error.message);
  if (venues.error) console.error("[seo] freshness venues:", venues.error.message);

  const out: SiteFreshness = { events: {}, artists: {}, venues: {}, cities: {} };

  for (const row of (events.data ?? []) as EventTimedRow[]) {
    const iso = clamp(row.updated_at);
    keepLatest(out.events, row.slug, iso);
    keepLatest(out.cities, row.city_key, iso);
  }

  for (const row of (artists.data ?? []) as TimedRow[]) {
    keepLatest(out.artists, row.slug, clamp(row.updated_at));
  }

  for (const row of (venues.data ?? []) as TimedRow[]) {
    keepLatest(out.venues, row.slug, clamp(row.updated_at));
  }

  return out;
}

/**
 * Le date per la sitemap, in cache: cambiano quando cambia un contenuto, non a
 * ogni richiesta. Il `lastmod` resta comunque corretto entro dieci minuti.
 */
export const getSiteFreshness = unstable_cache(readFreshness, ["seo:freshness"], {
  revalidate: 600,
  tags: ["events", "directory"],
});
