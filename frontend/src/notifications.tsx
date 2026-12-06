import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from './i18n';

export type NoticeKind = 'success' | 'error' | 'warning' | 'info';
type Notice = { id: number; kind: NoticeKind; message: string };
type NotificationApi = {
  notify: (kind: NoticeKind, message: string) => void;
  confirm: (message: string, title?: string) => Promise<boolean>;
  clearAll: () => void;
};
const MAX_VISIBLE_TOASTS = 4;
const FALLBACK_API: NotificationApi = {
  notify: () => {},
  confirm: () => Promise.resolve(false),
  clearAll: () => {},
};
const Context = createContext<NotificationApi | null>(null);

function getAutoDismissMs(kind: NoticeKind): number {
  return kind === 'error' || kind === 'warning' ? 6000 : 4500;
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const noticesRef = useRef<Notice[]>([]);
  const timers = useRef(new Map<number, number>());
  const sequence = useRef(0);
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);
  const [confirmation, setConfirmation] = useState<{ title?: string; message: string } | null>(null);
  const { t } = useI18n();

  const clearTimer = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const dismiss = useCallback((id: number) => {
    clearTimer(id);
    const next = noticesRef.current.filter(notice => notice.id !== id);
    noticesRef.current = next;
    setNotices(next);
  }, [clearTimer]);

  const clearAll = useCallback(() => {
    timers.current.forEach(timer => window.clearTimeout(timer));
    timers.current.clear();
    noticesRef.current = [];
    setNotices([]);
  }, []);

  const notify = useCallback((kind: NoticeKind, message: string) => {
    const duration = getAutoDismissMs(kind);
    const existing = noticesRef.current.find(notice => notice.kind === kind && notice.message === message);
    if (existing) {
      clearTimer(existing.id);
      timers.current.set(existing.id, window.setTimeout(() => dismiss(existing.id), duration));
      return;
    }

    const newId = ++sequence.current;
    const next = [...noticesRef.current, { id: newId, kind, message }];
    while (next.length > MAX_VISIBLE_TOASTS) {
      const evicted = next.shift();
      if (evicted) clearTimer(evicted.id);
    }
    noticesRef.current = next;
    setNotices(next);
    timers.current.set(newId, window.setTimeout(() => dismiss(newId), duration));
  }, [clearTimer, dismiss]);

  const confirm = useCallback((message: string, title?: string) => new Promise<boolean>(resolve => {
    resolver.current = resolve;
    setConfirmation({ title, message });
  }), []);
  const finishConfirmation = useCallback((confirmed: boolean) => {
    setConfirmation(null);
    resolver.current?.(confirmed);
    resolver.current = null;
  }, []);
  useEffect(() => () => {
    timers.current.forEach(timer => window.clearTimeout(timer));
    timers.current.clear();
  }, []);
  const value = useMemo(() => ({ notify, confirm, clearAll }), [notify, confirm, clearAll]);
  return <Context.Provider value={value}>{children}<div className="toast-stack" aria-label={t('notifications.title')}>
    {notices.map(notice => <div key={notice.id} className={`toast toast-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'} aria-live={notice.kind === 'error' ? 'assertive' : 'polite'}>
      <span className="toast-kind">{t(`notifications.${notice.kind}`)}</span><span>{notice.message}</span>
      <button type="button" aria-label={t('notifications.close')} onClick={() => dismiss(notice.id)}>×</button>
    </div>)}
  </div>{confirmation&&<div className="confirm-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)finishConfirmation(false)}}><section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message" onKeyDown={event=>{if(event.key==='Escape')finishConfirmation(false)}}><h2 id="confirm-title">{confirmation.title||t('common.actionRequired')}</h2><p id="confirm-message">{confirmation.message}</p><div><button type="button" className="secondary" autoFocus onClick={()=>finishConfirmation(false)}>{t('common.cancel')}</button><button type="button" className="primary" onClick={()=>finishConfirmation(true)}>{t('common.confirm')}</button></div></section></div>}</Context.Provider>;
}

export function useNotifications() {
  const context = useContext(Context);
  return context ?? FALLBACK_API;
}

export function useConfirm() { return useNotifications().confirm; }
