import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inspectDocument, looksLikeText } from "./doc-detect";
import { assertSafeZip, listZipEntries } from "./zip-inspect";

// Real files generated with python-docx, openpyxl, reportlab and LibreOffice (tests/fixtures/docs)
const dir = fileURLToPath(new URL("../../tests/fixtures/docs/", import.meta.url));
const fixture = (name: string, as = name) => new File([readFileSync(dir + name)], as);

describe("inspectDocument (real files)", () => {
  it.each([
    ["informe.docx", "docx"],
    ["libro.xlsx", "xlsx"],
    ["libro.ods", "ods"],
    ["libro.xls", "xls"],
    ["tres-paginas.pdf", "pdf"],
    ["datos.csv", "csv"],
    ["notas.md", "md"],
  ])("%s → %s", async (name, kind) => {
    expect((await inspectDocument(fixture(name))).kind).toBe(kind);
  });

  it("identifies by content, not extension: a DOCX renamed .pdf is still DOCX", async () => {
    expect((await inspectDocument(fixture("informe.docx", "informe.pdf"))).kind).toBe("docx");
  });

  it("rejects a zip bomb (20 MB of zeros compressed into ~20 KB)", async () => {
    await expect(inspectDocument(fixture("bomba.docx"))).rejects.toThrow(/zip bomb/);
  });

  it("rejects PPTX and ODT with a clear message", async () => {
    await expect(inspectDocument(fixture("presentacion.pptx"))).rejects.toThrow(/PPTX/);
    await expect(inspectDocument(fixture("texto.odt"))).rejects.toThrow(/ODT/);
  });

  it("rejects a binary disguised as .csv", async () => {
    const fake = new File([new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0])], "datos.csv");
    await expect(inspectDocument(fake)).rejects.toThrow(/binario/);
  });

  it("rejects an empty file", async () => {
    await expect(inspectDocument(new File([], "x.pdf"))).rejects.toThrow(/vacío/);
  });
});

describe("listZipEntries / assertSafeZip", () => {
  it("lists the internal files of a real DOCX", async () => {
    const bytes = new Uint8Array(readFileSync(dir + "informe.docx"));
    const entries = await listZipEntries(bytes.length, async (a, b) => bytes.subarray(a, b));
    expect(entries.map((e) => e.name)).toContain("word/document.xml");
    expect(() => assertSafeZip(entries)).not.toThrow();
  });

  it("detects the bomb by its compression ratio", async () => {
    const bytes = new Uint8Array(readFileSync(dir + "bomba.docx"));
    const entries = await listZipEntries(bytes.length, async (a, b) => bytes.subarray(a, b));
    const doc = entries.find((e) => e.name === "word/document.xml")!;
    expect(doc.uncompressedSize).toBe(20 * 1024 * 1024);
    expect(doc.uncompressedSize / doc.compressedSize).toBeGreaterThan(200);
    expect(() => assertSafeZip(entries)).toThrow(/zip bomb/);
  });

  it("enforces the total uncompressed size limit", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ name: `f${i}`, compressedSize: 60e6, uncompressedSize: 60e6 }));
    expect(() => assertSafeZip(many)).toThrow(/máximo/);
  });
});

describe("looksLikeText", () => {
  it("accepts UTF-8 with accents, even if the sample cuts a character", () => {
    const bytes = new TextEncoder().encode("Fabián,ñandú");
    expect(looksLikeText(bytes)).toBe(true);
    expect(looksLikeText(bytes.subarray(0, bytes.length - 1))).toBe(true);
  });
  it("rejects bytes with NUL", () => {
    expect(looksLikeText(new Uint8Array([65, 0, 66]))).toBe(false);
  });
});
