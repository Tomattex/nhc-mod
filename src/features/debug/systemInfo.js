// What the window adds to the log and the crash reports: the GPU, the screen and the settings
// that matter when the client crashes (renderer, window). Never the auth key, names or passwords.

// The graphics card and driver as Chromium sees them, e.g.
// "ANGLE (NVIDIA, NVIDIA GeForce GTX 1060 Direct3D11 vs_5_0 ps_5_0, D3D11)".
export function readGpu() {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (!gl) return "WebGL is not available (no GPU acceleration)";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    const vendor = ext ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) : "";
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return vendor && !renderer.includes(vendor) ? `${renderer} (${vendor})` : renderer;
  } catch (e) {
    return `unknown (${e?.message ?? e})`;
  }
}

export function readScreen() {
  return `${screen.width}x${screen.height} at ${window.devicePixelRatio}x, window ${window.innerWidth}x${window.innerHeight}`;
}

// The settings worth knowing when looking at a crash, as one line.
export function settingsSummary(player) {
  if (!player) return null;
  const r = player.renderer ?? {};
  const plugins = Object.entries(player.addons?.plugins ?? {}).filter(([, saved]) => saved?.enabled).map(([name]) => name);
  const parts = [
    `WebGPU ${r.webGPU ? "on" : "off"}`,
    `display ${r.displayMode ?? "?"}`,
    `game resolution ${r.resolution ?? "?"}`,
    `window ${r.windowResolution ?? "?"}`,
    `scale ${r.resolutionScale ?? 1}`,
    `target FPS ${r.targetFPS ?? "?"}`,
    `extrapolation ${player.extrapolation ?? 0}`,
    `theme ${player.theme ?? "?"}`,
    `language ${player.language ?? "?"}`,
    `clips ${player.clips?.enabled ? "on" : "off"}`,
    `Discord ${player.discord?.enabled ? "on" : "off"}`,
    `custom CSS ${player.customCss?.enabled && player.customCss?.code?.trim() ? "on" : "off"}`,
    `plugins: ${plugins.length ? plugins.join(", ") : "none"}`,
  ];
  return parts.join(", ");
}
