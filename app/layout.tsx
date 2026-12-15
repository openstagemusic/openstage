import type { Metadata } from "next";
import { Anton, IBM_Plex_Mono, Inter, Space_Grotesk } from "next/font/google";

import "./globals.css";

import Footer from "@/components/layout/Footer";
import MobileTabBar from "@/components/layout/MobileTabBar";
import Navbar from "@/components/layout/Navbar";
import SpotifyPlayerDock from "@/components/layout/SpotifyPlayerDock";
import { LocaleProvider } from "@/components/i18n/LocaleProvider";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getCurrentPath, getLocale } from "@/lib/i18n/server";
import { getUnreadNotificationCount } from "@/lib/notifications/queries";
import { getFeaturedPlaylist } from "@/lib/spotify/queries";
import { getSessionProfile } from "@/lib/supabase/session";

// Every public page is server-rendered (SSR) — never a client-only SPA.
export const dynamic = "force-dynamic";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
});

const anton = Anton({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-anton",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-plex-mono",
  display: "swap",
});

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim();

function resolveSiteUrl(): URL {
  try {
    return new URL(siteUrl);
  } catch {
    return new URL("http://localhost:3000");
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const dict = getDictionary(locale);
  const base = resolveSiteUrl();
  const path = await getCurrentPath();

  // Ogni lingua ha il suo indirizzo: il canonical dice qual è, `hreflang`
  // collega le due versioni. Senza, Google vedrebbe una sola lingua.
  const localized = (target: "it" | "en") =>
    new URL(`/${target}${path === "/" ? "" : path}`, base).toString();
  const canonical = localized(locale);

  return {
    metadataBase: base,
    title: { default: dict.meta.title, template: "%s · OpenStage" },
    description: dict.meta.description,
    // Verifica di proprietà per Google Search Console (metodo «Tag HTML»).
    // È un token pubblico, non un segreto: serve a dimostrare che il sito è nostro.
    verification: { google: "p166zz-d9oObqNNAAskWLi0M8JlOocjCKh2V4AMdVBk" },
    icons: {
      // Lo slash deve restare leggibile a 16 px: l'ICO contiene 16, 32 e 48.
      // L'SVG serve ai browser moderni, il PNG a chi chiede un raster grande
      // (Google Search Console mostra l'icona della proprietà da qui).
      icon: [
        { url: "/brand/openstage-favicon.svg", type: "image/svg+xml" },
        { url: "/favicon.ico", type: "image/x-icon" },
        { url: "/icon.png", sizes: "512x512", type: "image/png" },
      ],
      apple: [{ url: "/apple-icon.png", sizes: "180x180" }],
    },
    alternates: {
      canonical,
      languages: {
        it: localized("it"),
        en: localized("en"),
        "x-default": localized("it"),
      },
    },
    openGraph: {
      type: "website",
      siteName: "OpenStage",
      url: canonical,
      locale: locale === "it" ? "it_IT" : "en_US",
      title: dict.meta.title,
      description: dict.meta.description,
      images: [
        {
          url: "/brand/openstage-og-1200x630.png",
          width: 1200,
          height: 630,
          alt: "OpenStage — musica dal vivo indipendente",
        },
      ],
    },
    // Le anteprime nelle chat (WhatsApp, Telegram, X) usano la card grande:
    // l'immagine arriva da `opengraph-image` quando la pagina ne ha una.
    twitter: {
      card: "summary_large_image",
      images: ["/brand/openstage-og-1200x630.png"],
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const locale = await getLocale();
  const dict = getDictionary(locale);
  const currentPath = await getCurrentPath();
  const isAdmin = currentPath.startsWith("/admin");
  // Il widget vive dentro un iframe sul sito di qualcuno: pagina nuda.
  const isIsolated = isAdmin || currentPath.startsWith("/widget");

  // Un'unica lettura per richiesta (React `cache`): utente + ruolo dal database.
  const session = await getSessionProfile();
  const notificationCount = session ? await getUnreadNotificationCount(session.id) : 0;
  // Il dock non compare nell'admin e non esiste senza una playlist reale.
  const featuredPlaylist = isIsolated ? null : await getFeaturedPlaylist();
  // Un solo player per tutto il sito: il dock vive nel layout, quindi
  // l'iframe non viene smontato quando si cambia pagina e la musica continua.
  const showDock = featuredPlaylist !== null;

  return (
    <html
      lang={locale}
      className={`${inter.variable} ${spaceGrotesk.variable} ${anton.variable} ${plexMono.variable}`}
    >
      <body className="flex min-h-dvh flex-col">
        <a href="#contenuto" className="skip-link">
          {dict.nav.skipToContent}
        </a>
        <LocaleProvider locale={locale}>
          {isIsolated ? null : (
            <Navbar
              locale={locale}
              dict={dict.nav}
              userEmail={session?.email ?? null}
              userRole={session?.role ?? null}
              notificationCount={notificationCount}
            />
          )}
          <main
            id="contenuto"
            tabIndex={-1}
            className={`flex-1 outline-none ${isIsolated ? "" : "pt-16 print:pt-0"}`}
          >
            {children}
          </main>
          {isIsolated ? null : <Footer dict={dict.footer} hasPlaylists={featuredPlaylist !== null} />}
          {isIsolated ? null : (
            <MobileTabBar
              dict={dict.nav}
              userEmail={session?.email ?? null}
              userRole={session?.role ?? null}
              notificationCount={notificationCount}
            />
          )}
          {showDock && !isIsolated ? (
            <SpotifyPlayerDock
              embedUrl={featuredPlaylist?.embedUrl ?? null}
              title={dict.spotify.embedTitle}
              collapseLabel={dict.spotify.playerCollapse}
              expandLabel={dict.spotify.playerExpand}
              enableLabel={dict.spotify.playerEnable}
              enableHint={dict.spotify.playerEnableHint}
            />
          ) : null}
        </LocaleProvider>
      </body>
    </html>
  );
}
