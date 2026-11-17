/**
 * Full-sentence rewrite card for the Quill extension.
 *
 * This is the UI half of Quill's single AI seam: it accepts a `Provider`
 * (the shipped `NullProvider` by default) and renders whatever string the
 * provider returns. There is no model, no SDK and no network code here.
 * OWNED BY W8 ext-rewrite.
 */
import { NullProvider } from '@quill/core/ai/Provider';
import type { Provider } from '@quill/core/ai/Provider';

/** Literal disclosure shown by the shipped provider and as the initial state. */
export const AI_NOT_CONNECTED = 'AI not connected';

/** Text shown when a provider rejects, surfaced in the DOM instead of throwing. */
export const REWRITE_ERROR_TEXT = 'Rewrite unavailable right now.';

/** Styles offered by the card and passed to `Provider.rewrite(text, style)`. */
export const REWRITE_STYLES = ['concise', 'formal', 'friendly'] as const;
export type RewriteStyle = (typeof REWRITE_STYLES)[number];

const DEFAULT_STYLE: RewriteStyle = 'concise';

export type RewriteState = 'idle' | 'loading' | 'success' | 'error';

export interface RewriteCardOptions {
  /** The full sentence to rewrite / analyse. */
  text: string;
  /** Provider used by rewrite() and tone(). Defaults to `new NullProvider()`. */
  provider?: Provider;
  /** Style passed to `rewrite(text, style)`. Defaults to 'concise'. */
  style?: string;
  /** When provided, the card is appended to this element on construction. */
  container?: HTMLElement;
}

/** Controller returned by `renderRewriteCard` for driving the card in tests and UI. */
export interface RewriteController {
  /** Root element of the card. */
  readonly element: HTMLElement;
  /** Currently selected rewrite style. */
  readonly style: string;
  /** Current state of the result area. */
  readonly state: RewriteState;
  /** Ask the provider to rewrite the whole sentence and display the result. */
  rewrite(): Promise<void>;
  /** Ask the provider to detect the tone and display the result. */
  tone(): Promise<void>;
  /** Remove listeners and detach the card. Safe to call more than once. */
  dispose(): void;
}

function makeButton(className: string, label: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  return button;
}

/**
 * Controller that builds the rewrite card DOM and owns all of its state.
 * Provider calls are wrapped so a rejection updates the card and never throws
 * to the caller; stale responses are ignored so the newest request wins.
 */
export class RewriteCardController implements RewriteController {
  readonly element: HTMLElement;

  private readonly provider: Provider;
  private readonly text: string;
  private readonly result: HTMLElement;
  private readonly resultText: HTMLElement;
  private readonly errorBox: HTMLElement;
  private readonly runButton: HTMLButtonElement;
  private readonly toneButton: HTMLButtonElement;
  private readonly styleButtons: HTMLButtonElement[] = [];

  private selectedStyle: string;
  private currentState: RewriteState = 'idle';
  private requestId = 0;
  private disposed = false;

  constructor(options: RewriteCardOptions) {
    this.provider = options.provider ?? new NullProvider();
    this.text = options.text;
    this.selectedStyle = options.style ?? DEFAULT_STYLE;

    this.element = document.createElement('section');
    this.element.className = 'quill-rewrite-card';
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-label', 'Rewrite whole sentence');

    const header = document.createElement('div');
    header.className = 'quill-rewrite-header';
    const title = document.createElement('strong');
    title.className = 'quill-rewrite-title';
    title.textContent = 'Rewrite whole sentence';
    header.appendChild(title);
    this.element.appendChild(header);

    const source = document.createElement('blockquote');
    source.className = 'quill-rewrite-source';
    source.textContent = this.text;
    this.element.appendChild(source);

    const styles = document.createElement('div');
    styles.className = 'quill-rewrite-styles';
    styles.setAttribute('role', 'group');
    styles.setAttribute('aria-label', 'Rewrite style');
    for (const style of REWRITE_STYLES) {
      const button = makeButton('quill-rewrite-style', style);
      button.dataset.style = style;
      button.setAttribute('aria-pressed', String(style === this.selectedStyle));
      button.addEventListener('click', () => this.selectStyle(style));
      this.styleButtons.push(button);
      styles.appendChild(button);
    }
    this.element.appendChild(styles);

    const actions = document.createElement('div');
    actions.className = 'quill-rewrite-actions';

    this.runButton = makeButton('quill-rewrite-run', 'Rewrite whole sentence');
    this.runButton.addEventListener('click', () => {
      void this.rewrite();
    });
    actions.appendChild(this.runButton);

    this.toneButton = makeButton('quill-rewrite-tone', 'Detect tone');
    this.toneButton.addEventListener('click', () => {
      void this.tone();
    });
    actions.appendChild(this.toneButton);
    this.element.appendChild(actions);

    this.result = document.createElement('div');
    this.result.className = 'quill-rewrite-result';
    this.result.dataset.state = this.currentState;
    this.result.setAttribute('aria-live', 'polite');
    this.resultText = document.createElement('span');
    this.resultText.className = 'quill-rewrite-result-text';
    this.resultText.textContent = AI_NOT_CONNECTED;
    this.result.appendChild(this.resultText);
    this.element.appendChild(this.result);

    this.errorBox = document.createElement('div');
    this.errorBox.className = 'quill-rewrite-error';
    this.errorBox.setAttribute('role', 'alert');
    this.errorBox.hidden = true;
    this.element.appendChild(this.errorBox);

    if (options.container) {
      options.container.appendChild(this.element);
    }
  }

  get style(): string {
    return this.selectedStyle;
  }

  get state(): RewriteState {
    return this.currentState;
  }

  async rewrite(): Promise<void> {
    await this.run(
      (provider) => provider.rewrite(this.text, this.selectedStyle),
      'Rewriting\u2026',
    );
  }

  async tone(): Promise<void> {
    await this.run((provider) => provider.tone(this.text), 'Checking tone\u2026');
  }

  private selectStyle(style: string): void {
    if (this.disposed) return;
    this.selectedStyle = style;
    for (const button of this.styleButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.style === style));
    }
  }

  private async run(
    call: (provider: Provider) => Promise<string>,
    loadingText: string,
  ): Promise<void> {
    if (this.disposed) return;
    const id = ++this.requestId;
    this.errorBox.hidden = true;
    this.errorBox.textContent = '';
    this.setState('loading', loadingText);
    this.setBusy(true);
    try {
      const output = await call(this.provider);
      if (this.disposed || id !== this.requestId) return;
      this.setState('success', output);
    } catch {
      if (this.disposed || id !== this.requestId) return;
      this.setState('error', REWRITE_ERROR_TEXT);
      this.errorBox.textContent = REWRITE_ERROR_TEXT;
      this.errorBox.hidden = false;
    } finally {
      if (!this.disposed && id === this.requestId) {
        this.setBusy(false);
      }
    }
  }

  private setState(state: RewriteState, text: string): void {
    this.currentState = state;
    this.result.dataset.state = state;
    this.resultText.textContent = text;
  }

  private setBusy(busy: boolean): void {
    this.runButton.disabled = busy;
    this.toneButton.disabled = busy;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.requestId++;
    this.element.remove();
  }
}

/** Build (and optionally mount) a rewrite card and return its controller. */
export function renderRewriteCard(options: RewriteCardOptions): RewriteCardController {
  return new RewriteCardController(options);
}
