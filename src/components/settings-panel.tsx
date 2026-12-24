import { useId, type ReactNode } from "react";
import type { Settings } from "@/lib/conversion-engine";
import type { PageSize, PdfDpi } from "@/lib/doc-formats";
import { OUTPUT_FORMATS, type OutputFormat } from "@/lib/formats";
import { MEDIA_OUTPUTS, type MediaOutput, type MediaQuality, type Resolution } from "@/lib/media-formats";
import { engineOf, type Target } from "@/lib/targets";

const field = "min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 py-2 font-medium";
const caption = "font-mono text-[10px] uppercase tracking-widest text-muted sm:text-xs";

function Choice({ label, value, onChange, disabled, children }: {
  label: string; value: string | number; onChange: (v: string) => void; disabled: boolean; children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className={caption}>{label}</label>
      <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={field}>
        {children}
      </select>
    </div>
  );
}

/** Only the settings that affect the chosen formats; nothing if there is nothing to adjust. */
export function SettingsPanel({ targets, hasImagesToPdf, settings, onChange, disabled }: {
  targets: Target[];
  hasImagesToPdf: boolean;
  settings: Settings;
  onChange: (changes: Partial<Settings>) => void;
  disabled: boolean;
}) {
  const qualityId = useId();
  const image = targets.filter((t) => engineOf(t) === "image") as OutputFormat[];
  const media = targets.filter((t) => engineOf(t) === "media") as MediaOutput[];
  const lossy = image.some((t) => OUTPUT_FORMATS[t].lossy);
  const video = media.some((t) => MEDIA_OUTPUTS[t].kind === "video");
  const pages = targets.some((t) => t === "pdf-png" || t === "pdf-jpg");
  if (image.length === 0 && media.length === 0 && !pages && !hasImagesToPdf) return null;

  return (
    <fieldset
      data-testid="settings"
      className="grid grid-cols-1 gap-x-3 gap-y-4 rounded-3xl border border-line bg-white/50 p-4 min-[360px]:grid-cols-2 sm:grid-cols-3 sm:gap-4 sm:p-5"
    >
      <legend className="sr-only">Ajustes</legend>
      {lossy && (
        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor={qualityId} className={caption}>Calidad de imagen · {Math.round(settings.imageQuality * 100)}%</label>
          <input
            id={qualityId}
            type="range"
            min={0.4}
            max={1}
            step={0.01}
            value={settings.imageQuality}
            disabled={disabled}
            onChange={(e) => onChange({ imageQuality: Number(e.target.value) })}
            className="h-11 w-full min-w-0 accent-lover"
          />
        </div>
      )}
      {image.length > 0 && (
        <Choice label="Tamaño máximo" value={settings.maxSide ?? ""} disabled={disabled} onChange={(v) => onChange({ maxSide: v ? Number(v) : null })}>
          <option value="">Original</option>
          <option value={3840}>4K · 3840 px</option>
          <option value={1920}>Full HD · 1920 px</option>
          <option value={1280}>Web · 1280 px</option>
          <option value={512}>Miniatura · 512 px</option>
        </Choice>
      )}
      {pages && (
        <Choice label="Páginas del PDF" value={settings.dpi} disabled={disabled} onChange={(v) => onChange({ dpi: Number(v) as PdfDpi })}>
          <option value={72}>Pantalla · 72 ppp</option>
          <option value={150}>Estándar · 150 ppp</option>
          <option value={300}>Impresión · 300 ppp</option>
        </Choice>
      )}
      {hasImagesToPdf && (
        <Choice label="Hoja del PDF" value={settings.pageSize} disabled={disabled} onChange={(v) => onChange({ pageSize: v as PageSize })}>
          <option value="a4">A4</option>
          <option value="letter">Carta</option>
          <option value="fit">Ajustada a cada imagen</option>
        </Choice>
      )}
      {media.length > 0 && (
        <Choice label={video ? "Calidad de video" : "Calidad de audio"} value={settings.mediaQuality} disabled={disabled} onChange={(v) => onChange({ mediaQuality: v as MediaQuality })}>
          <option value="alta">Alta</option>
          <option value="media">Media (recomendada)</option>
          <option value="baja">Baja · archivo liviano</option>
        </Choice>
      )}
      {video && (
        <Choice
          label="Resolución"
          value={settings.resolution}
          disabled={disabled}
          onChange={(v) => onChange({ resolution: v === "original" ? "original" : (Number(v) as Resolution) })}
        >
          <option value="original">Original</option>
          <option value={1080}>Hasta 1080p</option>
          <option value={720}>Hasta 720p</option>
          <option value={480}>Hasta 480p</option>
        </Choice>
      )}
    </fieldset>
  );
}
