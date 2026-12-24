/// <reference types="vite/client" />

/** The SoundFont shipped with this build, or null (web/soundFont.ts). */
declare module "virtual:soundfont" {
  const asset: { bytes: number; urls: string[] } | null;
  export default asset;
}
