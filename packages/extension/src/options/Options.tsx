import { useEffect, useState } from "preact/hooks";
import { useFlash, useSettings } from "../popup/hooks";
import { IconCheck, Logo } from "../popup/ui";
import { Dictionary } from "./Dictionary";
import { About, EngineSection, General, Section, Shortcuts, Sites, WritingGoals } from "./sections";
import { Snippets } from "./Snippets";
import { Toast, useToast } from "./toast";

export const NAV: { id: string; label: string }[] = [
  { id: "general", label: "General" },
  { id: "goals", label: "Writing goals" },
  { id: "dictionary", label: "Personal dictionary" },
  { id: "snippets", label: "Snippets" },
  { id: "sites", label: "Sites" },
  { id: "shortcuts", label: "Keyboard shortcuts" },
  { id: "engine", label: "Engine" },
  { id: "about", label: "About" },
];

function useActiveSection(ready: boolean): [string, (id: string) => void] {
  const [active, setActive] = useState(() => (location.hash.slice(1) && NAV.some((n) => n.id === location.hash.slice(1)) ? location.hash.slice(1) : NAV[0].id));
  useEffect(() => {
    if (!ready) return;
    const initial = location.hash.slice(1);
    if (initial) document.getElementById(initial)?.scrollIntoView({ block: "start" });
    if (typeof IntersectionObserver === "undefined") return;
    const visible = new Map<string, number>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) visible.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0);
      // The first section (in page order) that is meaningfully on screen wins.
      const first = NAV.find((n) => (visible.get(n.id) ?? 0) > 0);
      if (first) setActive(first.id);
    }, { rootMargin: "-72px 0px -55% 0px", threshold: [0, 0.01, 0.25] });
    for (const n of NAV) { const el = document.getElementById(n.id); if (el) io.observe(el); }
    return () => io.disconnect();
  }, [ready]);
  const go = (id: string) => {
    setActive(id);
    history.replaceState(null, "", `#${id}`);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return [active, go];
}

export function Options() {
  const { settings, mutate, savedAt } = useSettings();
  const saved = useFlash(savedAt);
  const { toast, show, dismiss } = useToast();
  const [active, go] = useActiveSection(!!settings);

  return (
    <div class="o-app">
      <aside class="o-side">
        <div class="o-brand"><Logo size={30} /><span>Quill</span><span class="o-brand-sub">Settings</span></div>
        <nav class="o-nav" aria-label="Settings sections">
          {NAV.map((n) => (
            <a key={n.id} href={`#${n.id}`} class={"o-nav-item" + (active === n.id ? " is-active" : "")}
              aria-current={active === n.id ? "true" : undefined}
              onClick={(e) => { e.preventDefault(); go(n.id); }}>
              {n.label}
            </a>
          ))}
        </nav>
      </aside>

      <main class="o-main">
        <div class={"o-saved" + (saved ? " is-shown" : "")} role="status" aria-live="polite" data-testid="saved">
          <IconCheck size={13} /> {saved ? "Saved" : ""}
        </div>
        {!settings ? <div class="o-loading" aria-busy="true" /> : (
          <>
            <General settings={settings} mutate={mutate} />
            <WritingGoals settings={settings} mutate={mutate} />
            <Section id="dictionary" title="Personal dictionary" blurb="Words Quill should never flag: names, jargon, product terms.">
              <div class="q-card o-card o-pad">
                <Dictionary words={settings.dictionary} mutate={mutate} toast={show} />
              </div>
            </Section>
            <Section id="snippets" title="Snippets" blurb="Canned phrases you can drop into any text field — click one in the side panel, or type its shortcut.">
              <div class="q-card o-card o-pad">
                <Snippets snippets={settings.snippets ?? []} mutate={mutate} toast={show} />
              </div>
            </Section>
            <Sites settings={settings} mutate={mutate} />
            <Shortcuts />
            <EngineSection settings={settings} mutate={mutate} />
            <About />
          </>
        )}
      </main>
      <Toast toast={toast} dismiss={dismiss} />
    </div>
  );
}
