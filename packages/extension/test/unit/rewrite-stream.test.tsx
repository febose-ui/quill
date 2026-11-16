// Task 1: the rewrite card must render each SSE delta as it arrives (not buffer
// the whole answer) and expose first-token timing, so streaming is visible.
import { render } from "preact";
import { act } from "preact/test-utils";
import { describe, expect, it } from "vitest";
import { RewritePanel } from "../../src/content/rewrite/panel";
import type { StreamMessage, StreamStart } from "../../src/shared/messages";
import type { Goals } from "../../src/shared/contract";

const GOALS: Goals = {
  audience: "general",
  formality: "neutral",
  domain: "general",
  intent: "inform",
};

describe("rewrite card streams token by token", () => {
  it("renders every delta incrementally and reports first-token timing", async () => {
    let emit: (m: StreamMessage) => void = () => {};
    let started: StreamStart | null = null;
    const fakeStream = (start: StreamStart, onMessage: (m: StreamMessage) => void) => {
      started = start;
      emit = onMessage;
      return { cancel: () => {}, done: Promise.resolve() };
    };

    const host = document.createElement("div");
    document.body.appendChild(host);
    render(
      <RewritePanel
        selected="we recieve teh package"
        singleLine={false}
        quality="fast"
        goals={GOALS}
        onQuality={() => {}}
        replace={async () => null}
        insert={async () => null}
        copy={async () => true}
        close={() => {}}
        stream={fakeStream}
      />,
      host,
    );

    await act(async () => {
      (host.querySelector('[data-mode="improve"]') as HTMLButtonElement).click();
    });
    expect(started).toMatchObject({ kind: "rewrite" });
    expect(host.querySelector(".q-rw-result")?.getAttribute("data-status")).toBe("waiting");

    const out = () => host.querySelector(".q-rw-out")?.textContent ?? "";
    await act(async () => { emit({ type: "delta", delta: "We received " }); });
    expect(out()).toBe("We received ");
    expect(host.querySelector(".q-rw-result")?.getAttribute("data-chunks")).toBe("1");
    expect(host.querySelector(".q-rw-live")?.textContent).toContain("Streaming live");
    expect(host.querySelector(".q-rw-live")?.getAttribute("data-first-token-ms")).not.toBe("");

    await act(async () => { emit({ type: "delta", delta: "the package." }); });
    expect(out()).toBe("We received the package.");
    expect(host.querySelector(".q-rw-result")?.getAttribute("data-chunks")).toBe("2");
    expect(host.querySelector(".q-rw-live")?.textContent).toContain("2 tokens");

    await act(async () => { emit({ type: "done" }); });
    expect(host.querySelector(".q-rw-result")?.getAttribute("data-status")).toBe("done");
    expect(out()).toBe("We received the package.");
    host.remove();
  });

  it("auto-starts 'Improve it' for full text and offers Sound like me", async () => {
    const starts: StreamStart[] = [];
    const fakeStream = (start: StreamStart, onMessage: (m: StreamMessage) => void) => {
      starts.push(start);
      queueMicrotask(() => { onMessage({ type: "delta", delta: "Improved." }); onMessage({ type: "done" }); });
      return { cancel: () => {}, done: Promise.resolve() };
    };
    const host = document.createElement("div");
    document.body.appendChild(host);
    render(
      <RewritePanel
        selected="The whole document text goes here and needs improving."
        singleLine={false}
        quality="fast"
        goals={GOALS}
        onQuality={() => {}}
        replace={async () => null}
        insert={async () => null}
        copy={async () => true}
        close={() => {}}
        stream={fakeStream}
        autoMode="improve"
        styleInstruction="Write in my own voice."
      />,
      host,
    );
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({ kind: "rewrite", body: { mode: "improve" } });

    await act(async () => {
      (host.querySelector('[data-action="back"]') as HTMLButtonElement).click();
    });
    const styleChip = host.querySelector('[data-mode="sound-like-me"]');
    expect(styleChip).not.toBeNull();
    await act(async () => { (styleChip as HTMLButtonElement).click(); });
    expect(starts.at(-1)).toMatchObject({ kind: "rewrite", body: { mode: "custom", instruction: "Write in my own voice." } });
    host.remove();
  });
});
