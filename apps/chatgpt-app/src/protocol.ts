/** Version of the in-page overlay protocol; bump when the injected contract changes. */
export const CODEX_ADAPTER_VERSION = '0.2.0';

declare const __WOODFISH_CODEX_BUILD__: string | undefined;

/**
 * Identifies the exact bundle. A page already running a different build disposes it and
 * restarts, so upgrading Woodfish never leaves old code applying new settings.
 */
export const CODEX_BUILD_ID: string =
  typeof __WOODFISH_CODEX_BUILD__ === 'string' ? __WOODFISH_CODEX_BUILD__ : 'dev';

/** Global the in-page overlay publishes its controller under. */
export const CODEX_CONTROLLER_KEY = '__woodfishCodexController';

/** Global a CDP injection stores the settings under before the bundle runs. */
export const CODEX_CONFIG_KEY = '__woodfishCodexConfig';

/** Whether the current Codex process was started with Windows occlusion disabled. */
export const CODEX_KEEP_BACKGROUND_RENDERING_KEY = '__woodfishCodexKeepBackgroundRendering';

/**
 * Global an injection stores the effect plugins under (the list `@woodfish/effects` builds
 * from the user's effects folder) before the bundle runs.
 */
export const CODEX_EFFECTS_KEY = '__woodfishCodexEffects';

/** Global an injection stores the user's `user.css` (effects folder) under. */
export const CODEX_USER_CSS_KEY = '__woodfishCodexUserCss';

/**
 * Global holding how many times a reload was asked for (「刷新效果」, Ctrl+Alt+R,
 * `woodfish reload`). When it changes, every effect is restarted, failed ones included.
 */
export const CODEX_EFFECTS_RELOAD_KEY = '__woodfishCodexEffectsReload';

/**
 * CDP binding the page calls to reload every effect from disk (the settings page's
 * 「刷新效果」 button and Ctrl+Alt+R). The payload names the action: `reload` (anything
 * else unknown counts as reload), `open-user-css` or `reset-user-css`.
 */
export const CODEX_RELOAD_BINDING = '__woodfishCodexReload';

/** CDP binding the page reports effect failures through, so they reach the watcher log. */
export const CODEX_LOG_BINDING = '__woodfishCodexLog';

/**
 * CDP binding (`Runtime.addBinding`) the watcher installs in each main window. The in-app
 * settings panel calls it with a JSON settings patch; the watcher validates and saves it.
 */
export const CODEX_SETTINGS_BINDING = '__woodfishCodexSaveSettings';

/** localStorage key where the Codex++ user script keeps changes made in the panel. */
export const CODEX_USERSCRIPT_STORAGE_KEY = 'woodfish.codex.settings';

/** Prefix for every `<style>` id the overlay mounts. */
export const CODEX_STYLE_ID_PREFIX = 'woodfish-codex-';

/** Style ids required by Codex++ for user-script owned nodes. */
export const CODEX_PLUS_STYLE_ID_PREFIX = 'codex-plus-ext-woodfish-';

/** Attribute Codex++ uses to recognise nodes inserted by user scripts. */
export const CODEX_PLUS_NODE_ATTRIBUTE = 'data-codex-plus-ext';

/** URL of the Codex main window renderer. Other windows (overlays, quick chat) are skipped. */
export const CODEX_MAIN_WINDOW_URL = 'app://-/index.html';

/** Who injected the overlay. A user script takes priority over a CDP injection. */
export type CodexOverlaySource = 'cdp' | 'userscript';

/**
 * Codex Store package versions the selectors were verified against. `doctor` warns on
 * other versions; the overlay still runs and degrades per feature.
 */
export const TESTED_CODEX_VERSIONS: readonly string[] = Object.freeze([
  '26.1013.3656.0',
  '26.1218.6710.0',
]);

/** Root dataset keys (on `<html>`) the overlay writes; tooling reads them over CDP. */
export const CODEX_DATASET = {
  active: 'woodfishCodex',
  source: 'woodfishCodexSource',
  degraded: 'woodfishCodexDegraded',
} as const;

/**
 * CDP binding for background pictures, separate from the settings binding (which stays
 * capped at a few KB). The page sends a JSON `CodexBackgroundRequest`; the watcher answers
 * by calling the controller's `backgroundReply(nonce, reply)`.
 */
export const CODEX_BACKGROUND_BINDING = '__woodfishCodexBackground';

export type CodexBackgroundRequest =
  | { type: 'list'; nonce: string }
  | { type: 'list-workshop'; nonce: string }
  | { type: 'get-scene'; nonce: string; id: string }
  | { type: 'get'; nonce: string; id: string }
  | { type: 'upload'; nonce: string; name: string; data: string }
  | { type: 'upload-video'; nonce: string; name: string }
  | { type: 'get-thumbnail'; nonce: string; id: string }
  | { type: 'save-thumbnail'; nonce: string; id: string; data: string }
  | { type: 'remove'; nonce: string; id: string };

/** A saved background as the panel lists it. */
export interface CodexBackgroundEntry {
  id: string;
  name: string;
  video?: true;
}

export interface CodexWorkshopEntry extends CodexBackgroundEntry {
  kind: 'image' | 'video' | 'scene';
}

export const CODEX_WORKSHOP_SCENE_TYPE = 'application/x-woodfish-scene';

export type CodexBackgroundReply =
  | {
      ok: true;
      entries?: CodexBackgroundEntry[];
      workshop?: CodexWorkshopEntry[];
      id?: string;
      type?: string;
      data?: string;
      file?: true;
      scene?: Record<string, unknown>;
    }
  | { ok: false; error: string };
