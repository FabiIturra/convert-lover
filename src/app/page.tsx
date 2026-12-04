import { EngineStatus } from "@/components/engine-status";

const PAIRS = [
  "HEIC → JPG", "PNG → WEBP", "JPG → AVIF", "SVG → PNG", "PDF → PNG", "DOCX → HTML",
  "XLSX → CSV", "MOV → MP4", "MP4 → GIF", "WAV → MP3", "IMG → PDF", "WEBM → MP4",
];

const CATEGORIES = [
  {
    n: "01",
    name: "Imágenes",
    formats: "PNG · JPG · WEBP · AVIF · HEIC · SVG · GIF · BMP",
    status: "En construcción",
    active: true,
  },
  {
    n: "02",
    name: "Documentos",
    formats: "PDF · DOCX · XLSX · CSV · MD",
    status: "Fase 2",
    active: false,
  },
  {
    n: "03",
    name: "Video y audio",
    formats: "MP4 · MOV · WEBM · GIF · MP3 · WAV",
    status: "Fase 3",
    active: false,
  },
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

      <section className="grid gap-10 border-t border-ink pt-10 pb-14 lg:grid-cols-[1.4fr_1fr] lg:items-end">
        <h1 className="font-display text-[clamp(3rem,9vw,7.5rem)] leading-[0.92] tracking-tight">
          Convierte <em className="text-lover">lo que sea</em>,
          <br />
          sin soltarlo.
        </h1>
        <p className="max-w-sm text-lg text-muted">
          Imágenes, documentos y video convertidos directamente en tu equipo. Tus archivos no viajan a ningún lado.
        </p>
      </section>

      <section
        aria-label="Zona de carga (disponible en la Fase 1)"
        className="group relative grid min-h-64 place-items-center rounded-[2rem] border-2 border-dashed border-ink/30 bg-white/40 p-10 text-center"
      >
        <div className="flex flex-col items-center gap-3">
          <span className="rounded-full bg-lover-soft px-3 py-1 font-mono text-xs text-lover">Fase 1 · próximamente</span>
          <p className="font-display text-3xl">Suelta tus archivos aquí</p>
          <p className="text-sm text-muted">Arrastra y suelta, o elige desde tu equipo</p>
        </div>
      </section>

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
            <li key={c.n} className="grid grid-cols-[3rem_1fr] items-baseline gap-4 py-6 sm:grid-cols-[4rem_1fr_auto]">
              <span className="font-mono text-sm text-muted">{c.n}</span>
              <div>
                <p className="font-display text-4xl">{c.name}</p>
                <p className="mt-1 font-mono text-xs text-muted">{c.formats}</p>
              </div>
              <span
                className={`col-start-2 w-fit rounded-full px-3 py-1 font-mono text-xs sm:col-start-auto ${
                  c.active ? "bg-ink text-paper" : "border border-line text-muted"
                }`}
              >
                {c.status}
              </span>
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
