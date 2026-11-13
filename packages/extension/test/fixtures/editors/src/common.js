// Shared by every editor fixture: the starting text and the #state oracle.
// #state always shows the EDITOR'S OWN MODEL as plain text (paragraphs joined
// with "\n"), so tests can check that a fix reached the model, not only the DOM.
export const LINES = [
  "Teh quick brown fox jumps over the lazy dog.",
  "Thier team will recieve alot of email every day, and some of it is wierd",
  "We definately need a better plan.",
];

let version = 0;
/** Publish the editor model's plain text. */
export function publish(text) {
  const el = document.getElementById("state");
  if (!el) return;
  if (el.textContent !== text || !el.dataset.version) {
    el.textContent = text;
    el.dataset.version = String(++version);
  }
}

export function ready(info) {
  window.__fixture = { ...(window.__fixture ?? {}), ...info, ready: true };
  document.documentElement.dataset.ready = "1";
}
