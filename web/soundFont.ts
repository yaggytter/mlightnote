// Vite plugin that ships the SoundFont of the high-quality synth
// (APP_DESIGN.md §7.6 FR-PLAY-005). The file is not in the repository:
// whoever builds the site downloads it (soundfont/README.md). Without it
// the build still succeeds, and the app offers the built-in synth only.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

export const SOUNDFONT_FILE = path.resolve(import.meta.dirname, "../soundfont/GeneralUser-GS.sf2");
/** Static hosts limit the size of one file (Cloudflare Pages: 25 MiB). */
export const PART_BYTES = 16 * 1024 * 1024;

const VIRTUAL_ID = "virtual:soundfont";
const RESOLVED_ID = `\0${VIRTUAL_ID}`;

export interface SoundFontPart {
  fileName: string;
  data: Buffer;
}

/** Throws unless the bytes are a SoundFont 2 file (not, say, a saved web page). */
export function assertSoundFont(data: Buffer, file: string): void {
  const isSoundFont = data.length > 12 && data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "sfbk";
  if (!isSoundFont) throw new Error(`${file} is not a SoundFont (.sf2) file. Download it again: see soundfont/README.md`);
}

/** Splits the file into parts whose names change with its content, so they can be cached for good. */
export function splitSoundFont(data: Buffer, partBytes = PART_BYTES): SoundFontPart[] {
  const hash = createHash("sha256").update(data).digest("hex").slice(0, 8);
  return Array.from({ length: Math.ceil(data.length / partBytes) }, (_, i) => ({
    fileName: `assets/soundfont-${hash}.${i + 1}.bin`,
    data: data.subarray(i * partBytes, (i + 1) * partBytes),
  }));
}

export function soundFont(file = SOUNDFONT_FILE): Plugin {
  let base = "/";
  let parts: SoundFontPart[] = [];
  let bytes = 0;
  return {
    name: "mlightnote:soundfont",
    configResolved(config) {
      base = config.base;
      if (!existsSync(file)) {
        if (config.command === "build") config.logger.warn("soundfont/GeneralUser-GS.sf2 not found: building without the high-quality synth (soundfont/README.md)");
        return;
      }
      const data = readFileSync(file);
      assertSoundFont(data, file);
      parts = splitSoundFont(data);
      bytes = data.length;
    },
    resolveId: (id) => (id === VIRTUAL_ID ? RESOLVED_ID : undefined),
    load(id) {
      if (id !== RESOLVED_ID) return undefined;
      const asset = parts.length > 0 ? { bytes, urls: parts.map((p) => base + p.fileName) } : null;
      return `export default ${JSON.stringify(asset)};`;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const part = parts.find((p) => req.url === base + p.fileName);
        if (!part) return next();
        res.setHeader("Content-Type", "application/octet-stream");
        res.end(part.data);
      });
    },
    generateBundle() {
      for (const part of parts) this.emitFile({ type: "asset", fileName: part.fileName, source: part.data });
    },
  };
}
