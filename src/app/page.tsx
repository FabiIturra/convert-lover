import { Converter } from "@/components/converter";
import { EngineStatus } from "@/components/engine-status";

const PAIRS = [
  "HEIC → JPG", "PNG → WEBP", "JPG → AVIF", "SVG → PNG", "PDF → PNG", "DOCX → HTML",
  "XLSX → CSV", "MOV → MP4", "MP4 → MP3", "WAV → MP3", "IMG → PDF", "WEBM → MP4",
];

const CATEGORIES = [
  { n: "01", name: "Imágenes", formats: "PNG · JPG · WEBP · AVIF · HEIC · SVG · GIF · BMP" },
  { n: "02", name: "Documentos", formats: "PDF · DOCX · XLSX · XLS · ODS · CSV · MD" },
  { n: "03", name: "Video y audio", formats: "MP4 · MOV · WEBM · MKV · AVI · WMV · MP3 · WAV · M4A · OGG · FLAC" },
];

const PRINCIPLES = [
  ["Nada se sube", "La conversión corre en tu navegador con WebAssembly. No hay servidor que reciba tus archivos."],
  ["Nada se guarda", "Sin cuentas, sin historial y sin analítica de terceros. Cierras la pestaña y no queda nada."],
  ["Se valida lo real", "Cada archivo se identifica por sus bytes, no por la extensión que dice tener."],
];

export default function Home() {
  return (
    <main className="relative z-10 mx-auto flex max-w-6xl flex-col px-5 sm:px-8">
      <header className="flex items-center justify-between py-6">
        <span className="font-display text-2xl tracking-tight">
          convert<span className="text-lover italic">lover</span>
        </span>
        <EngineStatus />
      </header>

      <section className="grid gap-5 border-t border-ink pt-6 pb-8 sm:gap-10 sm:pt-10 sm:pb-14 lg:grid-cols-[1.4fr_1fr] lg:items-end [@media(max-height:500px)]:gap-4 [@media(max-height:500px)]:py-5">
        <h1 className="font-display text-[clamp(2.5rem,9vw,7.5rem)] leading-[0.92] tracking-tight [@media(max-height:500px)]:text-5xl">
          Convierte <em className="text-lover">lo que sea</em>,
          <br />
          sin soltarlo.
        </h1>
        <p className="max-w-sm text-base text-muted sm:text-lg">
          Imágenes, documentos y video convertidos directamente en tu equipo. Tus archivos no viajan a ningún lado.
        </p>
      </section>

      <Converter />

      <div className="-mx-5 my-14 overflow-hidden border-y border-ink py-4 sm:-mx-8" aria-hidden>
        <div className="marquee-track flex w-max gap-10 whitespace-nowrap font-mono text-sm uppercase tracking-widest">
          {[...PAIRS, ...PAIRS].map((p, i) => (
            <span key={i} className={i % 3 === 0 ? "text-lover" : undefined}>
              {p}
            </span>
          ))}
        </div>
      </div>

      <section aria-labelledby="cat-title" className="pb-16">
        <h2 id="cat-title" className="mb-6 font-mono text-xs uppercase tracking-widest text-muted">
          Qué se puede convertir
        </h2>
        <ul className="divide-y divide-line border-y border-line">
          {CATEGORIES.map((c) => (
            <li key={c.n} className="grid grid-cols-[3rem_1fr] items-baseline gap-4 py-6 sm:grid-cols-[4rem_1fr]">
              <span className="font-mono text-sm text-muted">{c.n}</span>
              <div className="min-w-0">
                <p className="font-display text-3xl sm:text-4xl">{c.name}</p>
                <p className="mt-1 font-mono text-xs text-muted">{c.formats}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="priv-title" className="grid gap-8 pb-20 md:grid-cols-3">
        <h2 id="priv-title" className="sr-only">
          Privacidad
        </h2>
        {PRINCIPLES.map(([title, body]) => (
          <article key={title} className="rounded-3xl bg-ink p-7 text-paper">
            <p className="font-display text-3xl">{title}</p>
            <p className="mt-3 text-sm text-paper/70">{body}</p>
          </article>
        ))}
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-line py-8 font-mono text-xs text-muted">
        <span>© {new Date().getFullYear()} Convert Lover</span>
        <span>Tus archivos, tu equipo · Código abierto</span>
      </footer>
    </main>
  );
}
