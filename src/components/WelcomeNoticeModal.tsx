import { useEffect, useRef, useState } from 'react';
import './WelcomeNoticeModal.css';

const notes = [
  { id: 'welcome-graphics', title: '图形加速' },
  { id: 'welcome-performance', title: '性能设置' },
  { id: 'welcome-ai', title: 'AI 配置' },
];

function SettingsAddress({ page, label }: { page: 'system' | 'performance'; label: string }) {
  const address = `chrome://settings/${page}`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setMessage('已复制。请在电脑端 Chrome 地址栏粘贴并按回车。');
    } catch {
      inputRef.current?.focus();
      inputRef.current?.select();
      setMessage('请手动复制选中的地址，再粘贴到电脑端 Chrome 地址栏。');
    }
  }

  return (
    <>
      <div className="welcome-settings-address">
        <input ref={inputRef} type="text" readOnly aria-label={label + '地址'} value={address} onFocus={(event) => event.currentTarget.select()} />
        <button type="button" onClick={copyAddress} aria-label={'复制' + label + '地址'}>复制设置地址</button>
      </div>
      <p className="welcome-copy-status" role="status">{message}</p>
    </>
  );
}

export default function WelcomeNoticeModal({ onClose }: { onClose: () => void }) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const doneButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement;
    closeButtonRef.current?.focus();
    return () => { if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true }); };
  }, []);

  function jumpToNote(id: string) {
    const heading = document.getElementById(id);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  return (
    <div className="welcome-notice-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="welcome-notice" role="dialog" aria-modal="true" aria-labelledby="welcome-notice-title" aria-describedby="welcome-notice-intro"
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
          if (event.key !== 'Tab') return;
          if (event.shiftKey && event.target === closeButtonRef.current) {
            event.preventDefault();
            doneButtonRef.current?.focus();
          } else if (!event.shiftKey && event.target === doneButtonRef.current) {
            event.preventDefault();
            closeButtonRef.current?.focus();
          }
        }}>
        <header className="welcome-notice-header">
          <div>
            <h2 id="welcome-notice-title">让页面动画更流畅</h2>
          </div>
          <button ref={closeButtonRef} type="button" className="welcome-notice-close" onClick={onClose} aria-label="关闭使用提示">×</button>
        </header>

        <div className="welcome-notice-body">
          <p id="welcome-notice-intro" className="welcome-notice-intro">电脑端动画卡顿时，可将下方地址复制到 Chrome 地址栏。</p>
          <nav className="welcome-note-nav" aria-label="使用提示目录">
            {notes.map((note) => <button key={note.id} type="button" onClick={() => jumpToNote(note.id)}>{note.title}</button>)}
          </nav>

          <div className="welcome-notice-step">
            <div className="welcome-notice-step-heading"><span className="welcome-notice-step-number">1</span><h3 id="welcome-graphics" tabIndex={-1}>检查图形加速</h3></div>
            <SettingsAddress page="system" label="图形加速设置" />
            <p>开启「使用图形加速功能」，然后重启 Chrome。</p>
            <a className="welcome-notice-image-link" href="/images/chrome-graphics-acceleration.png" target="_blank" rel="noopener noreferrer" aria-label="查看 Chrome 图形加速设置原图">
              <img src="/images/chrome-graphics-acceleration.png" alt="Chrome 系统设置中已开启使用图形加速功能" />
              <span>点击查看原图 ↗</span>
            </a>
          </div>

          <div className="welcome-notice-step">
            <div className="welcome-notice-step-heading"><span className="welcome-notice-step-number">2</span><h3 id="welcome-performance" tabIndex={-1}>了解性能设置</h3></div>
            <SettingsAddress page="performance" label="性能设置" />
            <p>「替换 CPU 性能层级」建议保持默认。</p>
            <a className="welcome-notice-image-link" href="/images/chrome-performance-settings.jpg" target="_blank" rel="noopener noreferrer" aria-label="查看 Chrome 性能设置原图">
              <img src="/images/chrome-performance-settings.jpg" alt="Chrome 性能设置中的内存、预加载网页与替换 CPU 性能层级选项" />
              <span>点击查看原图 ↗</span>
            </a>
          </div>

          <div className="welcome-notice-ai">
            <h3 id="welcome-ai" tabIndex={-1}>AI 功能配置提醒</h3>
            <p>在「AI 设置」中填写 API Key。配置帮助可联系微信 <strong>18190199757</strong>。</p>
          </div>
        </div>

        <footer className="welcome-notice-footer">
          <a href="https://github.com/SugarVei/sugar-job-system" target="_blank" rel="noopener noreferrer" className="welcome-notice-star">去 GitHub 点 Star ↗</a>
          <button ref={doneButtonRef} type="button" className="welcome-notice-done" onClick={onClose}>知道了</button>
        </footer>
      </section>
    </div>
  );
}
