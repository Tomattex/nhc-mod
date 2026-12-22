// The resolutions the system reports for the screen, to offer them in Settings > Display.
// Only read: the client never changes the display mode (see utils/resolutions.js).

// Singleton to persist FFI functions and avoid expensive reloads
function getWin32API() {
    if (typeof window === 'undefined' || typeof window.nw === 'undefined') return null;

    if (!window.__haxball_ffi) {
        try {
            const { ffi, Def } = window.require('win32-api');
            const dlly = ffi.load('user32.dll');

            // Define EnumDisplaySettingsW manually using LPVOID for the buffer
            // This prevents registering complex structures in Koffi (preventing Duplicate type errors)
            let EnumDisplaySettingsW;
            try {
               EnumDisplaySettingsW = dlly.func('EnumDisplaySettingsW', Def.BOOL, [Def.WString, Def.DWORD, Def.LPVOID]);
            } catch {
               EnumDisplaySettingsW = dlly.EnumDisplaySettingsW;
            }

            window.__haxball_ffi = { EnumDisplaySettingsW };
        } catch (err) {
            console.error("[Resolution] FFI Initialization failed:", err);
            return null;
        }
    }
    return window.__haxball_ffi;
}

/**
 * DEVMODEW Layout (Manual offsets for maximum stability):
 * dmSize: Offset 36 (2 bytes / WORD)
 * dmPelsWidth: Offset 172 (4 bytes / DWORD)
 * dmPelsHeight: Offset 176 (4 bytes / DWORD)
 */
function createDevModeBuffer() {
    const { Buffer } = window.require('buffer');
    const buf = Buffer.alloc(220); // Standard DEVMODEW size
    buf.writeUInt16LE(220, 36);    // Initialize dmSize
    return buf;
}

// ["1920x1080", ...]; [] when the system does not tell (Android, a browser, no xrandr...).
export async function getSupportedResolutions() {
  const isNw = typeof window.nw !== 'undefined';
  if (!isNw) return [];

  const process = window.require('process');
  const child_process = window.require('child_process');

  if (process.platform === 'win32') {
    const api = getWin32API();
    if (!api) return [];

    try {
      const { EnumDisplaySettingsW } = api;
      const dm = createDevModeBuffer();

      const resolutions = new Set();
      let i = 0;
      while (EnumDisplaySettingsW(null, i, dm)) {
        const w = dm.readUInt32LE(172);
        const h = dm.readUInt32LE(176);
        resolutions.add(`${w}x${h}`);
        i++;
      }
      return Array.from(resolutions);
    } catch (err) {
      console.error("[Resolution] Failed to get native resolutions:", err);
      return [];
    }
  } else if (process.platform === 'linux') {
    // On Wayland xrandr only sees Xwayland's modes, or is missing: whatever it lists is a bonus.
    return new Promise((resolve) => {
      try {
        child_process.exec('xrandr', { timeout: 3000 }, (error, stdout) => {
          if (error || typeof stdout !== 'string') return resolve([]);
          const resolutions = new Set();
          stdout.split('\n').forEach(line => {
            const match = line.match(/^\s+(\d+x\d+)/);
            if (match) resolutions.add(match[1]);
          });
          resolve(Array.from(resolutions));
        });
      } catch {
        resolve([]);
      }
    });
  }
  return [];
}
