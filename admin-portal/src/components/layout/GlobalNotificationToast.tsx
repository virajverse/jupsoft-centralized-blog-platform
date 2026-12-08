'use client';

import React, { useEffect } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useBlogStore } from '../../store/useBlogStore';

/**
 * Root-level floating notification toast rendered outside header/main stacking contexts
 * so it always stays visible above modal backdrops and full-screen studio routes.
 */
export const GlobalNotificationToast: React.FC = () => {
  const { notification, clearNotification } = useBlogStore(
    useShallow((s) => ({
      notification: s.notification,
      clearNotification: s.clearNotification,
    })),
  );

  useEffect(() => {
    if (!notification) return;
    const timer = setTimeout(() => clearNotification(), 4000);
    return () => clearTimeout(timer);
  }, [notification, clearNotification]);

  if (!notification) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-6 right-5 z-[120] flex items-center gap-2.5 max-w-md px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-150"
    >
      {notification.type === 'success' ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
      ) : notification.type === 'error' ? (
        <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
      ) : notification.type === 'warning' ? (
        <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
      ) : (
        <Info className="w-4 h-4 text-blue-500 shrink-0" />
      )}
      <span className="leading-snug">{notification.message}</span>
      <button
        type="button"
        onClick={clearNotification}
        className="ml-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0 cursor-pointer"
        aria-label="Dismiss notification"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
