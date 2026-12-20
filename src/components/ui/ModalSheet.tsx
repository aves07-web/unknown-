import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

let openModalCount = 0;
const modalCountListeners = new Set<(count: number) => void>();

function notifyModalCount() {
  for (const listener of modalCountListeners) {
    listener(openModalCount);
  }
}

export function useAnyModalOpen(): boolean {
  const [isOpen, setIsOpen] = useState(() => openModalCount > 0);

  useEffect(() => {
    setIsOpen(openModalCount > 0);
    const listener = (count: number) => setIsOpen(count > 0);
    modalCountListeners.add(listener);
    return () => {
      modalCountListeners.delete(listener);
    };
  }, []);

  return isOpen;
}

export function useRegisterModalOpen(open: boolean): void {
  useEffect(() => {
    if (!open) {
      return;
    }
    openModalCount += 1;
    notifyModalCount();
    return () => {
      openModalCount = Math.max(0, openModalCount - 1);
      notifyModalCount();
    };
  }, [open]);
}

export interface ModalSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel?: string;
  children: React.ReactNode;
}

export function ModalSheet({
  open,
  onClose,
  title,
  closeLabel = 'Close',
  children,
}: ModalSheetProps) {
  useRegisterModalOpen(open);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/45 p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="w-full max-w-[440px] bg-[#FFFFFF] dark:bg-[#111111] border-t md:border border-[#E4E4E7] dark:border-[#262626] rounded-t-[16px] md:rounded-[12px] max-h-[88dvh] flex flex-col keyboard-safe-bottom safe-x overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 h-[52px] border-b border-[#E4E4E7] dark:border-[#262626] shrink-0">
          <h2 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="min-h-[44px] min-w-[44px] -mr-2 inline-flex items-center justify-center rounded-full text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
          >
            <X className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4">{children}</div>
      </div>
    </div>
  );
}
