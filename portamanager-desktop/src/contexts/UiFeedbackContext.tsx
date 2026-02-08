import React, { createContext, ReactNode, useCallback, useContext, useMemo, useRef, useState } from 'react';

type ConfirmTone = 'default' | 'danger';
type ToastTone = 'info' | 'success' | 'error';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: ConfirmTone;
}

interface ConfirmRequest extends ConfirmOptions {
  resolve: (result: boolean) => void;
}

interface ToastOptions {
  message: string;
  tone?: ToastTone;
  durationMs?: number;
}

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface UiFeedbackContextValue {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  toast: (options: ToastOptions) => void;
}

const UiFeedbackContext = createContext<UiFeedbackContextValue | undefined>(undefined);

export const UiFeedbackProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(0);

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmRequest((prev) => {
        prev?.resolve(false);
        return {
          ...options,
          resolve,
        };
      });
    });
  }, []);

  const closeConfirm = useCallback((result: boolean) => {
    setConfirmRequest((prev) => {
      if (!prev) {
        return null;
      }
      prev.resolve(result);
      return null;
    });
  }, []);

  const toast = useCallback((options: ToastOptions) => {
    const id = ++toastIdRef.current;
    const tone = options.tone ?? 'info';
    const item: ToastItem = {
      id,
      message: options.message,
      tone,
    };
    setToasts((prev) => [...prev, item]);

    const duration = options.durationMs ?? 2400;
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((entry) => entry.id !== id));
    }, duration);
  }, []);

  const value = useMemo<UiFeedbackContextValue>(
    () => ({
      confirm,
      toast,
    }),
    [confirm, toast],
  );

  return (
    <UiFeedbackContext.Provider value={value}>
      {children}

      <div className="fixed top-4 right-4 z-[90] space-y-2 pointer-events-none">
        {toasts.map((item) => (
          <div
            key={item.id}
            className={`min-w-[220px] max-w-[360px] rounded-xl px-4 py-3 text-xs font-semibold shadow-lg border pointer-events-auto ${
              item.tone === 'success'
                ? 'bg-emerald-50 border-emerald-100 text-emerald-700'
                : item.tone === 'error'
                  ? 'bg-red-50 border-red-100 text-red-700'
                  : 'bg-white border-slate-200 text-slate-700'
            }`}
          >
            {item.message}
          </div>
        ))}
      </div>

      {confirmRequest && (
        <div className="fixed inset-0 z-[95] bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <p className="text-base font-bold text-slate-800">
                {confirmRequest.title ?? 'Confirm'}
              </p>
            </div>
            <div className="px-5 py-4">
              <p className="text-sm text-slate-600 whitespace-pre-wrap break-words">
                {confirmRequest.message}
              </p>
            </div>
            <div className="px-5 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                onClick={() => closeConfirm(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
              >
                {confirmRequest.cancelText ?? 'Cancel'}
              </button>
              <button
                onClick={() => closeConfirm(true)}
                className={`px-4 py-2 rounded-lg text-xs font-semibold text-white ${
                  confirmRequest.tone === 'danger'
                    ? 'bg-red-500 hover:bg-red-600'
                    : 'bg-primary hover:bg-blue-600'
                }`}
              >
                {confirmRequest.confirmText ?? 'OK'}
              </button>
            </div>
          </div>
        </div>
      )}
    </UiFeedbackContext.Provider>
  );
};

export const useUiFeedback = (): UiFeedbackContextValue => {
  const context = useContext(UiFeedbackContext);
  if (!context) {
    throw new Error('useUiFeedback must be used within UiFeedbackProvider');
  }
  return context;
};

