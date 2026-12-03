import type { CSSProperties } from 'react';
import type { ThemeKey } from '../../styles/theme';

// 总览页卡片配色：7 套预设均随全局 --sugar-* 主题变量联动，自定义配色时跟随配色工作室生成的卡片槽位变量。
// 写成 --do-* 变量挂在总览根节点上，子卡片统一引用。
const basePalette = {
  surface: 'var(--sugar-surface)',
  line: 'var(--sugar-line)',
  accent: 'var(--sugar-accent)',
  tint: 'var(--sugar-accent-soft)',
};

const palettes = {
  neutral: basePalette,
  peach: basePalette,
  cream: basePalette,
  pink: basePalette,
  green: basePalette,
  blue: basePalette,
  gray: basePalette,
};

export function dashboardPaletteStyle(themeKey: ThemeKey): CSSProperties {
  const palette = themeKey === 'custom' ? {
    surface: 'var(--sugar-card-2-bg)', line: 'var(--sugar-card-2-border)',
    accent: 'var(--sugar-card-2-fg)', tint: 'var(--sugar-accent-soft)',
  } : palettes[themeKey];
  return Object.fromEntries(Object.entries(palette).map(([key, value]) => [`--do-${key}`, value])) as CSSProperties;
}
