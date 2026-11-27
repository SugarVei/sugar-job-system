import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Heart } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { useToast } from '../Toast';
import './WebsiteLike.css';

type LikeState = { total: number; liked: boolean; added: boolean };

export default function WebsiteLike() {
  const { user } = useAuth();
  const toast = useToast();
  const canVote = isSupabaseConfigured && !!user && !user.is_anonymous;
  const [state, setState] = useState<LikeState | null>(null);
  const [busy, setBusy] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  const [previousTotal, setPreviousTotal] = useState<number | null>(null);
  const request = useRef<AbortController | null>(null);
  const writing = useRef(false);

  const sync = useCallback(async (addLike: boolean) => {
    if (!canVote || writing.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    writing.current = addLike;
    if (addLike) setBusy(true);
    try {
      const { data, error } = await supabase.rpc('website_like_state', { add_like: addLike })
        .abortSignal(controller.signal).single<LikeState>();
      if (controller.signal.aborted) return;
      if (error || !data) throw new Error('Like request failed');
      setState(data);
      setReadFailed(false);
      if (data.added) setPreviousTotal(data.total - 1);
    } catch {
      if (controller.signal.aborted) return;
      if (addLike) toast.error('暂时无法确认点赞，请稍后重试。每个账号只会计数一次。');
      else setReadFailed(true);
    } finally {
      if (request.current === controller) {
        request.current = null;
        writing.current = false;
        setBusy(false);
      }
    }
  }, [canVote, toast]);

  useEffect(() => {
    const refresh = () => { if (!document.hidden) void sync(false); };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      request.current?.abort();
      request.current = null;
      writing.current = false;
    };
  }, [sync]);

  const retryRead = canVote && !state && readFailed;
  const disabled = !canVote || busy || !!state?.liked || (!state && !retryRead);
  const label = !canVote ? '登录后可为网站点赞' : retryRead ? '重新加载点赞数' :
    state?.liked ? '已为网站点赞' : '喜欢这个网站（每个账号限一次，点赞后不可撤销）';

  return <button type="button" className="do-site-like" data-liked={!!state?.liked}
    data-bloom={previousTotal !== null} aria-pressed={!!state?.liked}
    aria-disabled={disabled} aria-busy={busy} title={label}
    aria-label={state ? `${label}，共 ${state.total} 个赞` : label}
    onClick={() => { if (!disabled) void sync(!retryRead); }}>
    <span className="do-like-icon" aria-hidden="true">
      <Heart size={20} strokeWidth={1.8} />
      {previousTotal !== null && Array.from({length: 7}, (_, i) =>
        <i key={i} style={{ '--angle': `${i * 360 / 7}deg` } as CSSProperties} />)}
    </span>
    <span className="do-like-count" aria-hidden="true">
      {previousTotal !== null && <span className="do-like-old">{previousTotal}</span>}
      <span>{state?.total ?? (retryRead ? '重试' : '—')}</span>
    </span>
  </button>;
}
