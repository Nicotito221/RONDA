import type { Metadata, Viewport } from "next";
import "./globals.css";
import { BottomNav } from "@/components/BottomNav";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";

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
  themeColor: "#0d0d0f",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR">
      <body>
        <a className="skip-link" href="#contenido">Saltar al contenido</a>
        <div className="shell">
          <header className="topbar">
            <a className="brand" href="/" aria-label="RONDA, inicio">
              RON<span>DA</span>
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
