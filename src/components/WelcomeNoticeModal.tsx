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
            <span className="welcome-notice-eyebrow">使用提示</span>
            <h2 id="welcome-notice-title">让页面动画更流畅</h2>
          </div>
          <button ref={closeButtonRef} type="button" className="welcome-notice-close" onClick={onClose} aria-label="关闭使用提示">×</button>
        </header>

        <div className="welcome-notice-body">
          <p id="welcome-notice-intro" className="welcome-notice-intro">如果电脑端 Chrome 的动画有些卡顿，可以复制下方设置地址，粘贴到浏览器地址栏并按回车。</p>
          <nav className="welcome-note-nav" aria-label="使用提示目录">
            {notes.map((note) => <button key={note.id} type="button" onClick={() => jumpToNote(note.id)}>{note.title}</button>)}
          </nav>

          <div className="welcome-notice-step">
            <div className="welcome-notice-step-heading"><span className="welcome-notice-step-number">1</span><h3 id="welcome-graphics" tabIndex={-1}>检查图形加速</h3><span className="welcome-notice-badge">建议先看</span></div>
            <SettingsAddress page="system" label="图形加速设置" />
            <p>在 Chrome「设置 → 系统」中找到「使用图形加速功能（如果可用）」。如果开关已关闭，可尝试开启并按提示重启浏览器。</p>
            <a className="welcome-notice-image-link" href="/images/chrome-graphics-acceleration.png" target="_blank" rel="noopener noreferrer" aria-label="查看 Chrome 图形加速设置原图">
              <img src="/images/chrome-graphics-acceleration.png" alt="Chrome 系统设置中已开启使用图形加速功能" />
              <span>点击查看原图 ↗</span>
            </a>
          </div>

          <div className="welcome-notice-step">
            <div className="welcome-notice-step-heading"><span className="welcome-notice-step-number">2</span><h3 id="welcome-performance" tabIndex={-1}>了解性能设置</h3></div>
            <SettingsAddress page="performance" label="性能设置" />
            <p>打开 Chrome「设置 → 性能」可以看到下图的选项。<strong>「替换 CPU 性能层级」只改变网页读到的等级，不会提高 CPU 的实际速度</strong>，一般保持默认即可。预加载网页主要影响打开速度，不能直接解决动画卡顿。</p>
            <a className="welcome-notice-image-link" href="/images/chrome-performance-settings.jpg" target="_blank" rel="noopener noreferrer" aria-label="查看 Chrome 性能设置原图">
              <img src="/images/chrome-performance-settings.jpg" alt="Chrome 性能设置中的内存、预加载网页与替换 CPU 性能层级选项" />
              <span>点击查看原图 ↗</span>
            </a>
          </div>

          <div className="welcome-notice-ai">
            <h3 id="welcome-ai" tabIndex={-1}>AI 功能配置提醒</h3>
            <p>使用这个网页的所有 AI 功能都需要自己接入 API。如果不会配置，可以联系 Sugar 的微信：<strong>18190199757</strong>，Sugar 来教你。</p>
            <p className="welcome-notice-nonprofit">作者不收取任何费用，本网站不会用于任何盈利行为，只希望大家到作者 GitHub 项目点一个 Star 就行！</p>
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
