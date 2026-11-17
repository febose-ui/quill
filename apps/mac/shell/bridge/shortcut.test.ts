import { describe, expect, it, vi } from 'vitest';
import {
  CHECK_SELECTION_COMMAND,
  CHECK_SELECTION_SHORTCUT,
  SHORTCUT_EVENT,
  createShortcutBridge,
  mapShortcutToAction,
  type ShortcutEvent,
} from './shortcut';

describe('shortcut-to-action mapping', () => {
  it('maps Cmd+Shift+. to the check-selection action', () => {
    expect(mapShortcutToAction('Cmd+Shift+.')).toBe('check-selection');
  });

  it('uses the exported accelerator constant declared in the config', () => {
    expect(CHECK_SELECTION_SHORTCUT).toBe('Cmd+Shift+.');
    expect(mapShortcutToAction(CHECK_SELECTION_SHORTCUT)).toBe('check-selection');
  });

  it('ignores unrelated or differently-cased accelerators', () => {
    expect(mapShortcutToAction('Cmd+C')).toBeNull();
    expect(mapShortcutToAction('cmd+shift+.')).toBeNull();
    expect(mapShortcutToAction('')).toBeNull();
  });
});

describe('createShortcutBridge', () => {
  function makePorts(response: unknown = { text: 'hello', start: 0, end: 5 }) {
    let handler: ((event: ShortcutEvent) => void) | undefined;
    const unlisten = vi.fn();
    const listen = vi.fn(async (_event: string, h: (event: ShortcutEvent) => void) => {
      handler = h;
      return unlisten;
    });
    const invoke = vi.fn(async (_command: string) => response);
    return { handlerRef: () => handler, unlisten, listen, invoke };
  }

  it('listens for the shortcut event and maps it to check-selection', async () => {
    const ports = makePorts();
    const onSelection = vi.fn();
    const bridge = createShortcutBridge(ports, onSelection);

    const teardown = await bridge.start();

    expect(ports.listen).toHaveBeenCalledWith(SHORTCUT_EVENT, expect.any(Function));
    expect(teardown).toBe(ports.unlisten);

    ports.handlerRef()?.({ payload: CHECK_SELECTION_SHORTCUT });

    await vi.waitFor(() => {
      expect(ports.invoke).toHaveBeenCalledWith(CHECK_SELECTION_COMMAND);
      expect(onSelection).toHaveBeenCalledWith({
        text: 'hello',
        start: 0,
        end: 5,
      });
    });
  });

  it('does not invoke the helper for an unrecognised shortcut', async () => {
    const ports = makePorts();
    const onSelection = vi.fn();
    await createShortcutBridge(ports, onSelection).start();

    ports.handlerRef()?.({ payload: 'Cmd+C' });

    expect(ports.invoke).not.toHaveBeenCalled();
    expect(onSelection).not.toHaveBeenCalled();
  });

  it('ignores malformed helper results', async () => {
    const ports = makePorts({ unexpected: true });
    const onSelection = vi.fn();
    await createShortcutBridge(ports, onSelection).start();

    ports.handlerRef()?.({ payload: CHECK_SELECTION_SHORTCUT });

    await vi.waitFor(() => expect(ports.invoke).toHaveBeenCalled());
    expect(onSelection).not.toHaveBeenCalled();
  });

  it('reports helper failures (e.g. denied Accessibility permission)', async () => {
    const ports = makePorts();
    ports.invoke.mockRejectedValueOnce(new Error('accessibility_not_authorized'));
    const onSelection = vi.fn();
    const onError = vi.fn();
    await createShortcutBridge(ports, onSelection, onError).start();

    ports.handlerRef()?.({ payload: CHECK_SELECTION_SHORTCUT });

    await vi.waitFor(() => {
      expect(onError).toHaveBeenCalledWith(expect.any(Error));
    });
    expect(onSelection).not.toHaveBeenCalled();
  });
});
