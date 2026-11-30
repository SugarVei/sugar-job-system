import { useTheme } from '../contexts/ThemeContext';

// ============================================================
// 空状态 / 加载占位
// ============================================================
export default function EmptyState({
  text,
  actionLabel,
  onAction,
}: {
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { theme } = useTheme();
  return (
    <div
      className="sugar-empty-state"
      style={{
        background: 'var(--sugar-glass-card-bg, var(--sugar-surface, #fffdf8))',
        border: 'var(--sugar-glass-card-border, 1px solid rgba(228, 221, 207, 0.72))',
        borderRadius: 22,
        boxShadow: 'var(--sugar-glass-card-shadow, 0 6px 18px rgba(60,50,35,.05))',
        backdropFilter: 'var(--sugar-glass-filter, none)',
        WebkitBackdropFilter: 'var(--sugar-glass-filter, none)',
        padding: '48px 24px',
        textAlign: 'center',
        color: 'var(--sugar-ink-tertiary)',
        fontSize: 14.5,
      }}
    >
      <div style={{ fontSize: 38, marginBottom: 10 }}>🍬</div>
      <div>{text}</div>
      {actionLabel && onAction && (
        <button
          onClick={onAction}
          className="btn-press"
          style={{
            marginTop: 16,
            height: 42,
            padding: '0 22px',
            border: 'none',
            borderRadius: 12,
            background: theme.accent,
            color: '#fff',
            fontSize: 14,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
