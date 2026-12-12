/** Bridge exposed by electron/preload.cjs; absent in a plain browser. */
export interface FontBridge {
  list(): Promise<{ ok: boolean; fonts: string[]; error?: string }>;
}

declare global {
  interface Window {
    karaokeFonts?: FontBridge;
  }
}

/** Font families installed on this computer; empty when the bridge is absent. */
export async function loadInstalledFonts(): Promise<string[]> {
  const bridge = typeof window !== 'undefined' ? window.karaokeFonts : undefined;
  if (!bridge) return [];
  try {
    const result = await bridge.list();
    return result?.ok && Array.isArray(result.fonts) ? result.fonts : [];
  } catch {
    return [];
  }
}

/** True when the desktop shell can list the fonts installed on this machine. */
export function fontBridgeAvailable(): boolean {
  return typeof window !== 'undefined' && !!window.karaokeFonts;
}
