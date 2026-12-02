import React, { useEffect } from 'react';
import { useUiStore } from '../../store/uiStore';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export default function ConfirmModal() {
  const { confirmState, resolveConfirm } = useUiStore();

  useEffect(() => {
    if (!confirmState) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        resolveConfirm(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmState, resolveConfirm]);

  if (!confirmState) return null;

  const { title, message, confirmText, cancelText, variant } = confirmState;

  const variantConfig = {
    danger: {
      iconBg: 'bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400',
      Icon: AlertTriangle,
      btn: 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-500/20',
    },
    warning: {
      iconBg: 'bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400',
      Icon: AlertTriangle,
      btn: 'bg-amber-600 hover:bg-amber-700 text-white shadow-amber-500/20',
    },
    success: {
      iconBg: 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400',
      Icon: CheckCircle2,
      btn: 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/20',
    },
    primary: {
      iconBg: 'bg-brand-100 dark:bg-brand-900/40 text-brand-600 dark:text-brand-400',
      Icon: Info,
      btn: 'bg-brand-600 hover:bg-brand-700 text-white shadow-brand-500/20',
    },
  };

  const cfg = variantConfig[variant] || variantConfig.primary;
  const IconComp = cfg.Icon;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn print:hidden"
      onClick={() => resolveConfirm(false)}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div
        className="bg-white dark:bg-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 dark:border-slate-700 animate-scaleIn"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-4">
          <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${cfg.iconBg}`}>
            <IconComp className="w-6 h-6" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <h3
                id="confirm-modal-title"
                className="text-base font-extrabold text-slate-900 dark:text-slate-50 leading-snug"
              >
                {title}
              </h3>
              <button
                type="button"
                onClick={() => resolveConfirm(false)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 whitespace-pre-line leading-relaxed">
              {message}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse sm:flex-row gap-2.5 sm:justify-end">
          <button
            type="button"
            onClick={() => resolveConfirm(false)}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-700/70 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={() => resolveConfirm(true)}
            className={`px-5 py-2.5 rounded-xl text-xs font-bold shadow-md transition-all ${cfg.btn}`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
