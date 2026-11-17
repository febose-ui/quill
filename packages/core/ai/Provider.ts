export interface Provider {
  rewrite(text: string, style: string): Promise<string>;
  tone(text: string): Promise<string>;
}

export class NullProvider implements Provider {
  async rewrite(_text: string, _style: string): Promise<string> {
    return 'AI not connected';
  }

  async tone(_text: string): Promise<string> {
    return 'AI not connected';
  }
}
