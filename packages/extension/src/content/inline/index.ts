// PLACEHOLDER replaced by the inline module implementation.
import type { ContentContext, ContentController, FieldSessionHandle } from "../context";

export type InlineController = ContentController & {
  sessionFor(el: Element | null): FieldSessionHandle | null;
  activeSession(): FieldSessionHandle | null;
};

export function startInline(_ctx: ContentContext): InlineController {
  return { sessionFor: () => null, activeSession: () => null, destroy() {} };
}
