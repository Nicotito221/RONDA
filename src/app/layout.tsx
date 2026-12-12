import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Big_Shoulders, Instrument_Sans } from "next/font/google";
import { BottomNav } from "@/components/BottomNav";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";

const display = Big_Shoulders({ subsets: ["latin"], variable: "--ff-display", display: "swap", axes: ["opsz"] });
const body = Instrument_Sans({ subsets: ["latin"], variable: "--ff-body", display: "swap", axes: ["wdth"] });

const env = process.env.NEXT_PUBLIC_RONDA_ENV || "development";

export const metadata: Metadata = {
  title: { default: "RONDA · Batallas de freestyle", template: "%s · RONDA" },
  description: "Competí con rivales de tu nivel, convocá público y progresá en campeonatos de freestyle.",
  applicationName: "RONDA",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon.svg", apple: "/icons/icon-192.png" },
  appleWebApp: { capable: true, title: "RONDA", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#15161b",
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
              <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 2a10 10 0 0 0 0 20z" fill="#ff4a3d" />
                <path d="M12 2a10 10 0 0 1 0 20z" fill="#4d7cff" />
                <circle cx="12" cy="12" r="4.2" fill="#15161b" />
              </svg>
              RONDA
            </a>
            {env !== "production" && (
              <span className="env-badge" title="Todo el contenido es de prueba">
                {env === "development" ? "Demo local" : env}
              </span>
            )}
          </header>
          <BottomNav />
          <main id="contenido">{children}</main>
        </div>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
