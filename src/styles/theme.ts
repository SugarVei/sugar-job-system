// ============================================================
// 主题定义 —— 7 个 Apple 灵感预设（暖玫瑰 / 标准蓝 / 米白 / 蜜桃 / 绿色 / 蓝色 / 灰色）
// 每个预设均提供完整的底色、表面、线条、文字、强调色与三束环境光晕变量，
// 由 ThemeContext 统一注入 :root，与自定义配色工作室共享一套 --sugar-* 语义契约。
// ============================================================

export type PresetThemeKey = 'neutral' | 'pink' | 'blue' | 'green' | 'gray' | 'cream' | 'peach';
export type ThemeKey = PresetThemeKey | 'custom';

export interface ThemeDef {
  /** 中文名（用于 title 提示） */
  name: string;
  /** 内阴影晕影色（头像选择器遮罩） */
  vig: string;
  /** 主题代表色（头像选择器遮罩着色） */
  dot: string;
  /** 主重点色（按钮高亮 / 进度条 / 强调描边等随主题联动） */
  accent: string;
  /** 重点色的浅色版（卡片装饰、标签底色） */
  accentSoft: string;
}

export interface PresetThemeDef extends ThemeDef {
  background: string;
  surface: string;
  surfaceMuted: string;
  line: string;
  lineControl: string;
  ink: string;
  inkSecondary: string;
  muted: string;
  onAccent: string;
  ambient1: string;
  ambient2: string;
  ambient3: string;
}

export const THEMES: Record<PresetThemeKey, PresetThemeDef> = {
  pink: {
    name: '暖玫瑰',
    vig: 'rgba(158, 62, 86, 0.06)',
    dot: '#C26B82',
    accent: '#9E3E56',
    accentSoft: '#F6E3E8',
    background: '#FAF4F6',
    surface: '#FFFFFF',
    surfaceMuted: '#F2E7EB',
    line: '#E5D6DC',
    lineControl: '#8E7780',
    ink: '#1F181B',
    inkSecondary: '#54434A',
    muted: '#6E5B62',
    onAccent: '#FFFFFF',
    ambient1: '#F8D8E2',
    ambient2: '#EAE2F5',
    ambient3: '#FFFFFF',
  },
  neutral: {
    name: '标准蓝',
    vig: 'rgba(0, 102, 204, 0.06)',
    dot: '#0066CC',
    accent: '#0066CC',
    accentSoft: '#E3EEFC',
    background: '#F3F6FB',
    surface: '#FFFFFF',
    surfaceMuted: '#E8EEF7',
    line: '#D7E0ED',
    lineControl: '#738096',
    ink: '#161B24',
    inkSecondary: '#424D5E',
    muted: '#5B6678',
    onAccent: '#FFFFFF',
    ambient1: '#D6E7FF',
    ambient2: '#E0EEFF',
    ambient3: '#FFFFFF',
  },
  cream: {
    name: '米白',
    vig: 'rgba(125, 91, 34, 0.06)',
    dot: '#DFCFAF',
    accent: '#7D5B22',
    accentSoft: '#F2E8D5',
    background: '#F7F4EE',
    surface: '#FDFCF9',
    surfaceMuted: '#EDE7DC',
    line: '#DFD6C7',
    lineControl: '#807769',
    ink: '#1D1B17',
    inkSecondary: '#514C43',
    muted: '#696256',
    onAccent: '#FFFFFF',
    ambient1: '#EFE3CC',
    ambient2: '#E9ECEF',
    ambient3: '#FFFFFF',
  },
  peach: {
    name: '蜜桃',
    vig: 'rgba(162, 79, 46, 0.06)',
    dot: '#E4AE92',
    accent: '#A24F2E',
    accentSoft: '#F7E4DA',
    background: '#FAF4F0',
    surface: '#FFFFFF',
    surfaceMuted: '#F2E7E0',
    line: '#E5D7CE',
    lineControl: '#8B786D',
    ink: '#211A16',
    inkSecondary: '#57473E',
    muted: '#705E54',
    onAccent: '#FFFFFF',
    ambient1: '#FADCD0',
    ambient2: '#F5E8DC',
    ambient3: '#FFFFFF',
  },
  green: {
    name: '绿色',
    vig: 'rgba(36, 110, 63, 0.06)',
    dot: '#8DC7A0',
    accent: '#246E3F',
    accentSoft: '#DFF0E5',
    background: '#F2F7F4',
    surface: '#FFFFFF',
    surfaceMuted: '#E5EFE9',
    line: '#D3E2D9',
    lineControl: '#6D8276',
    ink: '#151E19',
    inkSecondary: '#3E4F45',
    muted: '#55695D',
    onAccent: '#FFFFFF',
    ambient1: '#D2ECD9',
    ambient2: '#DFECEF',
    ambient3: '#FFFFFF',
  },
  blue: {
    name: '蓝色',
    vig: 'rgba(47, 84, 150, 0.08)',
    dot: '#8BB2EA',
    accent: '#2F5496',
    accentSoft: '#DEE8FA',
    background: '#F1F5FB',
    surface: '#FFFFFF',
    surfaceMuted: '#E4ECF8',
    line: '#D2DDF0',
    lineControl: '#6F7E9B',
    ink: '#141A26',
    inkSecondary: '#3E4A63',
    muted: '#57647D',
    onAccent: '#FFFFFF',
    ambient1: '#CFE0FC',
    ambient2: '#E3E6F8',
    ambient3: '#FFFFFF',
  },
  gray: {
    name: '灰色',
    vig: 'rgba(67, 73, 87, 0.08)',
    dot: '#A7ADB8',
    accent: '#434957',
    accentSoft: '#E6E8EE',
    background: '#F3F4F6',
    surface: '#FFFFFF',
    surfaceMuted: '#E7E9EE',
    line: '#D7DBE2',
    lineControl: '#757B87',
    ink: '#181A1F',
    inkSecondary: '#474B54',
    muted: '#5F646F',
    onAccent: '#FFFFFF',
    ambient1: '#DDE2EC',
    ambient2: '#E7E9EF',
    ambient3: '#FFFFFF',
  },
};

export function presetThemeTokens(theme: PresetThemeDef): Record<string, string> {
  return {
    '--sugar-background': theme.background,
    '--sugar-shell': theme.background,
    '--sugar-canvas': theme.background,
    '--sugar-surface': theme.surface,
    '--sugar-surface-muted': theme.surfaceMuted,
    '--sugar-surface-sunken': theme.surfaceMuted,
    '--sugar-line': theme.line,
    '--sugar-line-control': theme.lineControl,
    '--sugar-ink': theme.ink,
    '--sugar-ink-secondary': theme.inkSecondary,
    '--sugar-muted': theme.muted,
    '--sugar-ink-tertiary': theme.muted,
    '--sugar-on-ink': theme.surface,
    '--sugar-primary': theme.accent,
    '--sugar-accent': theme.accent,
    '--sugar-accent-soft': theme.accentSoft,
    '--sugar-on-accent': theme.onAccent,
    '--sugar-ambient-1': theme.ambient1,
    '--sugar-ambient-2': theme.ambient2,
    '--sugar-ambient-3': theme.ambient3,
  };
}

export const THEME_ORDER: PresetThemeKey[] = ['pink', 'neutral', 'cream', 'peach', 'green', 'blue', 'gray'];

// ---- 固定品牌色（不随主题变化的中性骨架色） ----
export const INK = '#1F181B';
export const CREAM = '#fffdf8';
export const SUGAR_YELLOW = '#f4c84a';
export const SUGAR_CORAL = '#f0613f';
