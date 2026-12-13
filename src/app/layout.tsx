import type { Metadata, Viewport } from "next";
import { ViewTransition } from "react";
import "./globals.css";
import { Big_Shoulders, Instrument_Sans } from "next/font/google";
import { BottomNav } from "@/components/BottomNav";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import { SubmitFeedback } from "@/components/SubmitFeedback";

const display = Big_Shoulders({ subsets: ["latin"], variable: "--ff-display", display: "swap", axes: ["opsz"] });
const body = Instrument_Sans({ subsets: ["latin"], variable: "--ff-body", display: "swap", axes: ["wdth"] });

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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR" className={`${display.variable} ${body.variable}`}>
      <body>
        <a className="skip-link" href="#contenido">Saltar al contenido</a>
        <div className="shell">
          <header className="topbar">
            <a className="brand" href="/" aria-label="RONDA, inicio">
              RONDA
            </a>
            {envLabel && (
              <span className="env-badge" title="Todo el contenido es de prueba">
                {envLabel}
              </span>
            )}
          </header>
          <BottomNav envLabel={envLabel} />
          <main id="contenido"><ViewTransition default="page">{children}</ViewTransition></main>
        </div>
        <ServiceWorkerRegister />
        <SubmitFeedback />
      </body>
    </html>
  );
}
