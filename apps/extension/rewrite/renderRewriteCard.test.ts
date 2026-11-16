// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Provider } from '@quill/core/ai/Provider';
import {
  AI_NOT_CONNECTED,
  REWRITE_ERROR_TEXT,
  REWRITE_STYLES,
  RewriteCardController,
  renderRewriteCard,
} from './renderRewriteCard';

const SENTENCE = 'This sentence is in need of a good rewrite.';

function makeProvider(
  rewriteImpl: (text: string, style: string) => Promise<string> = async () =>
    'A rewritten sentence.',
  toneImpl: (text: string) => Promise<string> = async () => 'Confident',
) {
  const rewrite = vi.fn(rewriteImpl);
  const tone = vi.fn(toneImpl);
  const provider: Provider = { rewrite, tone };
  return { provider, rewrite, tone };
}

function resultText(controller: RewriteCardController): string | null {
  return controller.element.querySelector('.quill-rewrite-result-text')?.textContent ?? null;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('renderRewriteCard', () => {
  it('renders the rewrite action, source sentence, styles and placeholder', () => {
    const controller = renderRewriteCard({ text: SENTENCE });
    const card = controller.element;
    document.body.appendChild(card);

    expect(card.className).toContain('quill-rewrite-card');
    expect(card.textContent).toContain('Rewrite whole sentence');
    expect(card.querySelector('.quill-rewrite-source')?.textContent).toBe(SENTENCE);
    expect(card.querySelector('.quill-rewrite-result-text')?.textContent).toBe(AI_NOT_CONNECTED);
    expect(card.querySelector('.quill-rewrite-result')?.getAttribute('data-state')).toBe('idle');
    expect(card.querySelectorAll('.quill-rewrite-style')).toHaveLength(REWRITE_STYLES.length);
    expect(controller.state).toBe('idle');
  });

  it('shows the literal "AI not connected" with the shipped NullProvider', async () => {
    const controller = renderRewriteCard({ text: SENTENCE });
    const card = controller.element;
    document.body.appendChild(card);

    const run = card.querySelector<HTMLButtonElement>('.quill-rewrite-run');
    expect(run?.textContent).toBe('Rewrite whole sentence');
    run?.click();
    await vi.waitFor(() => expect(controller.state).toBe('success'));

    expect(resultText(controller)).toBe('AI not connected');
    expect(card.textContent).toContain('AI not connected');

    card.querySelector<HTMLButtonElement>('.quill-rewrite-tone')?.click();
    await vi.waitFor(() => expect(controller.state).toBe('success'));
    expect(resultText(controller)).toBe('AI not connected');
  });

  it('displays an injected provider output for rewrite() and tone()', async () => {
    const { provider, rewrite, tone } = makeProvider();
    const controller = renderRewriteCard({ text: SENTENCE, provider, style: 'formal' });

    await controller.rewrite();
    expect(rewrite).toHaveBeenCalledWith(SENTENCE, 'formal');
    expect(resultText(controller)).toBe('A rewritten sentence.');
    expect(controller.state).toBe('success');

    await controller.tone();
    expect(tone).toHaveBeenCalledWith(SENTENCE);
    expect(resultText(controller)).toBe('Confident');
  });

  it('uses the style chosen through the style buttons', async () => {
    const { provider } = makeProvider();
    const controller = new RewriteCardController({ text: SENTENCE, provider });
    document.body.appendChild(controller.element);

    const friendly = controller.element.querySelector<HTMLButtonElement>('[data-style="friendly"]');
    friendly?.click();
    expect(controller.style).toBe('friendly');
    expect(friendly?.getAttribute('aria-pressed')).toBe('true');

    await controller.rewrite();
    expect(provider.rewrite).toHaveBeenCalledWith(SENTENCE, 'friendly');
  });

  it('handles a rejected provider promise without throwing', async () => {
    const { provider, rewrite } = makeProvider(() => Promise.reject(new Error('offline')));
    const controller = renderRewriteCard({ text: SENTENCE, provider });
    document.body.appendChild(controller.element);

    await expect(controller.rewrite()).resolves.toBeUndefined();
    expect(rewrite).toHaveBeenCalledTimes(1);
    expect(controller.state).toBe('error');
    expect(resultText(controller)).toBe(REWRITE_ERROR_TEXT);

    const error = controller.element.querySelector<HTMLElement>('.quill-rewrite-error');
    expect(error?.hidden).toBe(false);
    expect(error?.textContent).toBe(REWRITE_ERROR_TEXT);
    expect(
      controller.element.querySelector<HTMLButtonElement>('.quill-rewrite-run')?.disabled,
    ).toBe(false);
  });

  it('shows a loading state while the provider is pending, then displays its result', async () => {
    let resolveFirst: ((value: string) => void) | undefined;
    const pending = new Promise<string>((resolve) => {
      resolveFirst = resolve;
    });
    const { provider } = makeProvider(() => pending);
    const controller = renderRewriteCard({ text: SENTENCE, provider });
    document.body.appendChild(controller.element);

    const call = controller.rewrite();
    expect(controller.state).toBe('loading');
    expect(
      controller.element.querySelector('.quill-rewrite-result')?.getAttribute('data-state'),
    ).toBe('loading');
    expect(
      controller.element.querySelector<HTMLButtonElement>('.quill-rewrite-run')?.disabled,
    ).toBe(true);

    resolveFirst?.('first result');
    await call;
    expect(controller.state).toBe('success');
    expect(resultText(controller)).toBe('first result');
    expect(
      controller.element.querySelector<HTMLButtonElement>('.quill-rewrite-run')?.disabled,
    ).toBe(false);
  });

  it('appends to a provided container', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const controller = renderRewriteCard({ text: SENTENCE, container });
    expect(container.contains(controller.element)).toBe(true);
  });

  it('dispose detaches the card, is idempotent and stops further provider calls', async () => {
    const { provider, rewrite } = makeProvider();
    const controller = renderRewriteCard({ text: SENTENCE, provider });
    document.body.appendChild(controller.element);

    controller.dispose();
    expect(document.body.contains(controller.element)).toBe(false);
    expect(() => controller.dispose()).not.toThrow();

    await controller.rewrite();
    expect(rewrite).not.toHaveBeenCalled();
  });
});
