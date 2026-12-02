import { create } from 'zustand';

let toastCounter = 1;

export const useUiStore = create((set, get) => ({
  toasts: [],
  confirmState: null,

  addToast: ({ type = 'info', title = '', message, duration = 4500 }) => {
    const id = toastCounter++;
    set((state) => ({
      toasts: [...state.toasts, { id, type, title, message }],
    }));

    if (duration > 0) {
      setTimeout(() => {
        get().removeToast(id);
      }, duration);
    }
    return id;
  },

  removeToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },

  confirm: ({
    title = 'Confirmar acción',
    message = '¿Estás seguro de continuar?',
    confirmText = 'Confirmar',
    cancelText = 'Cancelar',
    variant = 'primary',
  }) => {
    return new Promise((resolve) => {
      set({
        confirmState: {
          title,
          message,
          confirmText,
          cancelText,
          variant,
          resolve,
        },
      });
    });
  },

  resolveConfirm: (accepted) => {
    const current = get().confirmState;
    if (current?.resolve) {
      current.resolve(Boolean(accepted));
    }
    set({ confirmState: null });
  },
}));

export const toast = {
  success: (message, title = 'Listo') =>
    useUiStore.getState().addToast({ type: 'success', title, message }),
  error: (message, title = 'Error') =>
    useUiStore.getState().addToast({ type: 'error', title, message, duration: 6000 }),
  warning: (message, title = 'Atención') =>
    useUiStore.getState().addToast({ type: 'warning', title, message, duration: 5500 }),
  info: (message, title = 'Información') =>
    useUiStore.getState().addToast({ type: 'info', title, message }),
};

export const confirmAction = (options) => useUiStore.getState().confirm(options);
