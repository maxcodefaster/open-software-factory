import everforestDark from "@shikijs/themes/everforest-dark";
import everforestLight from "@shikijs/themes/everforest-light";

const factoryLightColors: Record<string, string> = {
  ...(everforestLight.colors ?? {}),
  "editor.background": "#f5f6f2",
  "editor.foreground": "#202521",
  "editor.lineHighlightBackground": "#eef0eb",
  "editor.selectionBackground": "#ccd9d7",
  "editor.inactiveSelectionBackground": "#e0e6e0",
  "editorCursor.foreground": "#315d64",
  "editorLineNumber.foreground": "#5d665d",
  "editorLineNumber.activeForeground": "#39403b",
  "editorBracketHighlight.foreground1": "#315d64",
  "editorBracketHighlight.foreground2": "#927137",
  "editorBracketHighlight.foreground3": "#47735d",
  "editorBracketHighlight.foreground4": "#735b85",
  "editorBracketHighlight.foreground5": "#3f5e83",
  "editorBracketHighlight.foreground6": "#9a4f45",
  "editorIndentGuide.background1": "#dfe3dc",
  "editorIndentGuide.activeBackground1": "#b8c3bc",
  "editorStickyScroll.background": "#eef0eb",
  "editorStickyScrollHover.background": "#e4e8e2",
  "breadcrumb.background": "#f5f6f2",
  "breadcrumb.foreground": "#596359",
  "breadcrumb.focusForeground": "#202521",
  "breadcrumb.activeSelectionForeground": "#183e44",
  "sideBar.background": "#eef0eb",
  "sideBar.foreground": "#39403b",
  "sideBarSectionHeader.background": "#e6e9e3",
  "sideBarSectionHeader.foreground": "#202521",
  "activityBar.background": "#e6e9e3",
  "activityBar.foreground": "#183e44",
  "activityBar.inactiveForeground": "#646b64",
  "statusBar.background": "#e6e9e3",
  "statusBar.foreground": "#39403b",
  "statusBar.border": "#d7dbd4",
  "statusBar.noFolderBackground": "#e6e9e3",
  "statusBar.noFolderForeground": "#39403b",
  "panel.background": "#f5f6f2",
  "panel.border": "#d7dbd4",
  "button.background": "#315d64",
  "button.foreground": "#ffffff",
  "button.hoverBackground": "#234b52",
  "button.secondaryBackground": "#e4e8e2",
  "button.secondaryForeground": "#202521",
  descriptionForeground: "#596359",
  "list.activeSelectionBackground": "#d9e2df",
  "list.activeSelectionForeground": "#183e44",
  "list.hoverBackground": "#e4e8e2",
  focusBorder: "#50777c",
  "terminal.background": "#f5f6f2",
  "terminal.foreground": "#202521",
  "terminalCursor.foreground": "#315d64",
  "terminal.selectionBackground": "#ccd9d7",
  "tab.activeBackground": "#f5f6f2",
  "tab.inactiveBackground": "#eef0eb",
  "editorGroupHeader.tabsBackground": "#eef0eb",
};

// Upstream Everforest Light TextMate & semantic tokens paired with Factory's verified light chrome.
export const factoryTheme = {
  id: "factory-light",
  label: "Factory Light",
  uiTheme: "vs" as const,
  json: {
    semanticHighlighting: true,
    colors: factoryLightColors,
    tokenColors: everforestLight.tokenColors ?? [],
    semanticTokenColors: everforestLight.semanticTokenColors ?? {},
  },
};

// Optional dark variant backed by upstream Everforest Dark TextMate & semantic tokens.
export const factoryDarkTheme = {
  id: "factory-dark",
  label: "Factory Dark",
  uiTheme: "vs-dark" as const,
  json: {
    semanticHighlighting: true,
    colors: {
      ...(everforestDark.colors ?? {}),
      "editorCursor.foreground": "#83c092",
      focusBorder: "#7fbbb3",
    },
    tokenColors: everforestDark.tokenColors ?? [],
    semanticTokenColors: everforestDark.semanticTokenColors ?? {},
  },
};

// The minimal composition omits Theia's terminal extension and its CSS color registrations.
// xterm consumes the same palette directly, including readable ANSI colors on a light canvas.
export const factoryTerminalTheme = {
  background: factoryTheme.json.colors["terminal.background"],
  foreground: factoryTheme.json.colors["terminal.foreground"],
  cursor: factoryTheme.json.colors["terminalCursor.foreground"],
  cursorAccent: factoryTheme.json.colors["terminal.background"],
  selectionBackground: factoryTheme.json.colors["terminal.selectionBackground"],
  black: "#202521",
  red: "#9a4f45",
  green: "#47735d",
  yellow: "#82601f",
  blue: "#3f5e83",
  magenta: "#735b85",
  cyan: "#315d64",
  white: "#646b64",
  brightBlack: "#646b64",
  brightRed: "#9a4f45",
  brightGreen: "#47735d",
  brightYellow: "#82601f",
  brightBlue: "#3f5e83",
  brightMagenta: "#735b85",
  brightCyan: "#315d64",
  brightWhite: "#202521",
};

export const factoryDarkTerminalTheme = {
  background: factoryDarkTheme.json.colors["editor.background"] ?? "#2d353b",
  foreground: factoryDarkTheme.json.colors["editor.foreground"] ?? "#d3c6aa",
  cursor: "#83c092",
  cursorAccent: factoryDarkTheme.json.colors["editor.background"] ?? "#2d353b",
  selectionBackground: "#495156",
  black: "#343f44",
  red: "#e67e80",
  green: "#a7c080",
  yellow: "#dbbc7f",
  blue: "#7fbbb3",
  magenta: "#d699b6",
  cyan: "#83c092",
  white: "#d3c6aa",
  brightBlack: "#859289",
  brightRed: "#e67e80",
  brightGreen: "#a7c080",
  brightYellow: "#dbbc7f",
  brightBlue: "#7fbbb3",
  brightMagenta: "#d699b6",
  brightCyan: "#83c092",
  brightWhite: "#ece2cc",
};

export type FactoryThemeMode = "light" | "dark";

export function factoryTerminalThemeForMode(mode: FactoryThemeMode) {
  return mode === "dark" ? factoryDarkTerminalTheme : factoryTerminalTheme;
}

export function factoryThemeIDForMode(mode: FactoryThemeMode): string {
  return mode === "dark" ? factoryDarkTheme.id : factoryTheme.id;
}

export function parseFactoryThemeMessage(value: unknown): FactoryThemeMode | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    !("type" in value) ||
    value.type !== "factory:set-theme" ||
    !("theme" in value)
  )
    return undefined;
  return value.theme === "dark" ? "dark" : value.theme === "light" ? "light" : undefined;
}
