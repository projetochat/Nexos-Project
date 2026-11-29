export type CapturedCallAudio = {
  sequence: number;
  startMs: number;
  endMs: number;
  mimeType: string;
  data: string;
};
/** Each recorder produces an independently decodable container. It never owns/stops peer tracks. */
export class NativeCallCapture {
  private recorder?: MediaRecorder;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private pending: Promise<void> = Promise.resolve();
  private started = 0;
  private pendingCount = 0;
  private discardPending = false;
  constructor(
    private readonly audio: MediaStream,
    private readonly callStarted: number,
    private sequence: number,
    private readonly upload: (chunk: CapturedCallAudio) => Promise<unknown>,
    private readonly failure: (message: string) => void,
  ) {}
  start() {
    if (this.stopped) return;
    this.record();
  }
  private record() {
    if (this.stopped) return;
    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(
      (m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m),
    );
    if (!mimeType) {
      this.failure("Transcrição indisponível neste navegador. A chamada continua normalmente.");
      return;
    }
    try {
      const recorder = new MediaRecorder(new MediaStream(this.audio.getAudioTracks()), {
        mimeType,
        audioBitsPerSecond: 32000,
      });
      this.recorder = recorder;
      this.started = Date.now();
      const parts: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      recorder.onstop = () => {
        const startMs = Math.max(0, this.started - this.callStarted),
          endMs = Math.max(startMs + 1, Date.now() - this.callStarted),
          sequence = this.sequence++;
        const blob = new Blob(parts, { type: mimeType });
        if (this.pendingCount >= 2) {
          this.failure(
            "Há trechos pendentes. Um trecho não foi transcrito para preservar a chamada.",
          );
          if (!this.stopped) this.record();
          return;
        }
        this.pendingCount++;
        this.pending = this.pending
          .then(async () => {
            if (this.discardPending) return;
            if (!blob.size) return;
            if (blob.size > 512 * 1024 || endMs - startMs > 15000) {
              this.failure("Um trecho excedeu o limite de transcrição. A chamada foi preservada.");
              return;
            }
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let binary = "";
            for (let i = 0; i < bytes.length; i += 4096)
              binary += String.fromCharCode(...bytes.subarray(i, i + 4096));
            try {
              await this.upload({ sequence, startMs, endMs, mimeType, data: btoa(binary) });
            } catch {
              this.failure("Um trecho não pôde ser transcrito. A chamada continua normalmente.");
            } finally {
              bytes.fill(0);
            }
          })
          .catch(() => this.failure("Um trecho não pôde ser processado."))
          .finally(() => {
            this.pendingCount--;
          });
        if (!this.stopped) this.record();
      };
      recorder.onerror = () => {
        this.failure(
          "A captura para transcrição foi interrompida. A chamada continua normalmente.",
        );
        this.stop(false);
      };
      recorder.start();
      this.timer = setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 10000);
    } catch {
      this.failure("Não foi possível iniciar a transcrição. A chamada continua normalmente.");
    }
  }
  async stop(flush = true) {
    if (this.stopped) return this.pending;
    this.stopped = true;
    this.discardPending = !flush;
    clearTimeout(this.timer);
    const recorder = this.recorder;
    if (recorder?.state === "recording") {
      if (!flush) {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        recorder.stop();
      } else
        await new Promise<void>((resolve) => {
          const stop = recorder.onstop;
          recorder.onstop = (e) => {
            stop?.call(recorder, e);
            resolve();
          };
          recorder.stop();
        });
    }
    await this.pending;
  }
}
