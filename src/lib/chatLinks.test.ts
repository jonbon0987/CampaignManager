import { describe, it, expect, vi, afterEach } from 'vitest';
import { googleLinksIn, withLinkedDocs, type ChatTurn } from './chatLinks';

const id = (c: string) => c.repeat(20);
const link = (c: string) => `https://docs.google.com/document/d/${id(c)}/edit?usp=sharing`;
const user = (content: string): ChatTurn => ({ role: 'user', content });
const bot = (content: string): ChatTurn => ({ role: 'assistant', content });

/** Google answers every doc with `text`. */
function google(text: string, contentType = 'text/plain; charset=utf-8') {
  const fetchMock = vi.fn().mockImplementation(async () => new Response(text, { status: 200, headers: { 'content-type': contentType } }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
afterEach(() => { vi.unstubAllGlobals(); });

describe('googleLinksIn', () => {
  it('finds links without the punctuation around them', () => {
    expect(googleLinksIn(`See (${link('a')}), and [notes](${link('b')}).`)).toEqual([link('a'), link('b')]);
    expect(googleLinksIn(`docs.google.com/document/d/${id('a')}.`)).toEqual([`https://docs.google.com/document/d/${id('a')}`]);
  });
  it('stays quick on a link with a very long run of punctuation', () => {
    const start = performance.now();
    expect(googleLinksIn(`docs.google.com/${'!'.repeat(200_000)}a`)).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(1000);
  });
  it('leaves other links alone', () => {
    expect(googleLinksIn('https://example.com/a and docs.google.com')).toEqual([]);
  });
});

describe('withLinkedDocs', () => {
  it('changes nothing when there are no links', async () => {
    const fetchMock = google('x');
    const messages = [user('Hello')];
    expect(await withLinkedDocs(messages, 'SYS', 100)).toEqual({ messages, system: 'SYS' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('puts the doc beside the message that links it, for follow-ups too', async () => {
    google('Salt and bone.');
    const out = await withLinkedDocs([user(`Read ${link('a')}`), bot('Done.'), user('Who rules it?')], 'SYS', 100);
    expect(out.messages[0].content).toContain('Salt and bone.');
    expect(out.messages[2].content).toBe('Who rules it?');
    expect(out.system).toMatch(/^SYS[\s\S]*LINKED GOOGLE DOCS/);
  });

  it('reads a doc linked twice once, at its latest mention, and ignores the assistant’s links', async () => {
    const fetchMock = google('Salt.');
    const out = await withLinkedDocs([user(link('a')), bot(link('b')), user(`Again: ${link('a')}`)], 'SYS', 100);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(out.messages[0].content).toBe(link('a'));
    expect(out.messages[2].content).toContain('Salt.');
  });

  it('passes on why a doc can’t be read instead of failing', async () => {
    google('<html>Sign in</html>', 'text/html');
    const out = await withLinkedDocs([user(link('a'))], 'SYS', 100);
    expect(out.messages[0].content).toContain('isn’t shared');
    expect(out.messages[0].content).not.toContain('Sign in');
  });

  it('says so for Google files that aren’t Docs, without a request', async () => {
    const fetchMock = google('x');
    const out = await withLinkedDocs([user(`https://docs.google.com/spreadsheets/d/${id('a')}/edit`)], 'SYS', 100);
    expect(out.messages[0].content).toContain('Only Google Docs links');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('caps how many docs and how much text it reads', async () => {
    const fetchMock = google('0123456789');
    const out = await withLinkedDocs([user(['a', 'b', 'c', 'd'].map(link).join(' '))], 'SYS', 15);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(out.messages[0].content).toContain('only the first 5 of 10 characters');
    expect(out.messages[0].content).toContain('Only the 3 most recently');
  });
});
