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
  globalShortcut?: string;
}

interface TauriConfig {
  tauri?: TauriSection;
}

const configPath = path.resolve(import.meta.dirname ?? '.', 'tauri.conf.json');
const raw = readFileSync(configPath, 'utf8');
const config = JSON.parse(raw) as TauriConfig;

describe('tauri.conf.json', () => {
  it('declares a menu-bar (system tray) template icon', () => {
    expect(config.tauri?.systemTray?.iconPath).toBe('icons/icon.png');
    expect(config.tauri?.systemTray?.iconAsTemplate).toBe(true);
  });

  it('registers the Cmd+Shift+. global shortcut in the Tauri shell', () => {
    // Tauri v1 has no config field for global shortcuts; the accelerator is
    // registered at runtime with global_shortcut_manager().register(...).
    const mainRs = readFileSync(
      path.resolve(import.meta.dirname ?? '.', 'src-tauri/src/main.rs'),
      'utf8',
    );
    expect(mainRs).toContain('global_shortcut_manager()');
    expect(mainRs).toContain(CHECK_SELECTION_SHORTCUT);
    expect(CHECK_SELECTION_SHORTCUT).toBe('Cmd+Shift+.');
  });

  it('contains no network URLs or runtime network APIs', () => {
    expect(raw).not.toMatch(/https?:\/\//);
    expect(raw).not.toMatch(/\bfetch\b|XMLHttpRequest|WebSocket|\baxios\b/);
  });
});
