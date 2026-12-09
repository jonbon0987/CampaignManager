import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchGoogleDoc, googleDocExportUrl, googleDocId, googleDocTitle } from './googleDocs';
import { parseGoogleDocsUrl } from './documentImport';

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789-abcd';

describe('googleDocId', () => {
  it('reads the id from the links Google gives out', () => {
    expect(googleDocId(`https://docs.google.com/document/d/${ID}/edit?usp=sharing`)).toBe(ID);
    expect(googleDocId(`  https://docs.google.com/document/d/${ID}  `)).toBe(ID);
    expect(googleDocId(`https://docs.google.com/document/u/0/d/${ID}/edit#heading=h.1`)).toBe(ID);
    expect(googleDocId(`http://docs.google.com/document/d/${ID}/`)).toBe(ID);
  });

  it('turns down links to anywhere but docs.google.com', () => {
    expect(googleDocId(`https://docs.google.com.evil.example/document/d/${ID}`)).toBeNull();
    expect(googleDocId(`https://evil.example/document/d/${ID}`)).toBeNull();
    expect(googleDocId(`https://evil.example/?u=https://docs.google.com/document/d/${ID}`)).toBeNull();
    expect(googleDocId(`https://docs.google.com@evil.example/document/d/${ID}`)).toBeNull();
    expect(googleDocId(`ftp://docs.google.com/document/d/${ID}`)).toBeNull();
    expect(googleDocId(`file:///document/d/${ID}`)).toBeNull();
  });

  it('turns down other Google files, odd ids and things that aren’t links', () => {
    expect(googleDocId(`https://docs.google.com/spreadsheets/d/${ID}/edit`)).toBeNull();
    expect(googleDocId('https://docs.google.com/document/d/short')).toBeNull();
    expect(googleDocId(`https://docs.google.com/document/d/${'a'.repeat(201)}`)).toBeNull();
    expect(googleDocId('https://docs.google.com/document/d/..%2F..%2Fadmin1234')).toBeNull();
    expect(googleDocId('https://docs.google.com/document/d/abc.def.ghijk')).toBeNull();
    expect(googleDocId(`docs.google.com/document/d/${ID}`)).toBeNull();
    expect(googleDocId('')).toBeNull();
  });
});

describe('googleDocExportUrl', () => {
  it('asks Google for the doc as plain text', () => {
    expect(googleDocExportUrl(ID)).toBe(`https://docs.google.com/document/d/${ID}/export?format=txt`);
  });
});

describe('parseGoogleDocsUrl', () => {
  it('takes a Google Docs link and turns down anything else', () => {
    expect(parseGoogleDocsUrl(` https://docs.google.com/document/d/${ID}/edit `)).toEqual({
      kind: 'gdocs-url', payload: `https://docs.google.com/document/d/${ID}/edit`,
    });
    expect(() => parseGoogleDocsUrl(`https://docs.google.com.evil.example/document/d/${ID}`)).toThrow('That doesn\'t look like a Google Docs URL.');
  });
});

describe('googleDocTitle', () => {
  it('reads the title as written, not the stripped-down file name', () => {
    expect(googleDocTitle(`attachment; filename="TheAmberWaste.txt"; filename*=UTF-8''The%20Amber%20Waste.txt`)).toBe('The Amber Waste');
    expect(googleDocTitle(`attachment; filename*=UTF-8''Caf%C3%A9%20v1.2.txt; filename="Cafev1.2.txt"`)).toBe('Café v1.2');
  });

  it('is null when there is no title to read', () => {
    expect(googleDocTitle(null)).toBeNull();
    expect(googleDocTitle('attachment; filename="x.txt"')).toBeNull();
    expect(googleDocTitle(`attachment; filename*=UTF-8''%E0%A4%A.txt`)).toBeNull();
  });
});

describe('fetchGoogleDoc', () => {
  const LINK = `https://docs.google.com/document/d/${ID}/edit?usp=sharing`;
  const answer = (body: string, status: number, headers: Record<string, string>) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(body, { status, headers }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  afterEach(() => { vi.unstubAllGlobals(); });

  it('returns the doc’s title and text', async () => {
    const fetchMock = answer('Salt and bone.', 200, {
      'content-type': 'text/plain; charset=utf-8',
      'content-disposition': `attachment; filename="TheAmberWaste.txt"; filename*=UTF-8''The%20Amber%20Waste.txt`,
    });
    expect(await fetchGoogleDoc(LINK)).toEqual({ title: 'The Amber Waste', text: 'Salt and bone.' });
    expect(fetchMock).toHaveBeenCalledWith(googleDocExportUrl(ID));
  });

  it('never reads a sign-in page as the doc', async () => {
    answer('<html>Sign in</html>', 200, { 'content-type': 'text/html; charset=utf-8' });
    await expect(fetchGoogleDoc(LINK)).rejects.toThrow('isn’t shared');
  });

  it('says what to do when Google turns the request down', async () => {
    answer('', 401, {});
    await expect(fetchGoogleDoc(LINK)).rejects.toThrow('Anyone with the link');
    answer('', 404, {});
    await expect(fetchGoogleDoc(LINK)).rejects.toThrow('couldn’t find that doc');
  });

  it('sends nothing for a link that isn’t a Google Doc', async () => {
    const fetchMock = answer('', 200, {});
    await expect(fetchGoogleDoc('https://evil.example/document/d/' + ID)).rejects.toThrow('doesn’t look like');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
