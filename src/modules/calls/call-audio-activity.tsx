import { useEffect, useState } from "react";
import { AudioLines } from "lucide-react";
/** Measures existing tracks locally. No recording, storage or network transmission. */
export function CallAudioActivity({ stream }: { stream?: MediaStream | null }) {
  const [speaking, setSpeaking] = useState(false);
  const tracks = stream
    ?.getAudioTracks()
    .filter((track) => track.enabled && track.readyState === "live");
  const key = tracks?.map((track) => track.id).join(",") ?? "";
  useEffect(() => {
    setSpeaking(false);
    if (!stream || !key || typeof AudioContext === "undefined") return;
    let context: AudioContext | undefined;
    let source: MediaStreamAudioSourceNode;
    let analyser: AnalyserNode;
    try {
      context = new AudioContext();
      source = context.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
      analyser = context.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
    } catch {
      // Speaking feedback must never interrupt the call or its original tracks.
      void context?.close().catch(() => {});
      return;
    }
    const activeContext = context;
    const resume = () => {
      if (activeContext.state === "suspended") void activeContext.resume().catch(() => {});
    };
    window.addEventListener("pointerdown", resume);
    window.addEventListener("keydown", resume);
    resume();
    const samples = new Uint8Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      const energy = samples.reduce((sum, value) => sum + (value - 128) ** 2, 0) / samples.length;
      setSpeaking(activeContext.state === "running" && energy > 24);
    }, 160);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pointerdown", resume);
      window.removeEventListener("keydown", resume);
      source.disconnect();
      analyser.disconnect();
      void activeContext.close().catch(() => {});
    };
  }, [stream, key]);
  return speaking ? <AudioLines className="size-3 text-blue-400" aria-label="Falando" /> : null;
}
