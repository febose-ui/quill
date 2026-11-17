// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { findComposeEditors, isEditable, isGmailCompose } from './detect';
import { observeGmailCompose } from './observe';

type HappyWindow = Window & { happyDOM?: { setURL(url: string): void } };

function setUrl(url: string): void {
  (window as HappyWindow).happyDOM?.setURL(url);
}

function first<T extends Element>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Fixture element not found: ${selector}`);
  return el;
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

afterEach(() => {
  document.body.innerHTML = '';
  setUrl('http://localhost/');
});

describe('isEditable', () => {
  it('treats contenteditable true and empty as editable', () => {
    document.body.innerHTML =
      '<div id="t" contenteditable="true"></div><div id="e" contenteditable=""></div>';
    expect(isEditable(first('#t'))).toBe(true);
    expect(isEditable(first('#e'))).toBe(true);
  });

  it('treats false, inherit and a missing attribute as not editable', () => {
    document.body.innerHTML =
      '<div id="f" contenteditable="false"></div>' +
      '<div id="i" contenteditable="inherit"></div><div id="n"></div>';
    expect(isEditable(first('#f'))).toBe(false);
    expect(isEditable(first('#i'))).toBe(false);
    expect(isEditable(first('#n'))).toBe(false);
  });
});

describe('isGmailCompose', () => {
  it('detects the stable Message Body aria-label', () => {
    document.body.innerHTML = '<div aria-label="Message Body" contenteditable="true">Hi</div>';
    expect(isGmailCompose(first('div'))).toBe(true);
  });

  it('matches the aria-label case-insensitively', () => {
    document.body.innerHTML = '<div aria-label="message body" contenteditable="true">Hi</div>';
    expect(isGmailCompose(first('div'))).toBe(true);
  });

  it('detects the ark-apa-container wrapper', () => {
    document.body.innerHTML = '<div class="ark-apa-container"></div>';
    expect(isGmailCompose(first('.ark-apa-container'))).toBe(true);
  });

  it('detects a contenteditable inside the compose container', () => {
    document.body.innerHTML =
      '<div class="ark-apa-container"><div contenteditable="true">Body</div></div>';
    expect(isGmailCompose(first('[contenteditable]'))).toBe(true);
  });

  it('detects a contenteditable inside a Message Body container', () => {
    document.body.innerHTML =
      '<div aria-label="Message Body"><span contenteditable="true">Body</span></div>';
    expect(isGmailCompose(first('span'))).toBe(true);
  });

  it('does not treat a bare contenteditable on a Gmail host as a compose editor', () => {
    setUrl('https://mail.google.com/mail/u/0/#inbox');
    document.body.innerHTML = '<div contenteditable="true">Body</div>';
    expect(isGmailCompose(first('div'))).toBe(false);
  });

  it('detects the multiline textbox role on a Gmail host', () => {
    setUrl('https://mail.google.com/mail/u/0/#inbox');
    document.body.innerHTML =
      '<div contenteditable="true" role="textbox" aria-multiline="true">Body</div>';
    expect(isGmailCompose(first('div'))).toBe(true);
  });

  it('does not treat a lookalike host as Gmail', () => {
    setUrl('https://mail.google.com.example.net/');
    document.body.innerHTML = '<div contenteditable="true">Body</div>';
    expect(isGmailCompose(first('div'))).toBe(false);
  });

  it('ignores ordinary contenteditables and non-element nodes', () => {
    setUrl('http://localhost/');
    document.body.innerHTML =
      '<div contenteditable="true">Note</div><textarea></textarea><p>Text</p>';
    expect(isGmailCompose(first('div'))).toBe(false);
    expect(isGmailCompose(first('textarea'))).toBe(false);
    expect(isGmailCompose(first('p'))).toBe(false);
  });
});

describe('findComposeEditors', () => {
  it('returns only the editable node, not its wrapper container', () => {
    document.body.innerHTML =
      '<div class="ark-apa-container">' +
      '<div aria-label="Message Body" contenteditable="true">Body</div>' +
      '</div>';
    const editors = findComposeEditors();
    expect(editors).toHaveLength(1);
    expect(editors[0]?.getAttribute('aria-label')).toBe('Message Body');
  });

  it('returns an empty list when no compose editor exists', () => {
    document.body.innerHTML = '<div contenteditable="true">Plain note</div>';
    expect(findComposeEditors()).toEqual([]);
  });

  it('does not report arbitrary contenteditables on a Gmail host', () => {
    setUrl('https://mail.google.com/mail/u/0/#compose');
    document.body.innerHTML =
      '<div contenteditable="true" aria-label="To">recipient@example.com</div>' +
      '<div contenteditable="true">Chat pane</div>';
    expect(findComposeEditors()).toEqual([]);
  });

  it('reports only the marked body, not a sibling editable inside a compose container', () => {
    setUrl('https://mail.google.com/mail/u/0/#compose');
    document.body.innerHTML =
      '<div class="ark-apa-container">' +
      '<div contenteditable="true" aria-label="To">recipient@example.com</div>' +
      '<div role="textbox" aria-multiline="true" contenteditable="true" aria-label="Message Body">' +
      'Body text</div>' +
      '</div>';
    const editors = findComposeEditors();
    expect(editors).toHaveLength(1);
    expect(editors[0]?.getAttribute('aria-label')).toBe('Message Body');
  });
});

describe('observeGmailCompose', () => {
  it('reports an editor that is already in the DOM', () => {
    document.body.innerHTML =
      '<div class="ark-apa-container">' +
      '<div aria-label="Message Body" contenteditable="true">Body</div>' +
      '</div>';
    const onEditor = vi.fn<(el: HTMLElement) => void>();
    const stop = observeGmailCompose(onEditor);

    expect(onEditor).toHaveBeenCalledTimes(1);
    expect(onEditor.mock.calls[0]?.[0].getAttribute('aria-label')).toBe('Message Body');
    stop();
  });

  it('reports a compose editor introduced by later navigation', async () => {
    document.body.innerHTML = '<div id="root"></div>';
    const onEditor = vi.fn<(el: HTMLElement) => void>();
    const stop = observeGmailCompose(onEditor);
    expect(onEditor).not.toHaveBeenCalled();

    first('#root').innerHTML =
      '<div class="ark-apa-container">' +
      '<div aria-label="Message Body" contenteditable="true">New body</div>' +
      '</div>';
    await flush();

    expect(onEditor).toHaveBeenCalledTimes(1);
    expect(onEditor.mock.calls[0]?.[0].getAttribute('aria-label')).toBe('Message Body');
    stop();
  });

  it('reports each editor once despite unrelated mutations', async () => {
    document.body.innerHTML =
      '<div class="ark-apa-container">' +
      '<div aria-label="Message Body" contenteditable="true">Body</div>' +
      '</div>';
    const onEditor = vi.fn<(el: HTMLElement) => void>();
    const stop = observeGmailCompose(onEditor);

    document.body.appendChild(document.createElement('span'));
    await flush();

    expect(onEditor).toHaveBeenCalledTimes(1);
    stop();
  });

  it('reports multiple compose windows exactly once each', async () => {
    document.body.innerHTML = '<div id="root"></div>';
    const onEditor = vi.fn<(el: HTMLElement) => void>();
    const stop = observeGmailCompose(onEditor);

    first('#root').innerHTML =
      '<div class="ark-apa-container">' +
      '<div aria-label="Message Body" contenteditable="true">One</div>' +
      '</div>' +
      '<div class="ark-apa-container">' +
      '<div aria-label="Message Body" contenteditable="true">Two</div>' +
      '</div>';
    await flush();

    expect(onEditor).toHaveBeenCalledTimes(2);
    stop();
  });

  it('does not report arbitrary Gmail-host contenteditables as compose editors', async () => {
    setUrl('https://mail.google.com/mail/u/0/#compose');
    document.body.innerHTML =
      '<div contenteditable="true" aria-label="To">recipient@example.com</div>' +
      '<div contenteditable="true">Chat pane</div>';
    const onEditor = vi.fn<(el: HTMLElement) => void>();
    const stop = observeGmailCompose(onEditor);
    await flush();

    expect(onEditor).not.toHaveBeenCalled();
    stop();
  });

  it('stops reporting after the returned cleanup runs', async () => {
    document.body.innerHTML = '<div id="root"></div>';
    const onEditor = vi.fn<(el: HTMLElement) => void>();
    const stop = observeGmailCompose(onEditor);
    stop();

    first('#root').innerHTML = '<div aria-label="Message Body" contenteditable="true">Late</div>';
    await flush();

    expect(onEditor).not.toHaveBeenCalled();
  });
});
