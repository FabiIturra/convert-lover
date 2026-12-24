import { describe, it, expect } from "vitest";
import {
  SOURCE_GROUPS, commonTarget, defaultTarget, engineOf, isValidTarget, matchTarget, mergeTargetGroups, sourceFromId, sourceId, sourceLabel, sourceShort,
  targetLabel, targetShort, targetsFor, type Source,
} from "./targets";

const all = SOURCE_GROUPS.flatMap((g) => g.sources);
const img = (format: Extract<Source, { family: "image" }>["format"]): Source => ({ family: "image", format });

describe("every source", () => {
  it.each(all.map((s) => [sourceId(s), s] as const))("%s has valid, unique, labeled targets", (id, s) => {
    const targets = targetsFor(s);
    expect(targets.length).toBeGreaterThan(0);
    expect(new Set(targets).size).toBe(targets.length);
    for (const t of targets) expect(targetLabel(t)).toBeTruthy();
    expect(isValidTarget(s, defaultTarget(s))).toBe(true);
    expect(sourceLabel(s)).toBeTruthy();
    expect(sourceFromId(id)).toEqual(s);
  });
});

describe("only valid conversions", () => {
  it("images never offer audio, video or spreadsheets", () => {
    for (const s of all.filter((x) => x.family === "image")) {
      for (const t of targetsFor(s)) expect(["image", "to-pdf", "join-pdf"]).toContain(engineOf(t));
    }
  });
  it("audio only becomes audio; video becomes video or audio", () => {
    expect(targetsFor({ family: "audio", format: "wav" })).toEqual(["mp3", "m4a", "ogg", "flac"]);
    expect(targetsFor({ family: "video", format: "mov" })).toEqual(["mp4", "webm", "mkv", "mp3", "m4a", "wav", "ogg", "flac", "mov"]);
  });
  it("documents only offer what their engine supports", () => {
    expect(targetsFor({ family: "document", format: "pdf" })).toEqual(["pdf-png", "pdf-jpg", "pdf-txt", "join-pdf"]);
    expect(targetsFor({ family: "document", format: "docx" })).toEqual(["docx-html", "docx-txt"]);
    expect(isValidTarget({ family: "document", format: "docx" }, "join-pdf")).toBe(false);
  });
  it("leaves out pointless conversions and offers the same format only where it helps to compress", () => {
    expect(isValidTarget(img("gif"), "gif")).toBe(false);
    expect(isValidTarget(img("svg"), "svg-trace")).toBe(false);
    expect(isValidTarget({ family: "audio", format: "flac" }, "flac")).toBe(false);
    expect(targetsFor(img("jpeg")).at(-1)).toBe("jpeg");
    expect(targetsFor(img("jpeg"))[0]).toBe("webp");
  });
  it("HEIC goes to JPG by default, and nothing generates HEIC", () => {
    expect(defaultTarget(img("heic"))).toBe("jpeg");
    expect(all.flatMap(targetsFor)).not.toContain("heic");
  });
});

describe("mergeTargetGroups", () => {
  it("joins targets without repeating them", () => {
    const targets = mergeTargetGroups([img("png"), img("jpeg"), { family: "document", format: "pdf" }]).flatMap((g) => g.targets);
    expect(new Set(targets).size).toBe(targets.length);
    expect(targets).toEqual(expect.arrayContaining(["png", "jpeg", "pdf-txt", "join-pdf"]));
  });
  it("a mixed list of one source is the same as that source", () => {
    expect(mergeTargetGroups([img("png"), img("png")]).flatMap((g) => g.targets)).toEqual(targetsFor(img("png")));
  });
  it("does not modify the shared tables", () => {
    mergeTargetGroups([{ family: "audio", format: "wav" }, { family: "video", format: "mp4" }, { family: "audio", format: "mp3" }]);
    expect(targetsFor({ family: "video", format: "mkv" }).filter((t) => t === "mp3")).toHaveLength(1);
  });
});

describe("matchTarget", () => {
  const pdf: Source = { family: "document", format: "pdf" };
  it("understands PNG for a photo and for a PDF", () => {
    expect(matchTarget(img("jpeg"), "png")).toBe("png");
    expect(matchTarget(pdf, "png")).toBe("pdf-png");
    expect(matchTarget(img("jpeg"), "pdf-png")).toBe("png");
  });
  it("returns null when that file cannot become that", () => {
    expect(matchTarget(pdf, "mp4")).toBeNull();
    expect(matchTarget({ family: "audio", format: "mp3" }, "mp4")).toBeNull();
  });
  it("equivalents are offered once in a mixed list", () => {
    const targets = mergeTargetGroups([img("jpeg"), pdf]).flatMap((g) => g.targets);
    expect(targets).toContain("png");
    expect(targets).not.toContain("pdf-png");
  });
  it("commonTarget", () => {
    expect(commonTarget(["png", "pdf-png"])).toBe("png");
    expect(commonTarget(["png", "mp4"])).toBeNull();
    expect(commonTarget([])).toBeNull();
  });
});

describe("short labels", () => {
  it("drop the clarification", () => {
    expect(targetShort("mp4")).toBe("MP4");
    expect(targetShort("join-pdf")).toBe("un solo PDF");
    expect(sourceShort(img("heic"))).toBe("HEIC");
    expect(sourceShort({ family: "document", format: "docx" })).toBe("DOCX");
  });
});
