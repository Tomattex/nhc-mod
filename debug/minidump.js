// What a crash dump (.dmp: a Windows minidump that Chromium's Crashpad writes when a process of
// NW.js crashes) says at a glance: which process crashed (browser, renderer, gpu-process...), the
// exception and the module (DLL) it happened in. Enough to tell a graphics driver crash from one in
// NW.js without opening the dump in a debugger. Works on a Buffer; null when it is not a minidump.

const STREAM_MODULE_LIST = 4;
const STREAM_EXCEPTION = 6;
const MODULE_SIZE = 108; // MINIDUMP_MODULE

export const EXCEPTION_NAMES = {
  0xC0000005: "access violation",
  0xC00000FD: "stack overflow",
  0xC0000409: "fast fail (a failed Chromium check or a stack buffer overrun)",
  0x80000003: "breakpoint (a failed Chromium check)",
  0xE0000008: "out of memory",
  0xC0000017: "out of memory",
  0xC000001D: "illegal instruction",
  0xC0000094: "integer division by zero",
  0xC0000374: "heap corruption",
  0xC0000602: "fail fast",
  0xE06D7363: "C++ exception",
};

// Crashpad's code for a dump saved while the process goes on (Chromium's DumpWithoutCrashing).
export const SIMULATED_CRASH = 0x0517A7ED;

const hex = (n, digits = 0) => `0x${n.toString(16).toUpperCase().padStart(digits, "0")}`;
const align4 = (n) => (n + 3) & ~3;

// A Crashpad annotation ("ptype" → "renderer"): stored as two length-prefixed strings, each
// NUL-terminated and aligned to 4 bytes.
export function readAnnotation(buf, key) {
  const needle = Buffer.alloc(4 + key.length + 1);
  needle.writeUInt32LE(key.length, 0);
  needle.write(key, 4, "latin1");
  let at = buf.indexOf(needle);
  while (at >= 0) {
    const valueAt = align4(at + 4 + key.length + 1);
    if (valueAt + 4 <= buf.length) {
      const length = buf.readUInt32LE(valueAt);
      if (length > 0 && length < 256 && valueAt + 4 + length <= buf.length) {
        const value = buf.toString("latin1", valueAt + 4, valueAt + 4 + length);
        if (/^[\x20-\x7E]+$/.test(value)) return value;
      }
    }
    at = buf.indexOf(needle, at + 1);
  }
  return null;
}

function streams(buf) {
  const count = buf.readUInt32LE(8);
  const dir = buf.readUInt32LE(12);
  const list = [];
  for (let i = 0; i < count && dir + 12 * (i + 1) <= buf.length; i++) {
    const at = dir + 12 * i;
    list.push({ type: buf.readUInt32LE(at), size: buf.readUInt32LE(at + 4), rva: buf.readUInt32LE(at + 8) });
  }
  return list;
}

function readModules(buf, rva) {
  const count = buf.readUInt32LE(rva);
  const modules = [];
  for (let i = 0; i < count; i++) {
    const at = rva + 4 + MODULE_SIZE * i;
    if (at + MODULE_SIZE > buf.length) break;
    const base = buf.readBigUInt64LE(at);
    const size = buf.readUInt32LE(at + 8);
    const nameRva = buf.readUInt32LE(at + 20);
    let name = "?";
    if (nameRva + 4 <= buf.length) {
      const bytes = buf.readUInt32LE(nameRva);
      name = buf.toString("utf16le", nameRva + 4, Math.min(buf.length, nameRva + 4 + bytes));
    }
    // VS_FIXEDFILEINFO starts at +24: signature, struct version, file version MS, file version LS.
    let version = null;
    if (buf.readUInt32LE(at + 24) === 0xFEEF04BD) {
      const ms = buf.readUInt32LE(at + 32);
      const ls = buf.readUInt32LE(at + 36);
      version = `${ms >>> 16}.${ms & 0xFFFF}.${ls >>> 16}.${ls & 0xFFFF}`;
    }
    modules.push({ base, size, name: name.split(/[\\/]/).pop(), path: name, version });
  }
  return modules;
}

// { process, product, version, simulated, exception: { code, name, address, module, moduleVersion, offset } }.
// simulated: nothing crashed (see SIMULATED_CRASH).
export function summarizeMinidump(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 32 || buf.toString("latin1", 0, 4) !== "MDMP") return null;
  const summary = {
    process: readAnnotation(buf, "ptype") ?? "browser",
    product: readAnnotation(buf, "prod"),
    version: readAnnotation(buf, "ver"),
    simulated: false,
    exception: null,
  };
  try {
    const list = streams(buf);
    const exceptionStream = list.find((s) => s.type === STREAM_EXCEPTION);
    const moduleStream = list.find((s) => s.type === STREAM_MODULE_LIST);
    if (exceptionStream && exceptionStream.rva + 32 <= buf.length) {
      const code = buf.readUInt32LE(exceptionStream.rva + 8);
      const address = buf.readBigUInt64LE(exceptionStream.rva + 24);
      const exception = { code: hex(code, 8), name: EXCEPTION_NAMES[code] ?? null, address: `0x${address.toString(16).toUpperCase()}`, module: null, moduleVersion: null, offset: null };
      if (moduleStream) {
        const module = readModules(buf, moduleStream.rva).find((m) => address >= m.base && address < m.base + BigInt(m.size));
        if (module) {
          exception.module = module.name;
          exception.moduleVersion = module.version;
          exception.offset = `0x${(address - module.base).toString(16).toUpperCase()}`;
        }
      }
      summary.exception = exception;
      summary.simulated = code === SIMULATED_CRASH;
    }
  } catch {
    // a truncated dump: what was read so far
  }
  return summary;
}

// "renderer process: access violation (0xC0000005) in nvwgf2umx.dll 31.0.15.5222 +0x5F3A2".
export function describeMinidump(summary) {
  if (!summary) return "not a readable minidump";
  let text = `${summary.process} process`;
  const e = summary.exception;
  if (!e) return `${text}: no exception recorded`;
  if (summary.simulated) return `${text}: no crash, a diagnostic report Chromium saved while running (${e.code})`;
  text += `: ${e.name ? `${e.name} (${e.code})` : `exception ${e.code}`}`;
  if (e.module) text += ` in ${e.module}${e.moduleVersion ? ` ${e.moduleVersion}` : ""} +${e.offset}`;
  else text += ` at ${e.address}`;
  return text;
}
