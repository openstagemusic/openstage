import type { MetadataRoute } from "next";

import { cityPath } from "@/lib/cities/paths";
import { listCityDirectory } from "@/lib/cities/queries";
import { listArtists, listVenues } from "@/lib/directory/queries";
import { artistPath, eventPath, venuePath } from "@/lib/events/paths";
import { listEvents } from "@/lib/events/queries";
import { listPublishedHelpSlugs } from "@/lib/help/queries";
import type { Locale } from "@/lib/i18n/config";
import { getSiteFreshness, type SiteFreshness } from "@/lib/seo/freshness";
import { getSiteUrl } from "@/lib/seo/site";
import { listPublishedPlaylists } from "@/lib/spotify/queries";

/**
 * Mappa del sito per i motori di ricerca.
 *
 * Si costruisce dal database, a ogni richiesta: nulla da aggiornare a mano, e
 * nessun indirizzo che non esista davvero.
 *
 * Il middleware non tocca `sitemap.xml` (il matcher esclude i file `.xml`),
 * quindi l'indirizzo resta senza prefisso di lingua: dentro ci sono entrambe le
 * versioni (`/it/…` e `/en/…`), collegate fra loro da `alternates`.
 */

// Le pagine leggono il database: la mappa si genera a richiesta, non alla build.
export const dynamic = "force-dynamic";

/** Pagine pubbliche fisse. Le aree private (accesso, onboarding) non entrano. */
const STATIC_PATHS = [
  "/",
  "/mappa",
  "/artisti",
  "/locali",
  "/calls",
  "/citta",
  "/per-i-fan",
  "/per-gli-artisti",
  "/per-le-venue",
  "/about",
  "/contatti",
  "/aiuto",
  "/privacy",
  "/terms",
  "/cookies",
  "/notice-takedown",
];

const MAX_PER_SECTION = 500;

function entry(path: string, lastModified?: Date): MetadataRoute.Sitemap[number] {
  const url = (locale: Locale) => `${getSiteUrl()}/${locale}${path === "/" ? "" : path}`;

  return {
    url: url("it"),
    lastModified,
    changeFrequency: "daily",
    priority: path === "/" ? 1 : 0.7,
    alternates: {
      languages: { it: url("it"), en: url("en") },
    },
  };
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [artists, venues, events, cities, playlists, help, freshness] = await Promise.all([
    listArtists({ perPage: MAX_PER_SECTION }),
    listVenues({ perPage: MAX_PER_SECTION }),
    listEvents({ perPage: MAX_PER_SECTION }),
    listCityDirectory(),
    listPublishedPlaylists(),
    listPublishedHelpSlugs(),
    getSiteFreshness(),
  ]);

  return [
    ...STATIC_PATHS.map((path) => entry(path)),
    // La pagina playlist entra solo quando c’è almeno una playlist pubblicata.
    ...(playlists.length > 0 ? [entry("/playlists")] : []),
    ...artists.items.map((artist) => entry(artistPath(artist), modified(freshness, "artists", artist.slug))),
    ...venues.items.map((venue) => entry(venuePath(venue), modified(freshness, "venues", venue.slug))),
    // Le città sottili restano fuori: la pagina esiste, ma non chiediamo a
    // Google di indicizzarla finché non ha abbastanza serate.
    ...cities
      .filter((city) => city.indexable)
      // `nextEventAt` è la data della serata, non quella dell'ultima modifica:
      // il `lastmod` viene dall'`updated_at` della serata più recente in città.
      .map((city) => entry(cityPath(city.label), modified(freshness, "cities", city.key))),
    ...events.events.map((event) => entry(eventPath(event), modified(freshness, "events", event.slug))),
    // Le guide del centro assistenza sono contenuto pubblico: entrano nella mappa.
    ...help.map((article) =>
      entry(`/aiuto/${article.slug}`, article.updatedAt ? new Date(article.updatedAt) : undefined)
    ),
  ];
}

/** Data di modifica dalla mappa di freschezza; `undefined` se non c'è. */
function modified(
  freshness: SiteFreshness,
  kind: keyof SiteFreshness,
  key: string | null
): Date | undefined {
  if (!key) return undefined;
  const iso = freshness[kind][key];
  return iso ? new Date(iso) : undefined;
}
