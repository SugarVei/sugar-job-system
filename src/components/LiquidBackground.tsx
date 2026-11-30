import './LiquidBackground.css';

// ============================================================
// 应用背景：纯净浅暖底色 + 当前主题强调色的多层柔和光晕（无点阵）
// 底色读 --sugar-background（自定义配色）或默认浅暖底色，
// 光晕读 ThemeContext 写入的 --sugar-accent / --sugar-accent-soft，
// 配合上层磨砂玻璃卡片呈现细腻柔和的光影层次。
// ============================================================
export default function LiquidBackground() {
  return <div className="sugar-app-backdrop" aria-hidden="true" />;
}
