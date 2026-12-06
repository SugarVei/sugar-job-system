(function initSugarTheme(root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.SugarTheme = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const STORAGE_KEY = "sugar_copilot_theme";

  const PRESETS = Object.freeze({
    pink: {
      name: "暖玫瑰",
      dot: "#C26B82",
      accent: "#9E3E56",
      accentSoft: "#F6E3E8",
      background: "#FAF4F6",
      surface: "#FFFFFF",
      surfaceMuted: "#F2E7EB",
      line: "#E5D6DC",
      lineControl: "#8E7780",
      ink: "#1F181B",
      inkSecondary: "#54434A",
      muted: "#6E5B62",
      onAccent: "#FFFFFF",
      ambient1: "#F8D8E2",
      ambient2: "#EAE2F5",
    },
    neutral: {
      name: "标准蓝",
      dot: "#0066CC",
      accent: "#0066CC",
      accentSoft: "#E3EEFC",
      background: "#F3F6FB",
      surface: "#FFFFFF",
      surfaceMuted: "#E8EEF7",
      line: "#D7E0ED",
      lineControl: "#738096",
      ink: "#161B24",
      inkSecondary: "#424D5E",
      muted: "#5B6678",
      onAccent: "#FFFFFF",
      ambient1: "#D6E7FF",
      ambient2: "#E0EEFF",
    },
    cream: {
      name: "米白",
      dot: "#DFCFAF",
      accent: "#7D5B22",
      accentSoft: "#F2E8D5",
      background: "#F7F4EE",
      surface: "#FDFCF9",
      surfaceMuted: "#EDE7DC",
      line: "#DFD6C7",
      lineControl: "#807769",
      ink: "#1D1B17",
      inkSecondary: "#514C43",
      muted: "#696256",
      onAccent: "#FFFFFF",
      ambient1: "#EFE3CC",
      ambient2: "#E9ECEF",
    },
    peach: {
      name: "蜜桃",
      dot: "#E4AE92",
      accent: "#A24F2E",
      accentSoft: "#F7E4DA",
      background: "#FAF4F0",
      surface: "#FFFFFF",
      surfaceMuted: "#F2E7E0",
      line: "#E5D7CE",
      lineControl: "#8B786D",
      ink: "#211A16",
      inkSecondary: "#57473E",
      muted: "#705E54",
      onAccent: "#FFFFFF",
      ambient1: "#FADCD0",
      ambient2: "#F5E8DC",
    },
    green: {
      name: "绿色",
      dot: "#8DC7A0",
      accent: "#246E3F",
      accentSoft: "#DFF0E5",
      background: "#F2F7F4",
      surface: "#FFFFFF",
      surfaceMuted: "#E5EFE9",
      line: "#D3E2D9",
      lineControl: "#6D8276",
      ink: "#151E19",
      inkSecondary: "#3E4F45",
      muted: "#55695D",
      onAccent: "#FFFFFF",
      ambient1: "#D2ECD9",
      ambient2: "#DFECEF",
    },
    blue: {
      name: "蓝色",
      dot: "#8BB2EA",
      accent: "#2F5496",
      accentSoft: "#DEE8FA",
      background: "#F1F5FB",
      surface: "#FFFFFF",
      surfaceMuted: "#E4ECF8",
      line: "#D2DDF0",
      lineControl: "#6F7E9B",
      ink: "#141A26",
      inkSecondary: "#3E4A63",
      muted: "#57647D",
      onAccent: "#FFFFFF",
      ambient1: "#CFE0FC",
      ambient2: "#E3E6F8",
    },
    gray: {
      name: "灰色",
      dot: "#A7ADB8",
      accent: "#434957",
      accentSoft: "#E6E8EE",
      background: "#F3F4F6",
      surface: "#FFFFFF",
      surfaceMuted: "#E7E9EE",
      line: "#D7DBE2",
      lineControl: "#757B87",
      ink: "#181A1F",
      inkSecondary: "#474B54",
      muted: "#5F646F",
      onAccent: "#FFFFFF",
      ambient1: "#DDE2EC",
      ambient2: "#E7E9EF",
    },
  });

  const ORDER = Object.freeze(["pink", "neutral", "cream", "peach", "green", "blue", "gray"]);

  function buildTokens(themeKey, customTokens) {
    if (themeKey === "custom" && customTokens && typeof customTokens === "object") {
      return { ...buildTokens("pink"), ...customTokens };
    }
    const p = PRESETS[themeKey] || PRESETS.pink;
    return {
      "--sugar-background": p.background,
      "--sugar-canvas": p.background,
      "--sugar-shell": p.background,
      "--sugar-surface": p.surface,
      "--sugar-surface-muted": p.surfaceMuted,
      "--sugar-surface-sunken": p.surfaceMuted,
      "--sugar-line": p.line,
      "--sugar-line-control": p.lineControl,
      "--sugar-ink": p.ink,
      "--sugar-ink-secondary": p.inkSecondary,
      "--sugar-muted": p.muted,
      "--sugar-accent": p.accent,
      "--sugar-primary": p.accent,
      "--sugar-accent-soft": p.accentSoft,
      "--sugar-on-accent": p.onAccent,
      "--sugar-ambient-1": p.ambient1,
      "--sugar-ambient-2": p.ambient2,
    };
  }

  function applyThemeToDocument(themeState, doc) {
    const targetDoc = doc || root?.document;
    if (!targetDoc?.documentElement) return;
    const key = themeState?.themeKey && (PRESETS[themeState.themeKey] || themeState.themeKey === "custom")
      ? themeState.themeKey
      : "pink";
    const tokens = buildTokens(key, themeState?.customTokens);
    targetDoc.documentElement.setAttribute("data-sugar-theme", key);
    for (const [prop, val] of Object.entries(tokens)) {
      targetDoc.documentElement.style.setProperty(prop, String(val));
    }
  }

  async function loadThemeState() {
    if (!root?.chrome?.storage?.local) {
      return { themeKey: "pink", customTokens: null };
    }
    const stored = await root.chrome.storage.local.get(STORAGE_KEY);
    const val = stored?.[STORAGE_KEY];
    if (val && typeof val === "object" && val.themeKey) {
      return val;
    }
    return { themeKey: "pink", customTokens: null };
  }

  async function saveThemeState(themeKey, customTokens = null) {
    const next = {
      themeKey: PRESETS[themeKey] || themeKey === "custom" ? themeKey : "pink",
      customTokens: themeKey === "custom" ? customTokens : null,
      updatedAt: new Date().toISOString(),
    };
    applyThemeToDocument(next);
    if (root?.chrome?.storage?.local) {
      await root.chrome.storage.local.set({ [STORAGE_KEY]: next });
    }
    return next;
  }

  function bootDocumentTheme() {
    loadThemeState()
      .then((state) => applyThemeToDocument(state))
      .catch(() => applyThemeToDocument({ themeKey: "pink" }));

    if (root?.chrome?.storage?.onChanged) {
      root.chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === "local" && changes[STORAGE_KEY]?.newValue) {
          applyThemeToDocument(changes[STORAGE_KEY].newValue);
        }
      });
    }
  }

  if (root?.document) {
    bootDocumentTheme();
  }

  return Object.freeze({
    STORAGE_KEY,
    PRESETS,
    ORDER,
    buildTokens,
    applyThemeToDocument,
    loadThemeState,
    saveThemeState,
  });
});
