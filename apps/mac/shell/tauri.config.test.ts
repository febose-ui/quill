import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHECK_SELECTION_SHORTCUT } from './bridge/shortcut';

interface SystemTrayConfig {
  iconPath: string;
  iconAsTemplate?: boolean;
}

interface TauriSection {
  systemTray?: SystemTrayConfig;
  /** Tauri v1 has no config field for global shortcuts; they are runtime-only. */
  globalShortcut?: string;
}

interface TauriConfig {
  build?: { distDir?: string; withGlobalTauri?: boolean };
  tauri?: TauriSection;
}

const shellDir = import.meta.dirname ?? '.';
// Tauri builds with the config inside src-tauri/ (watched by build.rs/cargo),
// NOT the stale copy at the shell root.
const configPath = path.resolve(shellDir, 'src-tauri/tauri.conf.json');
const outerConfigPath = path.resolve(shellDir, 'tauri.conf.json');
const raw = readFileSync(configPath, 'utf8');
const config = JSON.parse(raw) as TauriConfig;

describe('src-tauri/tauri.conf.json (the config used by the build)', () => {
  it('declares a menu-bar (system tray) template icon', () => {
    expect(config.tauri?.systemTray?.iconPath).toBe('icons/icon.png');
    expect(config.tauri?.systemTray?.iconAsTemplate).toBe(true);
  });

  it('registers the Cmd+Shift+. global shortcut at runtime in the Tauri shell', () => {
    // Tauri v1 has no config field for global shortcuts; the accelerator is
    // registered with global_shortcut_manager().register(...) in main.rs.
    expect(config.tauri?.globalShortcut).toBeUndefined();
    const mainRs = readFileSync(path.resolve(shellDir, 'src-tauri/src/main.rs'), 'utf8');
    expect(mainRs).toContain('global_shortcut_manager()');
    expect(mainRs).toContain(CHECK_SELECTION_SHORTCUT);
    expect(CHECK_SELECTION_SHORTCUT).toBe('Cmd+Shift+.');
  });

  it('injects the Tauri API the webview listens and invokes through', () => {
    // Without this Tauri v1 leaves `window.__TAURI__.event` undefined, and the
    // shortcut event reaches nobody.
    expect(config.build?.withGlobalTauri).toBe(true);
  });

  it('contains no network URLs or runtime network APIs', () => {
    expect(raw).not.toMatch(/https?:\/\//);
    expect(raw).not.toMatch(/\bfetch\b|XMLHttpRequest|WebSocket|\baxios\b/);
  });

  it('keeps the outer config copy in agreement with the built one', () => {
    const outerRaw = readFileSync(outerConfigPath, 'utf8');
    const outer = JSON.parse(outerRaw) as TauriConfig;

    // The shortcut is registered at runtime in both; neither copy invents a
    // config field, and the tray/template-icon settings must match exactly.
    expect(outer.tauri?.globalShortcut).toBeUndefined();
    expect(outer.tauri?.systemTray).toEqual(config.tauri?.systemTray);

    // distDir is relative to each config's own directory; both must resolve
    // to the same webview bundle even though the strings differ.
    expect(path.resolve(path.dirname(configPath), config.build?.distDir ?? '')).toBe(
      path.resolve(path.dirname(outerConfigPath), outer.build?.distDir ?? ''),
    );
    expect(outer.build?.withGlobalTauri).toBe(config.build?.withGlobalTauri);
    expect(outerRaw).not.toMatch(/https?:\/\//);
  });
});
