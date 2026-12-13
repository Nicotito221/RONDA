import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import "./globals.css";
import { Epilogue, JetBrains_Mono } from "next/font/google";
import { NavList, TAB_ITEMS, TOP_ITEMS } from "@/components/shell/Nav";
import { CommandMenu } from "@/components/shell/CommandMenu";
import { Spotlight } from "@/components/fx/Spotlight";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { SubmitFeedback } from "@/components/SubmitFeedback";
import { requestDb } from "@/lib/server/session";

// Tipografía repartida por taste-skill (start.mjs deal, página gaming): Epilogue + JetBrains Mono.
const sans = Epilogue({ subsets: ["latin"], variable: "--ff-sans", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--ff-mono", display: "swap", weight: ["400", "500"] });

const env = process.env.NEXT_PUBLIC_RONDA_ENV || "development";
const envLabel = env === "production" ? null : env === "development" ? "Demo local" : env;

export const metadata: Metadata = {
  title: { default: "RONDA · Batallas de freestyle", template: "%s · RONDA" },
  description: "Competí con rivales de tu nivel, convocá público y progresá en campeonatos de freestyle.",
  applicationName: "RONDA",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon.svg", apple: "/icons/icon-192.png" },
  appleWebApp: { capable: true, title: "RONDA", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#0d0d0f",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

async function currentAlias(): Promise<string | null> {
  try {
    const { db, user } = await requestDb();
    if (!user) return null;
    const p = await db.rpc<{ alias: string } | null>("my_profile");
    return p?.alias ?? null;
  } catch {
    return null;
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const alias = await currentAlias();
  return (
    <html lang="es-AR" data-buttons="pill" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <a className="skip-link" href="#contenido">Saltar al contenido</a>
        <header className="appbar" style={{ viewTransitionName: "appbar" }}>
          <div className="appbar-in">
            <Link className="brand" href="/" aria-label="RONDA, inicio"><span className="mark" aria-hidden="true" />RONDA</Link>
            <NavList items={TOP_ITEMS} variant="top" label="Navegación principal" />
            <div className="appbar-end">
              {envLabel && <span className="env-badge" title="Todo el contenido es de prueba">{envLabel}</span>}
              <CommandMenu />
              {alias ? (
                <>
                  <Link className="btn sm only-wide" href="/buscar">Buscar rival</Link>
                  <Link className="me" href="/cuenta" aria-label={`Tu cuenta: ${alias}`}>
                    <span className="me-avatar" aria-hidden="true">{alias.slice(0, 1).toUpperCase()}</span>
                    <span className="me-name only-wide">{alias}</span>
                  </Link>
                </>
              ) : (
                <Link className="btn sm" href="/ingresar">Ingresar</Link>
              )}
            </div>
          </div>
        </header>

        <main id="contenido"><ViewTransition default="page">{children}</ViewTransition></main>

        {/* Pie en columnas, a partir de HyperUI «Footers» (MIT, github.com/markmead/hyperui) */}
        <footer className="site-foot">
          <div className="site-foot-in">
            <div className="foot-brand">
              <span className="brand small-brand"><span className="mark" aria-hidden="true" />RONDA</span>
              <p>Batallas de freestyle en vivo contra rivales de tu nivel, con público real.</p>
            </div>
            <nav className="foot-cols" aria-label="Enlaces del sitio">
              <div><p className="foot-head">Competir</p><Link href="/buscar">Buscar rival</Link><Link href="/campeonatos">Campeonatos</Link><Link href="/ranking">Ranking</Link></div>
              <div><p className="foot-head">Tu espacio</p><Link href="/agenda">Agenda</Link><Link href="/cuenta">Cuenta</Link><Link href="/medios">Sala de prueba</Link></div>
              <div><p className="foot-head">Ayuda</p><Link href="/legal">Reglas y políticas</Link><Link href="/legal/terminos">Términos</Link></div>
            </nav>
          </div>
          <div className="site-foot-bottom"><span>Solo para mayores de 18</span>{envLabel && <span>{envLabel}: todo el contenido es de prueba</span>}</div>
        </footer>

        <div className="tabbar" style={{ viewTransitionName: "tabbar" }}>
          <NavList items={TAB_ITEMS} variant="tab" label="Navegación principal" />
        </div>

        <Spotlight />
        <ServiceWorkerRegister />
        <SubmitFeedback />
      </body>
    </html>
  );
}
