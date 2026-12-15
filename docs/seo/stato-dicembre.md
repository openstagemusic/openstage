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

## La pagina Bergamo era `noindex` per una regola nostra (15 dicembre)

Ispezione di `/it/citta/bergamo` in Search Console: «Esclusa in base al tag
noindex», «Indicizzazione consentita? No». Nessun bug: la regola editoriale
`CITY_INDEX_THRESHOLD = 3` in `lib/cities/queries.ts` vuole almeno tre serate
future. Il 15/12 Bergamo ne aveva una (3SOME, 31/12) dopo il passaggio di
TRL2000, Mai dire 90, Avanzi di Balera e Techno Toast, quindi `indexable` era
falso e la pagina finiva con `noindex, follow` e fuori sitemap.

La regola non reggeva più: nel database le uniche città con serate future erano
Ranica (12) e Bergamo (1), e la scheda di Bergamo non è vuota (7 artisti e 5
locali della città, più la serata, la mappa e gli elenchi filtrati). Abbassare
la soglia a **una serata futura** sblocca una sola pagina, quella che deve
intercettare «concerti bergamo»; le città senza serate future restano `noindex`
come prima.

## Il report esportato da Search Console (dati all'11 dicembre)

`esempi/googlesearch/` (Chart, Critical issues, Non-critical issues, Metadata).

| Data | Indicizzate | Non indicizzate |
| --- | --- | --- |
| 6 novembre | 44 | 68 |
| 10 novembre | 51 | 57 |
| 17 novembre | 63 | 60 |
| 24 novembre | 66 | 54 |
| 11 dicembre | 66 | 53 |

L'indicizzazione si è fermata il 24 novembre: da lì in poi zero pagine nuove,
mentre le impressioni giornaliere salgono (20-25 a inizio novembre, 30-98 a
dicembre, massimo 98 il 1° dicembre).

Problemi critici al 11/12:

| Voce | Pagine | Lettura |
| --- | --- | --- |
| Scoperta, non ancora scansionata | 31 | Il backlog vero: Google conosce gli URL e non è passato. È quello che cache e TTFB devono smaltire. |
| Pagina con reindirizzamento | 11 | Indirizzi legacy senza `/it`, ora 308: drena da sé. |
| Esclusa da `noindex` | 5 | Città senza serate future. |
| Bloccata da robots.txt | 3 | Pagine private (`/register` e simili). |

## Le pagine di accesso erano scansionabili

Controllo diretto in produzione: `/it/account` aveva `noindex`, ma `/it/login`,
`/it/register` e `/it/onboarding/*` no, e `/it/login` risultava **già in
indice**. Il `robots.txt` blocca `/login` e `/register` senza prefisso di lingua,
quindi le versioni `/it/...` restavano libere. Aggiunto `noindex, follow` a
login, registrazione e ai tre passaggi di onboarding; il helper
`lib/i18n/metadata.ts` ora accetta il campo `robots`.

## Da fare a mano

- **Search Console → Ispezione URL → Richiedi indicizzazione** per 8-10 URL al
  giorno: `/it/citta/bergamo` (ora indicizzabile), `/it/artisti`,
  `/it/locali/druso`, scheda Lullaby, Billy Cobham (17/12), BardoMagno (18/12),
  Indie Power (19/12), `/it` (per la favicon).
- **Sitemap**: ri-inviare `https://getopenstage.it/sitemap.xml` e ricontrollare
  dopo 3-4 giorni (il report diceva 46 inviate / 0 indicate, ora sono 45-62 a
  seconda delle serate passate).
- Identificare in UI l'unica pagina "duplicata, Google ha scelto una canonical
  diversa" e confermare che le "noindex" siano solo città senza serate future.
- Ricontrollare tra 2-3 settimane che i 308 abbiano svuotato "Pagina con
  reindirizzamento" (11 URL legacy).

## Cosa resta il vero acceleratore

I link in entrata dai locali (una pagina Druso o Daste che punta a OpenStage) e
le richieste di indicizzazione valgono più di qualsiasi altra modifica al codice.
