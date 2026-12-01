import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Palette } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import { THEMES, THEME_ORDER, type ThemeKey } from '../styles/theme';
import { openPaletteStudio } from '../lib/paletteStudioRoute';
import '../styles/customPalette.css';

export default function ThemeSwitcher() {
  const { themeKey, setThemeKey, customPalette, autoCycle, setAutoCycle } = useTheme();
  const [open, setOpen] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!group.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const choose = (key: ThemeKey) => {
    setAutoCycle(false);
    setThemeKey(key);
    setOpen(false);
    trigger.current?.focus();
  };
  return <div className="appearance" ref={group} onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <div className="appearance-bar">
      <div className="appearance-swatches" role="group" aria-label="快捷配色">
        {THEME_ORDER.map(key => (
          <button type="button" key={key} aria-label={`切换${THEMES[key].name}主题`}
            title={THEMES[key].name} aria-pressed={themeKey === key}
            onClick={() => { setAutoCycle(false); setThemeKey(key); }}>
            <span style={{ backgroundColor: THEMES[key].accent }} />
          </button>
        ))}
      </div>
      <button ref={trigger} className="appearance-trigger" type="button" aria-expanded={open}
        aria-label="外观" title="外观" aria-controls={id} onClick={() => setOpen(!open)}>
        <Palette size={17} aria-hidden="true" /><span>外观</span><ChevronDown size={14} aria-hidden="true" />
      </button>
    </div>
    {open && <section className="appearance-menu" id={id} aria-label="外观设置">
      <h2>外观</h2>
      <div className="appearance-options">
        {THEME_ORDER.map(key => <button key={key} type="button" aria-pressed={key === themeKey} onClick={() => choose(key)}>
          <i aria-hidden="true" style={{ background: THEMES[key].accent }} />{THEMES[key].name}
          {key === themeKey && <Check size={15} aria-hidden="true" />}
        </button>)}
        {customPalette && <button type="button" aria-pressed={themeKey === 'custom'} onClick={() => choose('custom')}>我的配色</button>}
      </div>
      <label><input type="checkbox" checked={autoCycle} onChange={e => setAutoCycle(e.target.checked)} />自动轮换配色</label>
      <button type="button" className="appearance-link" onClick={() => { setOpen(false); setAutoCycle(false); openPaletteStudio(); }}>自定义配色</button>
      <a href="https://github.com/SugarVei/sugar-job-system" target="_blank" rel="noopener noreferrer">查看项目源码 ↗</a>
    </section>}
  </div>;
}
