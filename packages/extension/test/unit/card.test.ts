// Task 7: suggestion card shows a score, before/after, Accept/Dismiss/Never,
// Accept-all for correctness, and Tab=accept / Esc=dismiss.
import { describe, expect, it, vi } from 'vitest';
import type { ExplainResponse, Suggestion } from '../../src/shared/contract';
import { HoverCard, type CardActions } from '../../src/content/inline/card';

const SUG: Suggestion = {
  id: 's1',
  start: 0,
  end: 3,
  original: 'teh',
  replacements: ['the', 'the'],
  category: 'correctness',
  title: 'Spelling',
  message: 'This word is misspelled in this context.',
  source: 'rules',
};

function setup(
  category: Suggestion['category'] = 'correctness',
  explainResult: ExplainResponse | null = {
    explanation: 'because',
    why: 'It is a typo.',
    example: 'I teh cat sat. → I the cat sat.',
  },
  position?: (s: Suggestion) => { index: number; total: number } | null,
) {
  const layer = document.createElement('div');
  document.body.appendChild(layer);
  const actions: CardActions = {
    accept: vi.fn(),
    dismiss: vi.fn(),
    neverShow: vi.fn(),
    acceptAll: vi.fn(),
    addToDictionary: vi.fn(),
    explain: async () => explainResult,
    nextFlag: vi.fn(),
    openPanel: vi.fn(),
    hoverChange: vi.fn(),
    ...(position ? { position } : {}),
  };
  const card = new HoverCard(layer, actions);
  card.show(
    'f1',
    { ...SUG, category },
    { x: 10, y: 10, w: 30, h: 18 },
    { x: 0, y: 0 },
    false,
    false,
    87,
  );
  return { card, actions, layer };
}

function key(el: Element, k: string) {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}

describe('suggestion card', () => {
  it('shows which suggestion this is among the ones in the text', () => {
    const { card, layer } = setup('correctness', undefined, () => ({ index: 1, total: 4 }));
    expect(layer.querySelector('.q-card-pos')?.textContent).toBe('2 of 4');
    card.destroy();
  });

  it('omits the position when there is only one suggestion', () => {
    const { card, layer } = setup('correctness', undefined, () => ({ index: 0, total: 1 }));
    expect(layer.querySelector('.q-card-pos')).toBeNull();
    card.destroy();
  });

  it('shows score at the top, a one-line reason and before -> after', () => {
    const { card, layer } = setup();
    expect(layer.querySelector('[data-testid="card-score"]')?.textContent).toBe('Score 87');
    expect(layer.querySelector('.q-card-msg')?.textContent).toContain('misspelled');
    expect(layer.querySelector('.q-orig')?.textContent).toBe('teh');
    expect(layer.querySelector('.q-chip[data-i="0"]')?.textContent).toBe('the');
    expect(layer.querySelectorAll('.q-card-actions [data-act]').length).toBeGreaterThanOrEqual(4);
    card.destroy();
  });

  it('offers Accept all only for the safe correctness category', () => {
    const correct = setup('correctness');
    expect(correct.layer.querySelector('[data-act="accept-all"]')).not.toBeNull();
    correct.card.destroy();

    const clarity = setup('clarity');
    expect(clarity.layer.querySelector('[data-act="accept-all"]')).toBeNull();
    clarity.card.destroy();
  });

  it('moves to the next flag on Tab, accepts on Enter and dismisses on Escape', () => {
    const { card, actions, layer } = setup();
    const btn = layer.querySelector('.q-card-actions button')!;
    key(btn, 'Tab');
    expect(actions.nextFlag).toHaveBeenCalledTimes(1);
    expect(actions.accept).not.toHaveBeenCalled();
    key(btn, 'Enter');
    expect(actions.accept).toHaveBeenCalledTimes(1);
    expect(actions.accept).toHaveBeenCalledWith(expect.anything(), 'the');
    key(btn, 'Escape');
    expect(actions.dismiss).toHaveBeenCalledTimes(1);
    card.destroy();
  });

  it('Enter is a no-op for advisory suggestions without replacements', () => {
    const { card, actions, layer } = setup('correctness');
    (card.suggestion as { replacements: string[] }).replacements = [];
    const btn = layer.querySelector('.q-card-actions button')!;
    key(btn, 'Enter');
    expect(actions.accept).not.toHaveBeenCalled();
    key(btn, 'Tab');
    expect(actions.nextFlag).toHaveBeenCalledTimes(1);
    card.destroy();
  });

  it('Learn more renders the one-line why, the paragraph and the example', async () => {
    const { card, layer } = setup();
    layer.querySelector<HTMLButtonElement>('[data-act="learn"]')?.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(layer.querySelector('.q-explain-why')?.textContent).toBe('Why: It is a typo.');
    expect(layer.querySelector('.q-explain-text')?.textContent).toBe('because');
    expect(layer.querySelector('.q-explain-example')?.textContent).toBe(
      'Example: I teh cat sat. → I the cat sat.',
    );
    card.destroy();
  });

  it('Learn more falls back to the paragraph alone when why/example are absent', async () => {
    const { card, layer } = setup('correctness', { explanation: 'only the paragraph' });
    layer.querySelector<HTMLButtonElement>('[data-act="learn"]')?.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(layer.querySelector('.q-explain-why')).toBeNull();
    expect(layer.querySelector('.q-explain-example')).toBeNull();
    expect(layer.querySelector('.q-explain-text')?.textContent).toBe('only the paragraph');
    card.destroy();
  });
});
