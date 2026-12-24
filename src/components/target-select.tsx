import { targetLabel, type Target, type TargetGroup } from "@/lib/targets";

/** The options of a "convert to" selector: only what it is given, grouped. */
export function TargetOptions({ groups }: { groups: TargetGroup[] }) {
  return groups.map((g) => (
    <optgroup key={g.label} label={g.label}>
      {g.targets.map((t: Target) => (
        <option key={t} value={t}>{targetLabel(t)}</option>
      ))}
    </optgroup>
  ));
}
