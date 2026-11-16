import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The helper's own build script and the Rust spawn path must agree. A default
 * `./build.sh` writes the binary at exactly the path `commands.rs` spawns;
 * without this assertion the two silently drift (the original bug).
 */
const macRoot = path.resolve(import.meta.dirname ?? '.', '..');
const buildScript = readFileSync(path.join(macRoot, 'selection/build.sh'), 'utf8');
const commandsRs = readFileSync(path.join(macRoot, 'shell/src-tauri/src/commands.rs'), 'utf8');

function buildDefaultOutput(): string {
  const match = /\$\{1:-([^}]+)\}/.exec(buildScript);
  if (!match) throw new Error('could not find the default OUTPUT in selection/build.sh');
  return match[1] as string;
}

function rustHelperRelativePath(): string {
  const match = /HELPER_RELATIVE_PATH:\s*&str\s*=\s*"([^"]+)"/.exec(commandsRs);
  if (!match) throw new Error('could not find HELPER_RELATIVE_PATH in commands.rs');
  return match[1] as string;
}

describe('selection helper canonical build path', () => {
  it('build.sh default output resolves to the path Rust spawns', () => {
    const builtAt = path.resolve(path.join(macRoot, 'selection'), buildDefaultOutput());
    const spawnedAt = path.resolve(path.join(macRoot, 'shell/src-tauri'), rustHelperRelativePath());

    expect(builtAt).toBe(spawnedAt);
    expect(builtAt).toBe(path.join(macRoot, 'selection', 'quill-selection'));
  });

  it('does not use a stale bin/ output directory', () => {
    expect(buildDefaultOutput()).not.toContain('bin/');
    expect(rustHelperRelativePath()).not.toContain('bin/');
    expect(buildScript).toContain('mkdir -p "$(dirname "$OUTPUT")"');
  });

  it('documents the canonical path in the helper README', () => {
    const readme = readFileSync(path.join(macRoot, 'selection/README.md'), 'utf8');
    expect(readme).toContain('./quill-selection');
    expect(readme).not.toContain('bin/quill-selection');
  });
});
