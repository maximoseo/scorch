/**
 * OTA updater for the Scorch Android shell.
 *
 * MainActivity exposes a `ScorchNative` JavaScript bridge. An update is accepted only
 * when the published versionCode is higher than the installed one AND the published
 * signer matches the release certificate already installed on the device.
 */
export interface VersionManifest {
  packageName?: string;
  versionCode: number;
  versionName: string;
  apkUrl: string;
  sha256: string;
  signerSha256: string;
  notes: string[];
  notesHe?: string[];
  notesEn?: string[];
  author?: string;
  sizeBytes?: number;
}

export interface NativeBridge {
  getVersionCode(): number;
  getVersionName(): string;
  getSignerSha256(): string;
  /** Returns "ok" when accepted and download started, or a rejection reason string. */
  downloadAndInstall(url: string, sha256: string, signerSha256: string): string | void;
}

export const OTA_URL = 'https://apk-download.maximo-seo.ai/scorch/version.json';

declare global {
  interface Window {
    ScorchNative?: NativeBridge;
  }
}

export function nativeBridge(): NativeBridge | null {
  const w = window as unknown as { ScorchNative?: NativeBridge };
  return w.ScorchNative ?? null;
}

export interface UpdateCheck {
  status: 'update' | 'current' | 'unavailable' | 'rejected';
  manifest?: VersionManifest;
  reason?: string;
}

export async function checkForUpdate(): Promise<UpdateCheck> {
  const bridge = nativeBridge();
  if (!bridge) return { status: 'unavailable', reason: 'Updates are delivered to the installed app.' };
  let installedCode = 0;
  let signer = '';
  try {
    installedCode = Number(bridge.getVersionCode()) || 0;
    signer = String(bridge.getSignerSha256() || '').toLowerCase();
  } catch {
    return { status: 'unavailable', reason: 'Android could not read the installed version.' };
  }
  if (!Number.isSafeInteger(installedCode) || installedCode <= 0 || !/^[a-f0-9]{64}$/.test(signer)) {
    return { status: 'unavailable', reason: 'Android could not confirm the installed version and signer.' };
  }
  try {
    const res = await fetch(OTA_URL, { cache: 'no-store' });
    if (!res.ok) return { status: 'unavailable', reason: `version.json returned ${res.status}` };
    const m = (await res.json()) as VersionManifest;
    if (typeof m.versionCode !== 'number' || !m.apkUrl || !/^https:\/\//.test(m.apkUrl)) {
      return { status: 'rejected', reason: 'Malformed version.json' };
    }
    if (m.versionCode <= installedCode) return { status: 'current', manifest: m };
    if (String(m.signerSha256).toLowerCase() !== signer) {
      return { status: 'rejected', reason: 'Signer does not match the installed release key' };
    }
    return { status: 'update', manifest: m };
  } catch (err) {
    return { status: 'unavailable', reason: err instanceof Error ? err.message : 'Network error' };
  }
}
