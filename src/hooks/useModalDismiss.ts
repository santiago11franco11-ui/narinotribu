import { useEffect, useRef } from 'react';

const modalStack: Array<{ id: symbol; onClose: () => void }> = [];
let previousBodyOverflow = '';

/**
 * Enables LIFO Escape-to-close (only topmost modal closes) and safe body scroll locking.
 */
export function useModalDismiss(isOpen: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    const entry = {
      id: Symbol('modal'),
      onClose: () => onCloseRef.current(),
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const top = modalStack[modalStack.length - 1];
      if (!top || top.id !== entry.id) return;
      event.preventDefault();
      event.stopPropagation();
      top.onClose();
    };

    if (modalStack.length === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    modalStack.push(entry);

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      const idx = modalStack.findIndex((item) => item.id === entry.id);
      if (idx !== -1) modalStack.splice(idx, 1);
      if (modalStack.length === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }
    };
  }, [isOpen]);
}
