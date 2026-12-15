# SEO - stato e interventi (15 dicembre 2026)

Seguito di `stato-novembre.md`. Dati Search Console al 9 dicembre, ispezione URL
su 18 indirizzi, misure TTFB su produzione.

## Numeri (11 novembre - 8 dicembre)

| Cosa | Valore | Periodo prima |
| --- | --- | --- |
| Clic | 10 | 5 |
| Impressioni | 1.080 | 182 |
| CTR | 0,9% | 2,7% |
| Posizione media | 8,7 | 9,5 |

Il 53% delle impressioni (569) e 6 clic su 10 vengono ancora da URL senza `/it`
che ora fanno 308: la consolidazione è in corso. Le query evento esistono solo
come brand o nomi di locale ("openstage" 78 impressioni in 7 giorni, 0 clic,
pos. 11; "druso ranica", "calibro 35 druso", "indie power").

## Il problema trovato: scansione ferma al 18 novembre

Ispezione URL: tutto ciò che Google aveva visitato fino al 13-18 novembre è
indicizzato (`/it`, `/it/citta`, `/it/aiuto`, `/it/playlists`, `/it/about`,
`/it/locali`, un evento legacy). Tutto il resto è "sconosciuto a Google":
`/it/citta/bergamo`, `/it/artisti`, `/it/locali/druso`, `/it/per-gli-artisti`,
le serate di dicembre, la scheda Lullaby ("rilevata, non indicizzata").

Nessun errore tecnico: 62/62 URL in sitemap a 200, canonical e hreflang
corretti, nessun `noindex` (solo le città sotto soglia, per design), robots.txt
pulito. Era un problema di frequenza: pagine tutte dinamiche, `no-store`,
TTFB 1,0-1,5 s, dominio giovane.

## Interventi (commit 76fef55)

1. **Meno rete per gli anonimi**: il middleware non chiama più
   `auth.getUser()` quando non c'è un cookie di sessione Supabase
   (`lib/supabase/middleware.ts` + `lib/supabase/public.ts`).
2. **Letture pubbliche in cache** (`unstable_cache`, client Supabase senza
   cookie, quindi RLS anon): elenchi serate, evidenza, contatori, generi, simili,
   passate/future per artista e locale, directory artisti/locali, città, elenchi
   per i filtri. Scadenze 60-300 s con tag `events`, `directory`. I tag vengono
   rigettati dalle azioni di scrittura (serate, moderazione, claim, pubblicazione).
   Le letture private e le bozze restano sulla sessione, senza cache.
3. **`lastmod` veri in sitemap** (`lib/seo/freshness.ts`): prima le serate
   portavano la data della serata (futura) e le città la prossima data; ora
   portano `updated_at` reale, per serate, artisti, locali e città (massimo
   aggiornamento in città), scartando qualsiasi data nel futuro.

Misure in produzione dopo il deploy: TTFB da 1,0-1,5 s a 0,45-0,95 s (primo
colpo a freddo a parte). In locale, con la funzione già calda, 0,13-0,40 s.

## Da fare a mano

- **Search Console → Ispezione URL → Richiedi indicizzazione** per 8-10 URL al
  giorno: `/it/citta/bergamo`, `/it/artisti`, `/it/locali/druso`, scheda
  Lullaby, Billy Cobham (17/12), BardoMagno (18/12), Indie Power (19/12).
- **Sitemap**: ri-inviare `https://getopenstage.it/sitemap.xml` e ricontrollare
  dopo 3-4 giorni (il report diceva 46 inviate / 0 indicate, ora sono 45-62 a
  seconda delle serate passate).
- Identificare in UI l'unica pagina "duplicata, Google ha scelto una canonical
  diversa" e confermare che le 5 "noindex" siano le città sotto soglia.
- Ricontrollare tra 2-3 settimane che i 308 abbiano svuotato "Pagina con
  reindirizzamento" (11 URL legacy).

## Cosa resta il vero acceleratore

I link in entrata dai locali (una pagina Druso o Daste che punta a OpenStage) e
le richieste di indicizzazione valgono più di qualsiasi altra modifica al codice.
