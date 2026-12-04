import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });
const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-instrument-serif",
});

export const metadata: Metadata = {
  title: "Convert Lover: convierte archivos sin subirlos",
  description:
    "Convierte imágenes, documentos y video directamente en tu navegador. Tus archivos nunca salen de tu equipo.",
  referrer: "no-referrer",
};

export const viewport: Viewport = {
  themeColor: "#f4efe6",
  // Lets env(safe-area-inset-*) work on iPhone (the sticky "Convertir" bar)
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-CL" className={`${geist.variable} ${geistMono.variable} ${instrumentSerif.variable}`}>
      <body className="relative min-h-dvh font-sans">{children}</body>
    </html>
  );
}
