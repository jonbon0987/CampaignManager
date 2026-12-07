import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const signedUrls = vi.hoisted(() => vi.fn());
const upload = vi.hoisted(() => vi.fn());
vi.mock('./db', () => ({ EntityImages: { signedUrls, upload } }));
vi.mock('./apiClient', () => ({ authHeaders: async () => ({ 'Content-Type': 'application/json' }) }));

import {
  NO_EXTRA_PEOPLE, NO_WRITING, PICTURE_STYLES, REALISTIC_REFUSED, composePrompt, findReferences, generatePicture, labelReferences, mentionedSubjects, pictureBrief,
  pictureSubjects, plainText, takesPlaces, type PictureSubject,
} from './pictureGeneration';

const person = (id: string, name: string, image: string | null = `u/${id}.webp`, note?: string): PictureSubject =>
  ({ id, kind: 'npc', name, image, note });
const place = (id: string, name: string, image: string | null = `u/${id}.webp`, note?: string): PictureSubject =>
  ({ id, kind: 'location', name, image, note });

describe('plainText', () => {
  it('drops markdown and @-mentions to their names', () => {
    expect(plainText('**Bold** words about @[Kutter](pc:p1).', 100)).toBe('Bold words about Kutter.');
  });

  it('cuts at a sentence end when the text is long', () => {
    expect(plainText('First sentence here. Second sentence that runs on.', 30)).toBe('First sentence here.');
  });
});

describe('mentionedSubjects', () => {
  it('collects PC, NPC and place mentions once each, skipping other kinds', () => {
    expect(mentionedSubjects('@[Kutter](pc:p1) meets @[Vex](npc:n1) at @[Inn](location:l1) for @[Lore](lore:x1).', 'Again @[Vex](npc:n1)'))
      .toEqual(['p1', 'n1', 'l1']);
  });
});

describe('pictureBrief', () => {
  it('makes an NPC a realistic portrait with their own portrait as the first reference', () => {
    const b = pictureBrief({ kind: 'npc', record: { id: 'n1', name: 'Vex', role: 'fence', description: 'A wiry tiefling who owes @[Kutter](pc:p1) a favor.' } });
    expect(b).toEqual({
      kind: 'npc', style: 'realistic', shape: 'portrait', framing: 'close', selfId: 'n1',
      prompt: 'Portrait of Vex, fence. A wiry tiefling who owes Kutter a favor.',
      subjectIds: ['p1'],
    });
  });

  it('makes a PC a portrait from race, class and background', () => {
    const b = pictureBrief({ kind: 'pc', record: { id: 'p1', character_name: 'Kutter', race: 'Half-orc', class: 'Ranger', background: 'Raised by wolves.' } });
    expect(b.prompt).toBe('Portrait of Kutter, Half-orc Ranger. Raised by wolves.');
    expect(b.selfId).toBe('p1');
    expect(b.framing).toBe('close');
  });

  it('makes a place a wide old map, with its own picture as the first reference', () => {
    const b = pictureBrief({ kind: 'location', record: { id: 'l1', name: 'Saltmarsh', location_type: 'faction_hq', region: 'the Azure Coast', description: 'A fishing town.' } });
    expect(b).toMatchObject({ style: 'map', shape: 'wide', selfId: 'l1', prompt: 'Map of Saltmarsh, a faction hq in the Azure Coast. A fishing town.' });
  });

  it('shows an item on its own, square', () => {
    const b = pictureBrief({ kind: 'item', record: { name: 'Frostbrand', item_type: 'weapon', rarity: 'very_rare', description: null } });
    expect(b).toMatchObject({ style: 'realistic', shape: 'square', prompt: 'Frostbrand, a very rare weapon, shown on its own against a plain dark background.' });
  });

  it('makes a scene a wide picture from its read-aloud, with the people it mentions', () => {
    const b = pictureBrief({ kind: 'scene', record: { title: 'The Drowned Bell', read_aloud: '@[Vex](npc:n1) rings the bell.', summary: 'ignored', content: null } });
    expect(b).toMatchObject({ style: 'realistic', shape: 'wide', prompt: 'The Drowned Bell. Vex rings the bell.', subjectIds: ['n1'] });
  });

  it('makes a session a wide realistic picture from its recap, with the people and places it links', () => {
    const b = pictureBrief({ kind: 'session', record: { title: 'Fire at the Docks', summary: '@[Kutter](pc:p1) set fire to @[the Rusty Anchor](location:l1).' } });
    expect(b).toEqual({
      kind: 'session', style: 'realistic', shape: 'wide',
      prompt: 'Fire at the Docks. Kutter set fire to the Rusty Anchor.',
      subjectIds: ['p1', 'l1'],
    });
  });
});

describe('takesPlaces', () => {
  it('sends a place’s picture with scenes, sessions and places, but not portraits or items', () => {
    expect(['scene', 'session', 'location'].every(k => takesPlaces(k as never))).toBe(true);
    expect(['npc', 'pc', 'item'].some(k => takesPlaces(k as never))).toBe(false);
  });
});

describe('pictureSubjects', () => {
  it('turns PCs, NPCs and places into subjects with a note on who or what they are', () => {
    expect(pictureSubjects(
      [{ id: 'p1', character_name: 'Kutter', race: 'Half-orc', class: 'Ranger', portrait_path: 'a.webp' }],
      [{ id: 'n1', name: 'Vex', role: null, portrait_path: null }],
      [{ id: 'l1', name: 'The Rusty Anchor', location_type: 'tavern_inn', map_path: 'm.webp' }],
    )).toEqual([
      { id: 'p1', kind: 'pc', name: 'Kutter', note: 'Half-orc Ranger', image: 'a.webp' },
      { id: 'n1', kind: 'npc', name: 'Vex', note: undefined, image: null },
      { id: 'l1', kind: 'location', name: 'The Rusty Anchor', note: 'tavern inn', image: 'm.webp' },
    ]);
  });
});

describe('findReferences', () => {
  const kutter = person('p1', 'Kutter Ironfist');
  const vex = person('n1', 'Vex');
  const mara = person('n2', 'Mara');
  const noPic = person('n3', 'Old Tom', null);

  it('puts the record’s own portrait first, then the people it was given, then names in the text', () => {
    const got = findReferences('Mara and Kutter argue', ['n1'], [kutter, vex, mara], 'p1');
    expect(got.map(p => p.id)).toEqual(['p1', 'n1', 'n2']);
  });

  it('orders named people by where they first appear', () => {
    expect(findReferences('Vex hands Mara the map', [], [mara, vex]).map(p => p.id)).toEqual(['n1', 'n2']);
  });

  it('leaves out people with no portrait', () => {
    expect(findReferences('Old Tom and Vex', ['n3'], [noPic, vex]).map(p => p.id)).toEqual(['n1']);
  });

  it('matches whole words only, ignoring case', () => {
    expect(findReferences('the vortex spins; MARA watches', [], [vex, mara]).map(p => p.id)).toEqual(['n2']);
  });

  it('matches a first name no one else shares', () => {
    expect(findReferences('Kutter draws his bow', [], [kutter]).map(p => p.id)).toEqual(['p1']);
    const twin = person('p2', 'Kutter Stonefist');
    expect(findReferences('Kutter draws his bow', [], [kutter, twin])).toEqual([]);
  });

  it('sends at most four', () => {
    const many = ['Ana', 'Bea', 'Cal', 'Dov', 'Eli'].map((n, i) => person(`x${i}`, n));
    expect(findReferences('Ana Bea Cal Dov Eli', [], many)).toHaveLength(4);
  });

  describe('places', () => {
    const anchor = place('l1', 'The Rusty Anchor', 'u/l1.webp', 'tavern');
    const docks = place('l2', 'Harbor District');
    const people = ['Ana', 'Bea', 'Cal', 'Dov'].map((n, i) => person(`x${i}`, n));

    it('sends the place it was given after the people', () => {
      expect(findReferences('Vex waits', ['l1', 'n1'], [anchor, vex]).map(p => p.id)).toEqual(['n1', 'l1']);
    });

    it('finds a place named in the text by its whole name only', () => {
      expect(findReferences('Vex drinks at the rusty anchor', [], [vex, anchor]).map(p => p.id)).toEqual(['n1', 'l1']);
      expect(findReferences('Vex walks the harbor', [], [vex, docks]).map(p => p.id)).toEqual(['n1']);
    });

    it('keeps a slot for the place, so four people become three', () => {
      const got = findReferences('Ana Bea Cal Dov at The Rusty Anchor', [], [...people, anchor]);
      expect(got.map(p => p.id)).toEqual(['x0', 'x1', 'x2', 'l1']);
    });

    it('sends one place at most: the first it was given or found', () => {
      expect(findReferences('Harbor District, then The Rusty Anchor', ['l1'], [anchor, docks]).map(p => p.id)).toEqual(['l1']);
      expect(findReferences('Harbor District, then The Rusty Anchor', [], [anchor, docks]).map(p => p.id)).toEqual(['l2']);
    });

    it('puts a place’s own picture first when the picture is of that place', () => {
      expect(findReferences('Map of Harbor District, where Vex lives', [], [vex, anchor, docks], 'l2').map(p => p.id)).toEqual(['l2', 'n1']);
    });

    it('sends no place when told not to (a portrait or an item)', () => {
      expect(findReferences('Vex at The Rusty Anchor', ['l1'], [vex, anchor], 'n1', false).map(p => p.id)).toEqual(['n1']);
    });

    it('leaves out a place with no picture', () => {
      expect(findReferences('Vex at The Rusty Anchor', ['l1'], [vex, place('l1', 'The Rusty Anchor', null)]).map(p => p.id)).toEqual(['n1']);
    });
  });
});

describe('labelReferences and composePrompt', () => {
  it('says who each reference shows, in order', () => {
    expect(labelReferences([person('p1', 'Kutter', 'k', 'half-orc ranger'), person('n1', 'Vex')])).toBe(
      'Reference image 1 shows Kutter (half-orc ranger). Reference image 2 shows Vex. Keep each of them looking as they do in their reference image: the same face, hair, build and clothing. Show them in the style described below, not the art style of their reference image.',
    );
    expect(labelReferences([])).toBe('');
  });

  it('says a place’s picture sets the scene, without copying a map’s viewpoint or style', () => {
    const text = labelReferences([person('p1', 'Kutter'), place('l1', 'The Rusty Anchor', 'a', 'tavern')]);
    expect(text).toMatch(/^Reference image 1 shows Kutter\. Keep each of them looking as they do/);
    expect(text).toMatch(/Reference image 2 shows The Rusty Anchor \(tavern\)\. This is where the picture is set: take the look of the place from it/);
    expect(text).toMatch(/map seen from above or a painting, so do not copy its viewpoint or art style\.$/);
  });

  it('labels a place’s own picture first, then the people', () => {
    const text = labelReferences([place('l1', 'Saltmarsh'), person('n1', 'Vex')]);
    expect(text).toMatch(/^Reference image 1 shows Saltmarsh\. This is where the picture is set/);
    expect(text).toMatch(/Reference image 2 shows Vex\. Keep each of them looking/);
  });

  it('puts the labels, the picture and the style together', () => {
    const text = composePrompt('Vex at the docks', 'ink', [person('n1', 'Vex')]);
    expect(text.split('\n\n')).toEqual([
      expect.stringMatching(/^Reference image 1 shows Vex\./),
      'Vex at the docks',
      'Pen-and-ink sketch with a light wash, on aged paper.',
      NO_EXTRA_PEOPLE,
      NO_WRITING,
    ]);
  });

  it('frames a portrait as asked, and leaves other pictures to the description', () => {
    expect(composePrompt('Vex', 'painted', [], 'close').split('\n\n')[1]).toMatch(/^Close-up head-and-shoulders portrait/);
    expect(composePrompt('Vex', 'painted', [], 'full').split('\n\n')[1]).toMatch(/^Full-length figure/);
    expect(composePrompt('The docks', 'painted', []).split('\n\n')).toHaveLength(4);
  });

  it('keeps other people out unless the description asks for them', () => {
    const parts = composePrompt('Portrait of Vex, fence.', 'realistic', [], 'close').split('\n\n');
    expect(parts.at(-2)).toBe(NO_EXTRA_PEOPLE);
    expect(NO_EXTRA_PEOPLE).toMatch(/no other people/);
    expect(NO_EXTRA_PEOPLE).toMatch(/unless the description asks for them/);
  });

  it('asks for no names or other writing in the picture', () => {
    expect(NO_WRITING).toMatch(/no names/);
    expect(composePrompt('Portrait of Vex, fence.', 'painted', []).endsWith(NO_WRITING)).toBe(true);
  });

  it('has a realistic style that keeps to a medieval world', () => {
    expect(PICTURE_STYLES[0].id).toBe('realistic');
    const words = composePrompt('Vex at the docks', 'realistic', []).split('\n\n')[1];
    expect(words).toMatch(/^Photorealistic/);
    expect(words).toMatch(/nothing modern/);
    expect(words).toMatch(/film makeup/);
  });

  it('has a high fantasy style', () => {
    expect(composePrompt('Vex on a cliff', 'high-fantasy', []).split('\n\n')).toEqual(['Vex on a cliff', expect.stringMatching(/^Epic high fantasy art/), NO_EXTRA_PEOPLE, NO_WRITING]);
  });

  it('keeps the whole thing within the limit', () => {
    expect(composePrompt('x '.repeat(3000), 'painted', []).length).toBeLessThanOrEqual(2000);
  });
});

describe('generatePicture', () => {
  beforeEach(() => {
    signedUrls.mockResolvedValue(new Map([['u/n1.webp', 'https://signed/n1']]));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

  it('sends the portraits as references and returns the picture', async () => {
    const calls: { url: string; body?: string }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body as string | undefined });
      if (url === 'https://signed/n1') return new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' }));
      return new Response(JSON.stringify({ image: btoa('PNG!'), type: 'image/png' }), { status: 200 });
    }));

    const { blob, used, backup } = await generatePicture({ prompt: 'Vex at the docks', style: 'painted', shape: 'wide', subjects: [person('n1', 'Vex')] });

    expect(used.map(p => p.id)).toEqual(['n1']);
    expect(backup).toBe(false);
    expect(blob.type).toBe('image/png');
    expect(await blob.text()).toBe('PNG!');
    const sent = JSON.parse(calls.find(c => c.url === '/api/generate-image')!.body!);
    expect(sent.shape).toBe('wide');
    expect(sent.references).toEqual([{ data: btoa(String.fromCharCode(1, 2, 3)), type: 'image/webp' }]);
    expect(sent.prompt).toMatch(/^Reference image 1 shows Vex\./);
  });

  it('drops a reference that won’t load, so the labels still match', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === 'https://signed/n1') return new Response('nope', { status: 404 });
      return new Response(JSON.stringify({ image: btoa('x'), type: 'image/png', echo: init?.body }), { status: 200 });
    }));
    const { used } = await generatePicture({ prompt: 'Vex', style: 'painted', shape: 'square', subjects: [person('n1', 'Vex')] });
    expect(used).toEqual([]);
  });

  it('turns a used-up allowance into a message with the reset time', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'x', code: 'quota' }), { status: 429 })));
    await expect(generatePicture({ prompt: 'A map', style: 'map', shape: 'wide', subjects: [] }))
      .rejects.toThrow(/Today’s free pictures are used up\. They come back at /);
  });

  it('asks the backup model, without references, when the picture is held back', async () => {
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === 'https://signed/n1') return new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' }));
      const body = JSON.parse(init!.body as string) as Record<string, unknown>;
      sent.push(body);
      return body.model === 'backup'
        ? new Response(JSON.stringify({ image: btoa('JPG!'), type: 'image/jpeg' }), { status: 200 })
        : new Response(JSON.stringify({ error: 'turned down', code: 'refused' }), { status: 422 });
    }));

    const { blob, used, backup } = await generatePicture({ prompt: 'Vex, one eye lost to a bottle', style: 'realistic', shape: 'portrait', framing: 'close', subjects: [person('n1', 'Vex')] });

    expect(backup).toBe(true);
    expect(used).toEqual([]);
    expect(await blob.text()).toBe('JPG!');
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ prompt: expect.stringMatching(/^Reference image 1 shows Vex/) });
    expect(sent[0].model).toBeUndefined();
    expect(sent[1]).toMatchObject({ model: 'backup', references: [], shape: 'portrait' });
    expect(sent[1].prompt).toMatch(/^Vex, one eye lost to a bottle\n\nClose-up head-and-shoulders/);
  });

  it('suggests Painted when both models hold back the realistic version', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ error: 'The image model turned that down. Try rewording the description.', code: 'refused' }), { status: 422 }));
    vi.stubGlobal('fetch', fetch);
    await expect(generatePicture({ prompt: 'A one-eyed smith', style: 'realistic', shape: 'portrait', subjects: [] }))
      .rejects.toThrow(REALISTIC_REFUSED);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('doesn’t ask the backup model for other failures', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ error: 'x', code: 'quota' }), { status: 429 }));
    vi.stubGlobal('fetch', fetch);
    await expect(generatePicture({ prompt: 'A map', style: 'map', shape: 'wide', subjects: [] })).rejects.toThrow(/used up/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('passes the server’s message on for other failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'The image model turned that down. Try rewording the description.', code: 'refused' }), { status: 422 })));
    await expect(generatePicture({ prompt: 'A map', style: 'map', shape: 'wide', subjects: [] }))
      .rejects.toThrow('The image model turned that down. Try rewording the description.');
  });
});
