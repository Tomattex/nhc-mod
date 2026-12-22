// The game's renderer (Pixi, on WebGPU or WebGL) as the log sees it: which one started and on
// which adapter, and WebGPU losing its device (a driver crash or reset: the game stops drawing).
// WebGL's lost contexts are caught by DebugHost for every canvas.
import { describeError, log, setDebugInfo } from "./debugLog.js";

export function watchGameRenderer(renderer, wantedWebGPU) {
  try {
    const device = renderer?.gpu?.device;
    if (!device) {
      log.info("gpu", `Game renderer: WebGL${wantedWebGPU ? " (WebGPU is on in the settings but did not start)" : ""}`);
      setDebugInfo("renderer", "WebGL");
      return;
    }
    const info = renderer.gpu.adapter?.info ?? {};
    const adapter = [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(" ") || "unknown adapter";
    log.info("gpu", `Game renderer: WebGPU (${adapter})`);
    setDebugInfo("renderer", `WebGPU (${adapter})`);
    device.lost?.then((lost) => {
      const text = `WebGPU device lost: ${lost?.reason ?? "unknown"}${lost?.message ? ` (${lost.message})` : ""}`;
      // "destroyed": the renderer was closed with its room or replay.
      if (lost?.reason === "destroyed") log.debug("gpu", text);
      else log.error("gpu", text);
    });
    device.addEventListener?.("uncapturederror", (event) => {
      log.warn("gpu", `WebGPU error: ${event.error?.message ?? event.error}`);
    });
  } catch (e) {
    log.warn("gpu", "Could not read the game renderer", describeError(e));
  }
}
