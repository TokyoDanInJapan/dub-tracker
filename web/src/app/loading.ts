// What the app is loading, for the indicator over the centre view (ui/loadingView.ts). A song file or an import is a job. The newest job
// shows. When there is none, the samples on their way into the engine show.

export interface LoadingState {
  title: string;
  detail: string;
  /** From 0 to 1, or null when the length is not known. */
  fraction: number | null;
}

export interface LoadingJob {
  /** The fraction never goes back, so the bar does not either. */
  update(detail: string, fraction: number | null): void;
  end(): void;
}

export class Loading {
  private jobs: LoadingState[] = [];
  private onChange: () => void;
  constructor(onChange: () => void) { this.onChange = onChange; }

  get current(): LoadingState | null { return this.jobs.at(-1) ?? null; }

  begin(title: string, detail = ""): LoadingJob {
    const job: LoadingState = { title, detail, fraction: null };
    this.jobs.push(job);
    this.onChange();
    return {
      update: (text, fraction) => {
        job.detail = text;
        job.fraction = fraction === null ? null : Math.max(job.fraction ?? 0, Math.min(1, fraction));
        this.onChange();
      },
      end: () => { this.jobs = this.jobs.filter((x) => x !== job); this.onChange(); },
    };
  }
}

/** Read a response, with the bytes so far and the total (null when the server does not say, or sends it compressed). */
export async function readWithProgress(r: Response, progress: (got: number, total: number | null) => void): Promise<Uint8Array<ArrayBuffer>> {
  if (!r.body) return new Uint8Array(await r.arrayBuffer());
  const length = Number(r.headers.get("content-length")), total = length > 0 && !r.headers.get("content-encoding") ? length : null;
  const chunks: Uint8Array[] = [], reader = r.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    progress((got += value.length), total);
  }
  const out = new Uint8Array(got);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
