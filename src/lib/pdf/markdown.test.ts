import { describe, it, expect } from 'vitest';
import { parseMarkdown, pdfText } from './markdown';

describe('pdfText', () => {
  it('writes arrows as words and keeps the punctuation the font has', () => {
    expect(pdfText('Sable → Brannoc: rival')).toBe('Sable to Brannoc: rival');
    expect(pdfText('“Quotes” – dashes — ’ × ½ · é Ł')).toBe('“Quotes” – dashes — ’ × ½ · é Ł');
  });

  it('drops pictographs and symbols the font would draw wrongly', () => {
    expect(pdfText('Danger ⚠ ahead 🐉 ❦')).toBe('Danger ahead ');
    expect(pdfText('✓ done ★')).toBe('[x] done *');
  });
});

describe('parseMarkdown', () => {
  it('reads mentions as names and the editor’s ❦ dividers as ···', () => {
    const tree = parseMarkdown('Meet @[Sable](npc:n1).\n\n❦ · ❦\n\nThen go.');
    const text = JSON.stringify(tree);
    expect(text).toContain('Meet Sable.');
    expect(text).toContain('"value":"···"');
    expect(text).not.toContain('npc:n1');
  });

  it('reads tables', () => {
    const tree = parseMarkdown('| a | b |\n| - | - |\n| 1 | 2 |');
    expect(tree.children[0].type).toBe('table');
  });
});
