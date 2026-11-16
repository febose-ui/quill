/**
 * Local ambient declarations for the browser-safe spell checker.
 *
 * These live inside the spell folder on purpose: no lead-owned tsconfig or
 * global type file has to change for this sub-system to compile.
 */

/** Vite/Vitest inline files imported with a `?raw` query as strings. */
declare module '*?raw' {
  const content: string;
  export default content;
}

/** Minimal typings for the untyped, dependency-free hunspell engine. */
declare module 'nspell' {
  export interface NSpell {
    correct(word: string): boolean;
    suggest(word: string): string[];
    add(word: string): void;
    remove(word: string): void;
    personal(words: string): void;
    dictionary(words: string): void;
  }

  export interface NSpellConstructor {
    (aff: string, dic?: string): NSpell;
    new (aff: string, dic?: string): NSpell;
  }

  const nspell: NSpellConstructor;
  export default nspell;
}

/** Typing for the glob helper used by the compatibility guardrail test. */
interface ImportMeta {
  glob(
    pattern: string,
    options?: {
      query?: string;
      import?: string;
      eager?: boolean;
    },
  ): Record<string, unknown>;
}
