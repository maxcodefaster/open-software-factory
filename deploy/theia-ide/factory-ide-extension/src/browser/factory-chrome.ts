import type { FrontendApplicationContribution } from "@theia/core/lib/browser/frontend-application-contribution";
import { ApplicationShell } from "@theia/core/lib/browser/shell/application-shell";
import { StatusBar, StatusBarAlignment } from "@theia/core/lib/browser/status-bar/status-bar";
import { ThemeService } from "@theia/core/lib/browser/theming";
import type { Disposable } from "@theia/core/lib/common/disposable";
import { inject, injectable } from "@theia/core/shared/inversify";
import { EditorManager } from "@theia/editor/lib/browser/editor-manager";
import { MonacoThemingService } from "@theia/monaco/lib/browser/monaco-theming-service";
import { installAccessibility } from "./factory-accessibility";
import { bindFactoryFrameFocus } from "./factory-frame-focus";
import { authorizedFactoryOrigin } from "./factory-parent-context";
import {
  factoryDarkTheme,
  factoryTheme,
  factoryThemeIDForMode,
  parseFactoryThemeMessage,
} from "./factory-theme";
import { FactoryWorkspaceFiles, workspaceScheme } from "./factory-workspace-files";

@injectable()
export class FactoryChromeContribution implements FrontendApplicationContribution {
  #resizeObserver: ResizeObserver | undefined;
  #stopAccessibility: (() => void) | undefined;
  #themeRegistration: Disposable | undefined;
  #darkThemeRegistration: Disposable | undefined;
  #unbindFrameFocus: (() => void) | undefined;
  #unbindThemeMessages: (() => void) | undefined;
  #sourceSubscription: Disposable | undefined;
  #editorSubscription: Disposable | undefined;
  #wideExplorerWidth: number | undefined;

  constructor(
    @inject(ApplicationShell) private readonly shell: ApplicationShell,
    @inject(MonacoThemingService) private readonly monacoThemes: MonacoThemingService,
    @inject(ThemeService) private readonly themes: ThemeService,
    @inject(StatusBar) private readonly statusBar: StatusBar,
    @inject(FactoryWorkspaceFiles) private readonly files: FactoryWorkspaceFiles,
    @inject(EditorManager) private readonly editors: EditorManager,
  ) {}

  onDidInitializeLayout(): void {
    const editorSubscription = this.editors.onCurrentEditorChanged(() => {
      if (this.editors.currentEditor?.editor.uri.scheme === workspaceScheme)
        this.#collapseExplorerWhenNarrow();
    });
    // A phone cannot show the Explorer beside a file. Opening a file gives the editor the width.
    const narrowSubscription = this.editors.onCreated(() => this.#collapseExplorerWhenNarrow());
    this.#editorSubscription = {
      dispose: () => {
        editorSubscription.dispose();
        narrowSubscription.dispose();
      },
    };
    this.#sourceSubscription = this.files.onWatchConnectionChanged((disconnected) => {
      if (!disconnected.size) {
        this.statusBar.removeElement("factory-source-connection");
        return;
      }
      const unavailable = [...disconnected.values()].some((retrying) => !retrying);
      void this.statusBar.setElement("factory-source-connection", {
        text: unavailable ? "Source unavailable" : "Source reconnecting",
        tooltip: unavailable
          ? "Source access or its watch was rejected. Keep unsaved edits and reopen the Workspace."
          : "Source updates are reconnecting. Existing files and unsaved edits are retained.",
        alignment: StatusBarAlignment.LEFT,
        priority: 90,
      });
    });
    this.#unbindFrameFocus = bindFactoryFrameFocus(window);
    this.#stopAccessibility = installAccessibility(document);
    this.#themeRegistration = this.monacoThemes.registerParsedTheme(factoryTheme);
    this.#darkThemeRegistration = this.monacoThemes.registerParsedTheme(factoryDarkTheme);
    const queryTheme = new URLSearchParams(window.location.search).get("theme");
    const initialMode =
      queryTheme === "dark" || queryTheme === "light"
        ? queryTheme
        : typeof window.matchMedia === "function" &&
            window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
    this.themes.setCurrentTheme(factoryThemeIDForMode(initialMode), false);
    this.#bindThemeMessages();
    this.shell.rightPanelHandler.container.hide();
    // Embedded frames can resize before Theia installs its window listener, or while hidden.
    this.#resizeObserver = new ResizeObserver(() => {
      const width = this.shell.node.clientWidth;
      const panel = this.shell.leftPanelHandler;
      if (width > 0 && width < 600 && this.editors.currentEditor)
        this.#collapseExplorerWhenNarrow();
      if (width > 0 && width < 1000 && panel.dockPanel.isVisible) {
        const maximum = Math.max(140, Math.floor(width * 0.32));
        const current = panel.container.node.clientWidth;
        if (current > maximum) {
          this.#wideExplorerWidth ??= current;
          this.shell.resize(maximum, "left");
        }
      } else if (width >= 1000 && this.#wideExplorerWidth !== undefined) {
        this.shell.resize(this.#wideExplorerWidth, "left");
        this.#wideExplorerWidth = undefined;
      }
      this.shell.update();
    });
    this.#resizeObserver.observe(this.shell.node);
  }

  #bindThemeMessages(): void {
    let factoryOrigin: string | undefined;
    let pending: { origin: string; mode: "light" | "dark" } | undefined;
    let disposed = false;
    void authorizedFactoryOrigin(window.location.href, document.referrer)
      .then((origin) => {
        if (disposed) return;
        factoryOrigin = origin;
        if (pending && pending.origin === origin) {
          this.themes.setCurrentTheme(factoryThemeIDForMode(pending.mode), false);
          pending = undefined;
        }
      })
      .catch(() => {
        /* Ignore standalone/unauthorized contexts; initial theme remains active. */
      });
    const onMessage = (event: MessageEvent<unknown>) => {
      if (window.parent === window || event.source !== window.parent) return;
      const mode = parseFactoryThemeMessage(event.data);
      if (!mode) return;
      if (!factoryOrigin) {
        pending = { origin: event.origin, mode };
        return;
      }
      if (event.origin !== factoryOrigin) return;
      this.themes.setCurrentTheme(factoryThemeIDForMode(mode), false);
    };
    window.addEventListener("message", onMessage);
    this.#unbindThemeMessages = () => {
      disposed = true;
      window.removeEventListener("message", onMessage);
    };
  }

  #collapseExplorerWhenNarrow() {
    const width = this.shell.node.clientWidth;
    if (width > 0 && width < 600 && this.shell.leftPanelHandler.dockPanel.isVisible)
      void this.shell.collapsePanel("left");
  }

  onStop(): void {
    this.#sourceSubscription?.dispose();
    this.#editorSubscription?.dispose();
    void this.statusBar.removeElement("factory-source-connection");
    this.#unbindFrameFocus?.();
    this.#unbindThemeMessages?.();
    this.#stopAccessibility?.();
    this.#resizeObserver?.disconnect();
    this.#themeRegistration?.dispose();
    this.#darkThemeRegistration?.dispose();
  }
}
