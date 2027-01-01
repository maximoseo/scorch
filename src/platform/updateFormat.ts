import type { Lang } from '../i18n';
import type { VersionManifest } from './updater';

/** Escape remote feed text before it goes into innerHTML. */
export function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Keep only a genuine array of strings from the remote feed. */
export function sanitizeNotes(notes: unknown): string[] {
  if (!Array.isArray(notes)) return [];
  return notes.filter((n): n is string => typeof n === 'string');
}

/** Pick localized notes: he -> notesHe ?? notes, en -> notesEn ?? notes. */
export function pickUpdateNotes(m: VersionManifest, lang: Lang): string[] {
  const localized = lang === 'he' ? m.notesHe : m.notesEn;
  const chosen = sanitizeNotes(localized).length > 0 ? localized : m.notes;
  return sanitizeNotes(chosen);
}

export interface UpdateContext {
  overlayOpen: boolean;
  paused: boolean;
  resultShown: boolean;
  flying: boolean;
}

/**
 * An update dialog must never replace another open window (pause/result/shop/
 * weapons) or interrupt a shell in flight. It waits until the screen is free.
 */
export function canPresentUpdate(ctx: UpdateContext): boolean {
  return !ctx.overlayOpen && !ctx.paused && !ctx.resultShown && !ctx.flying;
}
