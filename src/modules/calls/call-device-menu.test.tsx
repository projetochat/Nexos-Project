// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { CallDeviceMenu } from "./call-device-menu";
it("selects an input independently of mute and excludes output devices", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div"),
    root = createRoot(host),
    select = vi.fn(),
    mute = vi.fn();
  const devices = [
    { deviceId: "mic", kind: "audioinput", label: "Microfone USB" },
    { deviceId: "speaker", kind: "audiooutput", label: "Alto-falante" },
    { deviceId: "camera", kind: "videoinput", label: "Câmera USB" },
  ] as MediaDeviceInfo[];
  try {
    await React.act(() =>
      root.render(
        <CallDeviceMenu kind="audio" devices={devices} value="" onChange={select}>
          <button onClick={mute}>Microfone</button>
        </CallDeviceMenu>,
      ),
    );
    const input = host.querySelector("select")!;
    expect(Array.from(input.options).map((option) => option.text)).toEqual([
      "Padrão do dispositivo",
      "Microfone USB",
    ]);
    await React.act(() => {
      input.value = "mic";
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(select).toHaveBeenCalledWith("mic");
    expect(mute).not.toHaveBeenCalled();
    await React.act(() => host.querySelector("button")!.click());
    expect(mute).toHaveBeenCalledOnce();
  } finally {
    await React.act(() => root.unmount());
  }
});
