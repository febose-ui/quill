import { describe, expect, it } from 'vitest';
import { NullProvider, type Provider } from './Provider';

describe('NullProvider', () => {
  const provider: Provider = new NullProvider();

  it('rewrite resolves to the exact placeholder string', async () => {
    await expect(provider.rewrite('some text', 'formal')).resolves.toBe('AI not connected');
  });

  it('tone resolves to the exact placeholder string', async () => {
    await expect(provider.tone('some text')).resolves.toBe('AI not connected');
  });

  it('returns the same placeholder regardless of input', async () => {
    expect(await provider.rewrite('', '')).toBe('AI not connected');
    expect(await provider.tone('')).toBe('AI not connected');
  });
});
