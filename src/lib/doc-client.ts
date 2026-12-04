import type { DocJob, DocRequest, DocResponse, OutFile } from "./doc-protocol";

/**
 * Client for the documents worker. A single worker, one job at a time:
 * documents are memory-heavy and it is better not to open several at once.
 */
export class DocClient {
  private worker: Worker | null = null;
  private pending = new Map<string, { resolve: (f: OutFile[]) => void; reject: (e: Error) => void }>();
  private chain: Promise<unknown> = Promise.resolve();

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL("../workers/doc.worker.ts", import.meta.url), { type: "module" });
    w.addEventListener("message", (e: MessageEvent<DocResponse>) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.files);
      else p.reject(new Error(e.data.error));
    });
    w.addEventListener("error", (e) => {
      e.preventDefault();
      // The worker died (e.g. out of memory): fail everything pending and start fresh next time
      for (const p of this.pending.values()) p.reject(new Error("El proceso de conversión falló (¿documento demasiado grande?)."));
      this.pending.clear();
      w.terminate();
      this.worker = null;
    });
    this.worker = w;
    return w;
  }

  run(job: DocJob): Promise<OutFile[]> {
    const next = this.chain.then(
      () =>
        new Promise<OutFile[]>((resolve, reject) => {
          const id = crypto.randomUUID();
          this.pending.set(id, { resolve, reject });
          const req: DocRequest = { ...job, id };
          const transfer = job.op === "images-pdf" ? job.images.map((i) => i.bytes) : [];
          this.ensure().postMessage(req, transfer);
        }),
    );
    this.chain = next.catch(() => undefined);
    return next;
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    for (const p of this.pending.values()) p.reject(new Error("Conversión cancelada."));
    this.pending.clear();
  }
}
