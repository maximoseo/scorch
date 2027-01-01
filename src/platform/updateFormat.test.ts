import { describe, expect, it } from 'vitest';
import { escapeHtml, sanitizeNotes, pickUpdateNotes, canPresentUpdate } from './updateFormat';
import type { VersionManifest } from './updater';

const manifest = (over: Partial<VersionManifest> = {}): VersionManifest => ({
  versionCode: 2,
  versionName: '1.1.0',
  apkUrl: 'https://example.com/a.apk',
  sha256: 'a'.repeat(64),
  signerSha256: 'b'.repeat(64),
  notes: ['English note'],
  ...over,
});

describe('escapeHtml', () => {
  it('escapes HTML metacharacters from the remote feed', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(escapeHtml("a & b ' c")).toBe('a &amp; b &#39; c');
  });
});

describe('sanitizeNotes', () => {
  it('ignores anything that is not an array of strings', () => {
    expect(sanitizeNotes('not an array')).toEqual([]);
    expect(sanitizeNotes(null)).toEqual([]);
    expect(sanitizeNotes({ 0: 'x' })).toEqual([]);
    expect(sanitizeNotes(['ok', 5, null, 'two'])).toEqual(['ok', 'two']);
  });
});

describe('pickUpdateNotes', () => {
  it('prefers the localized notes per language', () => {
    const m = manifest({ notesHe: ['הערה'], notesEn: ['English note'] });
    expect(pickUpdateNotes(m, 'he')).toEqual(['הערה']);
    expect(pickUpdateNotes(m, 'en')).toEqual(['English note']);
  });

  it('falls back to notes when the localized list is missing or invalid', () => {
    expect(pickUpdateNotes(manifest(), 'he')).toEqual(['English note']);
    const m = manifest({ notesHe: 'bad' as unknown as string[] });
    expect(pickUpdateNotes(m, 'he')).toEqual(['English note']);
  });
});

describe('canPresentUpdate', () => {
  const free = { screen: 'menu' as const, overlayOpen: false, paused: false, resultShown: false, flying: false };
  it('presents only when the screen is free', () => {
    expect(canPresentUpdate(free)).toBe(true);
    expect(canPresentUpdate({ ...free, screen: 'battle' })).toBe(true);
    expect(canPresentUpdate({ ...free, screen: 'campaign' })).toBe(false);
    expect(canPresentUpdate({ ...free, screen: 'shop' })).toBe(false);
  });
  it('does not render broken manifest fields', () => {
    for (const value of [null, undefined, {}, 1]) expect(escapeHtml(value)).toBe('');
  });
  it('never replaces another open window or interrupts a shot', () => {
    expect(canPresentUpdate({ ...free, overlayOpen: true })).toBe(false);
    expect(canPresentUpdate({ ...free, paused: true })).toBe(false);
    expect(canPresentUpdate({ ...free, resultShown: true })).toBe(false);
    expect(canPresentUpdate({ ...free, flying: true })).toBe(false);
  });
});