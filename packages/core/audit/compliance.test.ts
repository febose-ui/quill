import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Compliance guardrail for Quill's "offline, rule-based, no AI models" contract.
 *
 * It only reads source that ships from this repository. It never executes the
 * scanned code and never reaches the network itself.
 */

// Resolve the repo root from this test file's URL rather than from the process
// cwd, so the guardrail works no matter where `vitest` was launched from.
function findRepoRoot(startDir: string): string {
  let dir = startDir;
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error(`Could not locate the repository root from ${startDir}`);
    }
    dir = parent;
  }
}

const repoRoot = findRepoRoot(path.dirname(fileURLToPath(import.meta.url)));

// The shipped-source roots we are responsible for. Legacy directories
// (packages/engine, packages/extension) are intentionally out of scope.
const SCAN_ROOTS = ['packages/core', 'apps/extension', 'apps/mac', 'apps/site'] as const;

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

function isShippedSource(file: string): boolean {
  // Cover every shipped source type, not just TypeScript: build scripts, page
  // markup, styles, native helpers and shell scripts can all hide a network
  // call or a remote asset.
  if (!/\.(tsx?|mjs|html|css|swift|rs|sh)$/.test(file)) return false;
  const base = path.basename(file);
  // Skip test/spec files and build output.
  if (base.includes('.test.') || base.includes('.spec.')) return false;
  return true;
}

const sourceFiles: string[] = SCAN_ROOTS.flatMap((root) => {
  const absolute = path.join(repoRoot, root);
  return existsSync(absolute) ? walk(absolute).filter(isShippedSource) : [];
});

function rel(file: string): string {
  return path.relative(repoRoot, file);
}

function read(file: string): string {
  return readFileSync(file, 'utf8');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const networkChecks = [
  { label: 'fetch(', regex: /\bfetch\s*\(/ },
  { label: 'XMLHttpRequest', regex: /\bXMLHttpRequest\b/ },
  { label: 'WebSocket', regex: /\bWebSocket\b/ },
  { label: 'axios', regex: /\baxios\b/ },
  { label: 'new EventSource', regex: /\bnew\s+EventSource\b/ },
  { label: 'navigator.sendBeacon', regex: /\bnavigator\.sendBeacon\b/ },
  {
    label: 'computed network access',
    regex: /\[\s*['"](?:fetch|XMLHttpRequest|WebSocket|sendBeacon|EventSource|axios)['"]\s*\]/,
  },
] as const;

/** Remote assets in markup or CSS would break the local-only guarantee. */
const remoteAssetChecks = [
  { label: 'remote src/href', regex: /\b(?:src|href)\s*=\s*['"]\s*(?:https?:)?\/\//i },
  { label: 'remote @import', regex: /@import[^;]*https?:\/\//i },
  { label: 'remote url()', regex: /url\(\s*['"]?\s*(?:https?:)?\/\//i },
] as const;

const sdkPatterns = [
  'ollama',
  'languagetool',
  'openai',
  'anthropic',
  'langchain',
  '@google/generative-ai',
  'transformers.js',
] as const;

const sdkChecks = sdkPatterns.map((pattern) => ({
  pattern,
  regex: new RegExp(escapeRegExp(pattern), 'i'),
}));

const providerRel = path.join('packages/core/ai/Provider.ts');
const providerAbs = path.join(repoRoot, providerRel);

describe('offline compliance guardrail', () => {
  it('discovers shipped TS/TSX source across the four scan roots', () => {
    expect(sourceFiles.length, 'no source files were discovered').toBeGreaterThan(0);

    for (const file of sourceFiles) {
      const relative = rel(file);
      expect(
        SCAN_ROOTS.some((root) => relative === root || relative.startsWith(`${root}${path.sep}`)),
        `discovered file is outside the scan roots: ${relative}`,
      ).toBe(true);
      expect(path.isAbsolute(file)).toBe(true);
    }

    expect(
      sourceFiles.some((file) => file === providerAbs),
      'the AI seam Provider.ts was not part of the scan',
    ).toBe(true);
  });

  it('ships no network API calls', () => {
    const violations: string[] = [];
    for (const file of sourceFiles) {
      const content = read(file);
      for (const check of networkChecks) {
        if (check.regex.test(content)) {
          violations.push(`${rel(file)} -> ${check.label}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('ships no remote assets in HTML or CSS', () => {
    const violations: string[] = [];
    for (const file of sourceFiles) {
      if (!/\.(html|css)$/.test(file)) continue;
      const content = read(file);
      for (const check of remoteAssetChecks) {
        if (check.regex.test(content)) {
          violations.push(`${rel(file)} -> ${check.label}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('does not import or reference Ollama / LanguageTool / LLM SDKs', () => {
    const violations: string[] = [];
    for (const file of sourceFiles) {
      const content = read(file);
      for (const check of sdkChecks) {
        if (check.regex.test(content)) {
          violations.push(`${rel(file)} -> ${check.pattern}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps a single AI seam with Provider, NullProvider and the placeholder', () => {
    expect(existsSync(providerAbs), `${providerRel} is missing`).toBe(true);
    const content = read(providerAbs);
    expect(content).toMatch(/\bexport\s+interface\s+Provider\b/);
    expect(content).toMatch(/\bexport\s+class\s+NullProvider\b/);
    expect(content).toContain('AI not connected');
  });

  it('has no other AI Provider implementation under packages/core', () => {
    const coreRoot = path.join(repoRoot, 'packages/core') + path.sep;
    // The AI barrel only re-exports the seam; it does not define a provider.
    const aiBarrel = path.join(repoRoot, 'packages/core/ai/index.ts');
    const otherCoreFiles = sourceFiles.filter(
      (file) => file.startsWith(coreRoot) && file !== providerAbs && file !== aiBarrel,
    );
    const offenders: string[] = [];
    for (const file of otherCoreFiles) {
      const content = read(file);
      const implementsProvider = /\bimplements\s+Provider\b/.test(content);
      const definesProvider =
        /\binterface\s+Provider\b/.test(content) ||
        /\btype\s+Provider\b/.test(content) ||
        /\bclass\s+NullProvider\b/.test(content);
      if (implementsProvider || definesProvider) {
        offenders.push(rel(file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
