// Deterministic ~2,000-word document for perf tests: 20 paragraphs of 100 words,
// a known misspelling every 17th word so the engine returns underlines throughout.
(function () {
  const vocab = "the team will review our plan and share notes about the next release with every customer before friday".split(" ");
  const typos = ["teh", "recieve", "definately", "wierd", "alot", "thier", "freind", "occured"];
  const paras = [];
  let n = 0;
  for (let p = 0; p < 20; p++) {
    const words = [];
    for (let i = 0; i < 100; i++, n++) {
      let w = n % 17 === 5 ? typos[Math.floor(n / 17) % typos.length] : vocab[(n * 7) % vocab.length];
      if (i % 12 === 0) w = w.charAt(0).toUpperCase() + w.slice(1);
      words.push(w + (i % 12 === 11 || i === 99 ? "." : ""));
    }
    paras.push(words.join(" "));
  }
  window.__perfParagraphs = paras;
})();
// ?words=10000 repeats the 2,000 words to make a longer document.
{
  const times = Math.max(1, Math.round(Number(new URLSearchParams(location.search).get("words") ?? 2000) / 2000));
  window.__perfParagraphs = Array.from({ length: times }, () => window.__perfParagraphs).flat();
}
