import { unstable_cache } from "next/cache";
import { cache } from "react";

import { cityKey } from "@/lib/geo/city";
import { createPublicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";

import { eventIsPast } from "./format";
import { eventPath } from "./paths";
import { calendarDate } from "./timezone";
import type { EventKind, LineupArtist, LocationPrecision, PublicEvent } from "./types";

/**
 * Lettura degli eventi pubblici.
 *
 * La visibilità è decisa dal database (`events_select_public`: al pubblico gli
 * eventi `published`, e gli `cancelled` che restano leggibili solo per la loro
 * pagina). Gli **elenchi** di qui — ricerca, mappa, Home, schede di artisti e
 * locali — leggono volutamente solo `published`: un annullato non è più una
 * destinazione. La pagina dell'evento (`getEventById`/`getEventBySlug`) non
 * filtra, e per questo può mostrarlo con l'etichetta "Annullato".
 */

export const EVENT_SELECT = [
  "id",
  "slug",
  "title",
  "description",
  "starts_at",
  "ends_at",
  "timezone",
  "city",
  "country",
  "latitude",
  "longitude",
  "location_precision",
  "area_radius_m",
  "genre",
  "kind",
  "is_free",
  "ticket_url",
  "price_text",
  "venue_name",
  "cover_image_url",
  "is_featured",
  "directions_text",
  // Stato e annullamento servono alla **pagina** dell'evento (che resta viva
  // anche per un annullato) e ai Preferiti, che lo mostrano marcato. Gli elenchi
  // pubblici non li mostrano: leggono solo `published`.
  "status",
  "cancelled_at",
  "cancel_reason",
  "merged_into",
  "artists ( id, slug, name, city, profile_id )",
  "event_artists ( position, artist_id, artist_name, artists ( id, slug, name, city, profile_id ) )",
  "venues ( id, slug, name, city, address, website, profile_id )",
].join(", ");

type Embedded<T> = T | T[] | null;

type ArtistRow = {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  /** Chi amministra la scheda: serve a dire se è ancora "non reclamata". */
  profile_id: string | null;
};
type VenueRow = {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  address: string | null;
  website: string | null;
  profile_id: string | null;
};

type LineupRow = {
  position: number;
  artist_id: string | null;
  artist_name: string | null;
  artists: Embedded<ArtistRow>;
};

export type EventRow = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string | null;
  timezone: string | null;
  city: string | null;
  /** Paese ISO della serata (default IT). */
  country: string;
  latitude: number | null;
  longitude: number | null;
  location_precision: LocationPrecision | null;
  area_radius_m: number | null;
  genre: string | null;
  kind: EventKind | null;
  is_free: boolean | null;
  ticket_url: string | null;
  price_text: string | null;
  venue_name: string | null;
  cover_image_url: string | null;
  is_featured: boolean | null;
  /**
   * «Come arrivare». Facoltativo come `status`: la ricerca (`search_events`)
   * restituisce solo le colonne che le servono.
   */
  directions_text?: string | null;
  /**
   * Lo stato della riga.
   *
   * Facoltativo perché la ricerca (`search_events`) legge **solo** i pubblicati e
   * non restituisce questa colonna: lì vale il valore di partenza.
   */
  status?: "draft" | "published" | "cancelled" | null;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  /** Se valorizzata, questa scheda è un doppione unito a un'altra. */
  merged_into?: string | null;
  artists: Embedded<ArtistRow>;
  event_artists: Embedded<LineupRow> | null;
  venues: Embedded<VenueRow>;
};

function first<T>(value: Embedded<T>): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export function toPublicEvent(row: EventRow): PublicEvent {
  const artist = first(row.artists);
  const venue = first(row.venues);

  // La lineup è la verità; `artist_id` resta come principale. Se la tabella non
  // ha righe (evento vecchio, o creato prima di questa funzione), la lineup è
  // l'artista principale: mai una lista vuota con un artista collegato.
  const lineupRows = Array.isArray(row.event_artists)
    ? [...row.event_artists].sort((a, b) => a.position - b.position)
    : row.event_artists
      ? [row.event_artists]
      : [];

  const lineup: LineupArtist[] = [];
  const seen = new Set<string>();

  for (const item of lineupRows) {
    const linked = first(item.artists);
    const key = linked?.id ?? `name:${(item.artist_name ?? "").trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lineup.push({
      id: linked?.id ?? null,
      slug: linked?.slug ?? null,
      name: linked?.name ?? item.artist_name ?? "",
      city: linked?.city ?? null,
      freeText: !linked,
    });
  }

  if (lineup.length === 0 && artist) {
    lineup.push({
      id: artist.id,
      slug: artist.slug,
      name: artist.name,
      city: artist.city,
      freeText: false,
    });
  }

  // Se il nome scritto a mano ripete l'artista principale, si tiene la scheda:
  // «Musa · Musa» sulla pagina non serve a nessuno.
  const mainName = artist?.name.trim().toLowerCase() ?? null;
  const deduped = mainName
    ? lineup.filter(
        (item) => !(item.freeText && item.name.trim().toLowerCase() === mainName)
      )
    : lineup;

  // "Non reclamato" non è un campo salvato: è un fatto delle schede collegate.
  // L'evento l'ha messo OpenStage se **almeno una** delle due esiste e
  // **nessuna** è stata reclamata. Senza artista né locale non c'è nessuna
  // scheda da reclamare, quindi la nota non ha senso e non compare.
  const hasPage = artist !== null || venue !== null;
  const isUnclaimed = hasPage && !artist?.profile_id && !venue?.profile_id;

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    timezone: row.timezone ?? "Europe/Rome",
    city: row.city ?? venue?.city ?? artist?.city ?? null,
    country: row.country ?? "IT",
    latitude: row.latitude,
    longitude: row.longitude,
    locationPrecision: row.location_precision ?? "exact",
    areaRadiusM: row.area_radius_m,
    genre: row.genre,
    kind: row.kind ?? "concert",
    isFree: row.is_free ?? false,
    ticketUrl: row.ticket_url,
    priceText: row.price_text,
    venueName: row.venue_name,
    directionsText: row.directions_text ?? null,
    coverImageUrl: row.cover_image_url,
    isFeatured: row.is_featured ?? false,
    isUnclaimed,
    status: row.status ?? "published",
    cancelledAt: row.cancelled_at ?? null,
    cancelReason: row.cancel_reason ?? null,
    mergedInto: row.merged_into ?? null,
    artist: artist
      ? { id: artist.id, slug: artist.slug, name: artist.name, city: artist.city }
      : null,
    lineup: deduped,
    venue: venue
      ? {
          id: venue.id,
          slug: venue.slug,
          name: venue.name,
          city: venue.city,
          address: venue.address,
          website: venue.website,
        }
      : null,
  };
}

export type EventFilters = {
  /** Ricerca libera: titolo, città, genere, artista, locale. */
  query?: string | null;
  /** Inizio finestra temporale (ISO). Default: adesso. */
  from?: string | null;
  /** Fine finestra temporale (ISO). */
  to?: string | null;
  genre?: string | null;
  kind?: EventKind | null;
  freeOnly?: boolean;
  /** Centro del filtro per raggio. */
  center?: { latitude: number; longitude: number } | null;
  radiusKm?: number | null;
};

export type EventListResult = {
  events: PublicEvent[];
  total: number;
};

export type ListEventsOptions = {
  filters?: EventFilters;
  page?: number;
  perPage?: number;
  /** Solo eventi con coordinate reali (per la mappa). */
  onlyLocated?: boolean;
};

/**
 * Eventi pubblici futuri, ordinati per data, con paginazione.
 *
 * Ricerca, filtri e raggio si risolvono nel database (`search_events`): lista e
 * mappa vedono così **lo stesso** insieme, e la paginazione resta corretta anche
 * con il filtro per distanza (che altrimenti andrebbe applicato dopo il taglio).
 */
export const listEvents = unstable_cache(
  async ({
    filters = {},
    page = 1,
    perPage = 12,
    onlyLocated = false,
  }: ListEventsOptions = {}): Promise<EventListResult> => {
    const supabase = createPublicClient();
    const offset = Math.max(0, (page - 1) * perPage);

    const { data, error } = await supabase.rpc("search_events", {
      p_query: filters.query ?? null,
      p_from: filters.from ?? new Date().toISOString(),
      p_to: filters.to ?? null,
      p_genre: filters.genre ?? null,
      p_kind: filters.kind ?? null,
      p_free_only: filters.freeOnly ?? false,
      p_lat: filters.center?.latitude ?? null,
      p_lng: filters.center?.longitude ?? null,
      p_radius_km: filters.radiusKm ?? null,
      p_only_located: onlyLocated,
      p_limit: perPage,
      p_offset: offset,
    });

    if (error) {
      console.error("[events] listEvents:", error.message);
      return { events: [], total: 0 };
    }

    const rows = (data ?? []) as unknown as Array<EventRow & { total_count: number }>;

    return {
      events: rows.map(toPublicEvent),
      // Il totale viaggia con ogni riga (`count(*) over ()`).
      total: rows[0]?.total_count ?? 0,
    };
  },
  ["events:list"],
  { revalidate: 60, tags: ["events"] }
);

/** Eventi da mostrare come pin sulla mappa: solo quelli con coordinate. */
export async function listMapEvents(
  filters: EventFilters = {},
  limit = 400
): Promise<PublicEvent[]> {
  const { events } = await listEvents({
    filters,
    page: 1,
    perPage: limit,
    onlyLocated: true,
  });
  return events;
}

/**
 * Eventi in evidenza (massimo 3 slot nella Home).
 *
 * `featured_until` è una scadenza vera: un evento in vetrina smette di esserlo
 * da solo quando la data passa, senza che nessuno debba ricordarsene.
 */
export const listFeaturedEvents = unstable_cache(
  async (limit = 3): Promise<PublicEvent[]> => {
    const supabase = createPublicClient();
    const now = new Date().toISOString();

    const { data, error } = await supabase
      .from("events")
      .select(EVENT_SELECT)
      .eq("status", "published")
      .eq("is_featured", true)
      .gte("starts_at", now)
      .or(`featured_until.is.null,featured_until.gt.${now}`)
      .order("starts_at", { ascending: true })
      .limit(limit);

    if (error) {
      console.error("[events] listFeaturedEvents:", error.message);
      return [];
    }

    return (data as unknown as EventRow[]).map(toPublicEvent);
  },
  ["events:featured"],
  { revalidate: 60, tags: ["events"] }
);

/** Singolo evento pubblico. `null` quando non esiste o non è visibile. */
export const getEventById = cache(async (id: string): Promise<PublicEvent | null> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error || !data) {
    if (error) console.error("[events] getEventById:", error.message);
    return null;
  }

  return toPublicEvent(data as unknown as EventRow);
});

/** Singolo evento pubblico a partire dall'indirizzo leggibile (`slug`). */
export const getEventBySlug = cache(async (slug: string): Promise<PublicEvent | null> => {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("slug", slug)
    .maybeSingle();

  if (error || !data) {
    if (error) console.error("[events] getEventBySlug:", error.message);
    return null;
  }

  return toPublicEvent(data as unknown as EventRow);
});

/**
 * Prossimi eventi di un artista o in un locale (schede pubbliche).
 *
 * Gli eventi passati non si nascondono per censura: semplicemente non fanno
 * parte di "cosa succede adesso", quindi la scheda mostra il futuro.
 */
async function listUpcomingBy(
  column: "artist_id" | "venue_id",
  id: string,
  limit: number
): Promise<PublicEvent[]> {
  const supabase = createPublicClient();

  const { data, error } = await supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("status", "published")
    .eq(column, id)
    .gte("starts_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(limit);

  if (error) {
    console.error("[events] listUpcomingBy:", error.message);
    return [];
  }

  return (data as unknown as EventRow[]).map(toPublicEvent);
}

/**
 * Gli eventi in cui l'artista compare, anche quando non è il principale.
 *
 * La lineup è la verità, ma `events.artist_id` resta per compatibilità: si
 * leggono entrambe e si uniscono. Se un giorno il backfill non basterà più,
 * questa funzione continua a funzionare.
 */
export const listLineupEventIds = unstable_cache(
  async (artistId: string): Promise<string[]> => {
    const supabase = createPublicClient();
    const { data, error } = await supabase
      .from("event_artists")
      .select("event_id")
      .eq("artist_id", artistId);

    if (error) {
      console.error("[events] listLineupEventIds:", error.message);
      return [];
    }

    return (data as { event_id: string }[] | null)?.map((row) => row.event_id) ?? [];
  },
  ["events:lineup-ids"],
  { revalidate: 60, tags: ["events"] }
);

function artistFilter(artistId: string, ids: string[]): string {
  return ids.length > 0
    ? `artist_id.eq.${artistId},id.in.(${ids.join(",")})`
    : `artist_id.eq.${artistId}`;
}

export const listUpcomingEventsByArtist = unstable_cache(
  async (artistId: string, limit = 24): Promise<PublicEvent[]> => {
    const supabase = createPublicClient();
    const ids = await listLineupEventIds(artistId);

    const { data, error } = await supabase
      .from("events")
      .select(EVENT_SELECT)
      .eq("status", "published")
      .or(artistFilter(artistId, ids))
      .gte("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: true })
      .limit(limit);

    if (error) {
      console.error("[events] listUpcomingEventsByArtist:", error.message);
      return [];
    }

    return (data as unknown as EventRow[]).map(toPublicEvent);
  },
  ["events:upcoming-artist"],
  { revalidate: 60, tags: ["events"] }
);

export const listUpcomingEventsByVenue = unstable_cache(
  (venueId: string, limit = 24): Promise<PublicEvent[]> =>
    listUpcomingBy("venue_id", venueId, limit),
  ["events:upcoming-venue"],
  { revalidate: 60, tags: ["events"] }
);

/**
 * Serate già andate di un artista o in un locale (schede pubbliche).
 *
 * Solo le pubblicate: un'annullata non è una serata passata, e la sua pagina
 * resta raggiungibile con il motivo. `starts_at < now` è il filtro grosso; poi
 * `isEventPast` scarta le serate di oggi (nel loro fuso) già iniziate ma non
 * ancora finite, così un concerto di stasera non compare tra le passate.
 */
async function listPastBy(
  column: "artist_id" | "venue_id",
  id: string,
  limit: number
): Promise<PublicEvent[]> {
  const supabase = createPublicClient();
  const now = new Date();

  const { data, error } = await supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("status", "published")
    .eq(column, id)
    .lt("starts_at", now.toISOString())
    // Dal più recente: l'ultima serata è quella che si vuole vedere.
    .order("starts_at", { ascending: false })
    // Un margine per le serate di oggi, che poi si scartano qui sotto.
    .limit(limit * 2);

  if (error) {
    console.error("[events] listPastBy:", error.message);
    return [];
  }

  return (data as unknown as EventRow[])
    .filter((row) => eventIsPast({ startsAt: row.starts_at, endsAt: row.ends_at, timezone: row.timezone }, now))
    .slice(0, limit)
    .map(toPublicEvent);
}

export const listPastEventsByArtist = unstable_cache(
  async (artistId: string, limit = 6): Promise<PublicEvent[]> => {
    const supabase = createPublicClient();
    const ids = await listLineupEventIds(artistId);
    const now = new Date();

    const { data, error } = await supabase
      .from("events")
      .select(EVENT_SELECT)
      .eq("status", "published")
      .or(artistFilter(artistId, ids))
      .lt("starts_at", now.toISOString())
      .order("starts_at", { ascending: false })
      .limit(limit * 2);

    if (error) {
      console.error("[events] listPastEventsByArtist:", error.message);
      return [];
    }

    return (data as unknown as EventRow[])
      .filter((row) =>
        eventIsPast({ startsAt: row.starts_at, endsAt: row.ends_at, timezone: row.timezone }, now)
      )
      .slice(0, limit)
      .map(toPublicEvent);
  },
  ["events:past-artist"],
  { revalidate: 300, tags: ["events"] }
);

export const listPastEventsByVenue = unstable_cache(
  (venueId: string, limit = 6): Promise<PublicEvent[]> =>
    listPastBy("venue_id", venueId, limit),
  ["events:past-venue"],
  { revalidate: 300, tags: ["events"] }
);

/** Generi realmente presenti negli eventi pubblicati (per i filtri). */
export const listGenres = unstable_cache(
  async (): Promise<string[]> => {
    const supabase = createPublicClient();

    const { data, error } = await supabase
      .from("events")
      .select("genre")
      .eq("status", "published")
      .not("genre", "is", null)
      .order("genre", { ascending: true })
      .limit(500);

    if (error) {
      console.error("[events] listGenres:", error.message);
      return [];
    }

    const genres = new Set<string>();
    for (const row of data as Array<{ genre: string | null }>) {
      if (row.genre) genres.add(row.genre);
    }
    return [...genres].sort((a, b) => a.localeCompare(b));
  },
  ["events:genres"],
  { revalidate: 300, tags: ["events"] }
);

export type DiscoveryCounters = {
  events: number;
  artists: number;
  venues: number;
  cities: number;
};

/** Contatori reali mostrati nella bento grid della Home. */
export const getDiscoveryCounters = unstable_cache(
  async (): Promise<DiscoveryCounters> => {
    const supabase = createPublicClient();

    const [events, artists, venues, cities] = await Promise.all([
      supabase
        .from("events")
        .select("id", { count: "exact", head: true })
        .eq("status", "published")
        .gte("starts_at", new Date().toISOString()),
      supabase.from("artists").select("id", { count: "exact", head: true }),
      supabase.from("venues").select("id", { count: "exact", head: true }),
      supabase.from("events").select("city").eq("status", "published").not("city", "is", null),
    ]);

    const citySet = new Set<string>();
    for (const row of (cities.data ?? []) as Array<{ city: string | null }>) {
      const key = cityKey(row.city);
      if (key) citySet.add(key);
    }

    return {
      events: events.count ?? 0,
      artists: artists.count ?? 0,
      venues: venues.count ?? 0,
      cities: citySet.size,
    };
  },
  ["events:counters"],
  { revalidate: 300, tags: ["events", "directory"] }
);

/**
 * Eventi salvati dal profilo collegato.
 * La RLS limita le righe al proprietario: nessun filtro lato applicazione.
 */
export async function listSavedEventIds(): Promise<Set<string>> {
  const supabase = await createClient();

  const { data, error } = await supabase.from("saved_events").select("event_id");

  if (error) {
    console.error("[events] listSavedEventIds:", error.message);
    return new Set();
  }

  return new Set((data as Array<{ event_id: string }>).map((row) => row.event_id));
}

export type SuggestionKind = "city" | "artist" | "venue" | "genre" | "event";

export type EventSuggestion = {
  kind: SuggestionKind;
  id: string | null;
  label: string;
  detail: string | null;
  /** Quanti eventi in programma porta con sé il suggerimento. */
  hits: number;
  /** Indirizzo leggibile: valorizzato per artisti, locali ed eventi. */
  slug: string | null;
  /** Città dell'evento: serve a comporre l'indirizzo canonico. */
  city: string | null;
};

/**
 * Suggerimenti della barra di ricerca, raggruppati per tipo.
 *
 * Fonte unica: il nostro database (città, artisti, locali, generi, eventi già
 * pubblicati). Nessun geocoder esterno, quindi nessun suggerimento che porta
 * fuori da OpenStage.
 */
export async function suggestEvents(query: string, limit = 4): Promise<EventSuggestion[]> {
  const term = query.trim();
  if (term.length < 2) return [];

  const supabase = await createClient();

  const { data, error } = await supabase.rpc("search_suggestions", {
    p_query: term,
    p_limit: limit,
  });

  if (error) {
    console.error("[events] suggestEvents:", error.message);
    return [];
  }

  return (data ?? []) as unknown as EventSuggestion[];
}

/**
 * Una serata che assomiglia a quella che si sta per inserire.
 *
 * È il caso di B39: il locale mette la serata e non collega l'artista (magari
 * non ha una scheda), poi l'artista la reinserisce per farla comparire sulla
 * propria pagina. Due righe, un concerto.
 *
 * L'avviso è **preciso di proposito**: stesso giorno **e** almeno una cosa in
 * comune vera (lo stesso locale, lo stesso artista, o lo stesso titolo). "Stessa
 * città" da sola non basta: un sabato a Milano ci sono dieci serate diverse, e
 * avvisare per tutte sarebbe rumore che si impara a ignorare.
 */
export type SimilarEvent = {
  id: string;
  title: string;
  city: string | null;
  startsAt: string;
  /** Indirizzo canonico (senza prefisso di lingua): lo compone il modulo. */
  path: string;
};

/** Titolo ridotto all'osso, per confrontare "Live!" con "live". */
function titleKey(value: string | null): string {
  return (cityKey(value) ?? "").replace(/[^a-z0-9]+/g, " ").trim();
}

export async function findSimilarEvents(input: {
  startsAt: string;
  timezone: string;
  venueId: string | null;
  artistId: string | null;
  title: string;
  limit?: number;
}): Promise<SimilarEvent[]> {
  const supabase = await createClient();
  const instant = new Date(input.startsAt);
  const window = 20 * 60 * 60 * 1000;

  const { data, error } = await supabase
    .from("events")
    .select("id, slug, title, city, starts_at, venue_id, artist_id")
    .in("status", ["draft", "published"])
    .is("merged_into", null)
    .gte("starts_at", new Date(instant.getTime() - window).toISOString())
    .lte("starts_at", new Date(instant.getTime() + window).toISOString())
    .order("starts_at", { ascending: true })
    .limit(40);

  if (error) {
    console.error("[events] findSimilarEvents:", error.message);
    return [];
  }

  const day = calendarDate(instant, input.timezone);
  const wantedTitle = titleKey(input.title);

  type Row = {
    id: string;
    slug: string;
    title: string;
    city: string | null;
    starts_at: string;
    venue_id: string | null;
    artist_id: string | null;
  };

  return (data as Row[])
    .filter((row) => {
      const rowDay = calendarDate(new Date(row.starts_at), input.timezone);
      if (rowDay.year !== day.year || rowDay.month !== day.month || rowDay.day !== day.day) {
        return false;
      }

      if (input.venueId && row.venue_id === input.venueId) return true;
      if (input.artistId && row.artist_id === input.artistId) return true;

      const rowTitle = titleKey(row.title);
      return wantedTitle !== "" && rowTitle !== "" && (rowTitle === wantedTitle || rowTitle.includes(wantedTitle) || wantedTitle.includes(rowTitle));
    })
    .slice(0, input.limit ?? 4)
    .map((row) => ({
      id: row.id,
      title: row.title,
      city: row.city,
      startsAt: row.starts_at,
      path: eventPath({ id: row.id, slug: row.slug, city: row.city }),
    }));
}


/**
 * Serate simili a una data: prima nella stessa città, poi nello stesso genere.
 *
 * Serve a chi arriva su un evento e non lo conosce: senza uscita, la scheda è
 * un vicolo cieco. Solo eventi futuri e pubblicati, mai la serata stessa.
 */
export async function listSimilarEvents(
  event: PublicEvent,
  limit = 3
): Promise<PublicEvent[]> {
  return listSimilarEventsCached(event.id, event.city, event.genre, limit);
}

/**
 * Stessa ricerca, ma con argomenti semplici: è quella che si mette in cache.
 *
 * `genre` decide l'ordine finale ("prima le serate dello stesso genere"), per
 * questo entra nella chiave insieme a città e identificativo.
 */
const listSimilarEventsCached = unstable_cache(
  async (
    eventId: string,
    rawCity: string | null,
    genre: string | null,
    limit: number
  ): Promise<PublicEvent[]> => {
    const supabase = createPublicClient();
    const now = new Date().toISOString();
    const seen = new Set<string>([eventId]);
    const out: PublicEvent[] = [];

    const city = rawCity ? cityKey(rawCity) : null;

    if (city) {
      const { data } = await supabase
        .from("events")
        .select(EVENT_SELECT)
        .eq("status", "published")
        .gte("starts_at", now)
        .eq("city_key", city)
        .neq("id", eventId)
        .order("starts_at", { ascending: true })
        .limit(limit * 4);

      for (const row of (data as unknown as EventRow[] | null) ?? []) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        out.push(toPublicEvent(row));
      }
    }

    if (out.length < limit && genre) {
      const { data } = await supabase
        .from("events")
        .select(EVENT_SELECT)
        .eq("status", "published")
        .gte("starts_at", now)
        .eq("genre", genre)
        .neq("id", eventId)
        .order("starts_at", { ascending: true })
        .limit(limit * 4);

      for (const row of (data as unknown as EventRow[] | null) ?? []) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        out.push(toPublicEvent(row));
      }
    }

    // Prima le stesse serate di genere, poi le altre: dentro il gruppo l'ordine
    // resta cronologico.
    return out
      .sort((a, b) => {
        const sameA = a.genre === genre ? 0 : 1;
        const sameB = b.genre === genre ? 0 : 1;
        if (sameA !== sameB) return sameA - sameB;
        return new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
      })
      .slice(0, limit);
  },
  ["events:similar"],
  { revalidate: 60, tags: ["events"] }
);

