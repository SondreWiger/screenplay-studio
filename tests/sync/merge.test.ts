import { describe, it, expect } from 'vitest';
import { merge3, tokenize } from '@/lib/sync/merge';

describe('merge3', () => {
  const base = 'Mai walks into the cafe and sits by the window.';

  it('takes the only side that changed', () => {
    expect(merge3(base, base, 'X')).toEqual({ clean: true, text: 'X' });
    expect(merge3(base, 'Y', base)).toEqual({ clean: true, text: 'Y' });
  });

  it('merges edits to different words', () => {
    const ours = 'Mai storms into the cafe and sits by the window.';
    const theirs = 'Mai walks into the cafe and sits by the rainy window.';
    expect(merge3(base, ours, theirs)).toEqual({ clean: true, text: 'Mai storms into the cafe and sits by the rainy window.' });
  });

  it('merges an insertion at the start with an edit at the end', () => {
    const ours = 'Slowly, Mai walks into the cafe and sits by the window.';
    const theirs = 'Mai walks into the cafe and sits by the door.';
    expect(merge3(base, ours, theirs)).toEqual({ clean: true, text: 'Slowly, Mai walks into the cafe and sits by the door.' });
  });

  it('accepts the same change made on both sides', () => {
    const both = 'Mai runs into the cafe and sits by the window.';
    expect(merge3(base, both, both)).toEqual({ clean: true, text: both });
  });

  it('flags edits to the same word', () => {
    const r = merge3(base, 'Mai runs into the cafe and sits by the window.', 'Mai crawls into the cafe and sits by the window.');
    expect(r.clean).toBe(false);
  });

  it('flags two different insertions at the same point', () => {
    const r = merge3('Hello there.', 'Hello there. Bye.', 'Hello there. Ciao.');
    expect(r.clean).toBe(false);
  });

  it('flags a delete of a sentence the other side edited', () => {
    const r = merge3('One. Two. Three.', 'One. Three.', 'One. Two point five. Three.');
    expect(r.clean).toBe(false);
  });

  it('keeps inline tags as tokens', () => {
    expect(tokenize('a <b>bold</b> word')).toEqual(['a', ' ', '<b>', 'bold', '</b>', ' ', 'word']);
    const r = merge3('a bold word', 'a <b>bold</b> word', 'a bold word!');
    expect(r).toEqual({ clean: true, text: 'a <b>bold</b> word!' });
  });

  it('handles empty strings', () => {
    expect(merge3('', 'a', '')).toEqual({ clean: true, text: 'a' });
    expect(merge3('', 'a', 'b').clean).toBe(false);
  });
});
