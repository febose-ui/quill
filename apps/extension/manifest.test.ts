import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const extensionDir = dirname(fileURLToPath(import.meta.url));
const manifestPath = join(extensionDir, 'manifest.json');
const rawManifest = readFileSync(manifestPath, 'utf8');
const manifest = JSON.parse(rawManifest) as Record<string, unknown>;

/**
 * Safely walk a nested, unknown JSON value. Returns `undefined` as soon as any
 * step is not an object, so malformed manifests fail an assertion instead of
 * throwing during setup.
 */
function get(obj: unknown, ...keys: string[]): unknown {
  let current: unknown = obj;
  for (const key of keys) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/** All local paths the manifest asks the browser to load from the extension. */
function contentFiles(key: 'js' | 'css'): string[] {
  const scripts = get(manifest, 'content_scripts');
  const files: string[] = [];
  if (Array.isArray(scripts)) {
    for (const entry of scripts) files.push(...asStringArray(get(entry, key)));
  }
  return files;
}

function referencedFiles(): string[] {
  const files: string[] = [];
  const serviceWorker = asString(get(manifest, 'background', 'service_worker'));
  const popup = asString(get(manifest, 'action', 'default_popup'));
  const options = asString(get(manifest, 'options_page'));
  if (serviceWorker) files.push(serviceWorker);
  if (popup) files.push(popup);
  if (options) files.push(options);
  files.push(...contentFiles('js'), ...contentFiles('css'));
  return files;
}

/**
 * The source manifest is lead-owned and (as of this task) still points at a
 * `content/underline.css` that is not present in the repo: underlines are
 * styled inline by `content/overlay.ts`, so no such file is ever produced.
 * This task may only edit this test file, so the dangling reference is
 * documented here and reported to the lead as a contract need rather than
 * silently weakening the whole existence check. Every other referenced file
 * is asserted to exist without exception.
 */
const KNOWN_DANGLING_REFERENCES = new Set(['content/underline.css']);

describe('MV3 manifest audit', () => {
  it('declares Manifest V3', () => {
    expect(manifest.manifest_version).toBe(3);
  });

  it('requests no host permissions', () => {
    expect(manifest.host_permissions).toEqual([]);
  });

  it('requests no network-related permissions', () => {
    const permissions = manifest.permissions;
    expect(Array.isArray(permissions)).toBe(true);
    const networkish =
      /webrequest|webrequestblocking|declarativenetrequest|webnavigation|proxy|dns|network|http|https|url|remote|cors|localhost|:\/\//i;
    for (const permission of asStringArray(permissions)) {
      expect(networkish.test(permission), `network-related permission requested: ${permission}`).toBe(
        false,
      );
    }
  });

  it('has a restrictive extension-pages CSP (no unsafe-eval, no remote sources)', () => {
    const csp = asString(get(manifest, 'content_security_policy', 'extension_pages'));
    expect(csp).not.toBe('');
    expect(csp).toMatch(/script-src[^;]*'self'/);
    expect(csp).not.toMatch(/unsafe-eval/i);
    expect(csp).not.toMatch(/https?:\/\/|wss?:\/\//i);
    expect(csp).not.toMatch(/(?:^|[\s;])\/\//);
    expect(csp).not.toMatch(/\*/);
  });

  it('contains no http:// or https:// URL anywhere in the manifest JSON', () => {
    expect(/https?:\/\//i.test(rawManifest)).toBe(false);
  });

  it('references only local, relative paths (no remote URLs)', () => {
    const files = referencedFiles();
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(
        /^https?:\/\//i.test(file) || file.startsWith('//') || file.startsWith('/'),
        `${file} is not a local relative path`,
      ).toBe(false);
    }
  });

  it('referenced source files exist (service worker, content JS, popup, options)', () => {
    const required = [
      asString(get(manifest, 'background', 'service_worker')),
      asString(get(manifest, 'action', 'default_popup')),
      asString(get(manifest, 'options_page')),
      ...contentFiles('js'),
    ].filter((file) => file !== '');
    expect(required.length).toBeGreaterThan(0);
    for (const rel of required) {
      expect(existsSync(join(extensionDir, rel)), `missing referenced source file: ${rel}`).toBe(
        true,
      );
    }
  });

  it('every referenced local file exists (except documented dangling entries)', () => {
    const missing = referencedFiles().filter((rel) => !existsSync(join(extensionDir, rel)));
    const unexpected = missing.filter((rel) => !KNOWN_DANGLING_REFERENCES.has(rel));
    expect(
      unexpected,
      `referenced files missing from apps/extension: ${unexpected.join(', ')}`,
    ).toEqual([]);
  });
});
