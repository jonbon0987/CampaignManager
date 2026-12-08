import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SrdLibrary } from './SrdLibrary';

const open = (onAdd = vi.fn().mockResolvedValue(undefined)) => {
  const onClose = vi.fn();
  render(<SrdLibrary kind="monsters" open edition="2024" addLabel="Add to encounter" onAdd={onAdd} onClose={onClose}
    note={name => (name === 'Goblin Warrior' ? 'Uses your Goblin Warrior stat sheet.' : null)} />);
  return { onAdd, onClose };
};

describe('SrdLibrary', () => {
  it('starts on the campaign’s edition and credits that SRD', async () => {
    open();
    expect(await screen.findByText('341 creatures')).toBeTruthy();
    expect(screen.getByRole('radio', { name: '2024 · SRD 5.2.1' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('link', { name: 'System Reference Document 5.2.1' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: '2014 · SRD 5.1' }));
    expect(await screen.findByText('334 creatures')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'System Reference Document 5.1' })).toBeTruthy();
  });

  it('narrows by type and CR, and previews the stat block it will save', async () => {
    open();
    await screen.findByText('341 creatures');
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'dragon' } });
    fireEvent.change(screen.getByLabelText('Lowest CR'), { target: { value: '20' } });
    const count = screen.getByText(/of 341 creatures/).textContent!;
    expect(parseInt(count, 10)).toBeGreaterThan(0);
    expect(screen.getAllByText(/^CR (2\d|30) · dragon/).length).toBe(parseInt(count, 10));
    // The preview reads as a stat block: each kind of ability under its own heading.
    expect(screen.getByRole('region', { name: 'Actions' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Legendary actions' })).toBeTruthy();
  });

  it('moves through the list with the arrow keys and adds with Enter', async () => {
    const { onAdd, onClose } = open();
    await screen.findByText('341 creatures');
    const search = screen.getByLabelText('Search creatures');
    fireEvent.change(search, { target: { value: 'goblin' } });
    const rows = () => [...document.querySelectorAll('.srd-list .cm-row')];
    expect(rows()[0].classList.contains('is-active')).toBe(true);
    const second = rows()[1].querySelector('.cm-row-title')!.textContent;
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(rows()[1].classList.contains('is-active')).toBe(true);
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ name: second }), '2024'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('says what adding will do, and keeps the dialog open if it fails', async () => {
    const onAdd = vi.fn().mockRejectedValue(new Error('Offline'));
    open(onAdd);
    await screen.findByText('341 creatures');
    fireEvent.change(screen.getByLabelText('Search creatures'), { target: { value: 'goblin warrior' } });
    expect(screen.getByText('Uses your Goblin Warrior stat sheet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add to encounter' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Offline');
    expect(screen.getByText('SRD creatures')).toBeTruthy();
  });

  it('picks several spells in a row, ticking what the sheet already has', async () => {
    const onAdd = vi.fn();
    const onClose = vi.fn();
    render(<SrdLibrary kind="spells" open edition="2014" addLabel="Add to sheet" keepOpen added={name => name === 'Shield'} onAdd={onAdd} onClose={onClose} />);
    expect(await screen.findByText('319 spells')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Level'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'Wizard' } });
    fireEvent.change(screen.getByLabelText('Search spells'), { target: { value: 'fireball' } });
    expect(screen.getByRole('article', { name: 'Fireball' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add to sheet' }));
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ name: 'Fireball', level: 3 }), '2014'));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('Added Fireball');
    fireEvent.change(screen.getByLabelText('Level'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Search spells'), { target: { value: 'shield' } });
    const shield = [...document.querySelectorAll('.srd-list .cm-row')].find(r => r.querySelector('.cm-row-title')!.textContent === 'Shield')!;
    expect(shield.querySelector('.cm-row-meta')!.textContent).toBe('✓');
    fireEvent.click(shield);
    expect(screen.getByRole('button', { name: 'Already added' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('switches between magic items and equipment, and adds equipment with its cost', async () => {
    const onAdd = vi.fn().mockResolvedValue(undefined);
    render(<SrdLibrary kind="items" open edition="2024" addLabel="Add to items" onAdd={onAdd} onClose={vi.fn()} />);
    expect(await screen.findByText('262 magic items')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Equipment' }));
    expect(await screen.findByText('182 pieces of equipment')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'Heavy armor' } });
    fireEvent.change(screen.getByLabelText('Search equipment'), { target: { value: 'chain' } });
    expect(screen.getByText('Heavy armor · 75 gp')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add to items' }));
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ name: 'Chain Mail', cost: '75 gp' }), '2024', 'equipment'));
  });

  it('offers only the lists the caller asks for', async () => {
    render(<SrdLibrary kind="items" sources={['magic']} open edition="2014" addLabel="Fill this row" onAdd={vi.fn()} onClose={vi.fn()} />);
    expect(await screen.findByText('362 magic items')).toBeTruthy();
    expect(screen.getByText('SRD magic items')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Equipment' })).toBeNull();
  });
});
