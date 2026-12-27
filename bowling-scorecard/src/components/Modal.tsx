'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';

export function useModalFocusReturn() {
  const previousFocus = useRef<HTMLElement | null>(null);

  return {
    onOpenAutoFocus() {
      previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    },
    onCloseAutoFocus(event: Event) {
      event.preventDefault();
      if (previousFocus.current?.isConnected) previousFocus.current.focus({ preventScroll: true });
    }
  };
}

type ModalProps = {
  children: ReactNode;
  label?: string;
  onClose: () => void;
  locked?: boolean;
  overlayStyle: CSSProperties;
  style: CSSProperties;
};

export function Modal({ children, label, onClose, locked, overlayStyle, style }: ModalProps) {
  const focusReturn = useModalFocusReturn();

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !locked) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay style={overlayStyle}>
          <Dialog.Content
            {...focusReturn}
            style={style}
            {...(label && { 'aria-label': label, 'aria-labelledby': undefined })}
            onEscapeKeyDown={(event) => { if (locked) event.preventDefault(); }}
            onPointerDownOutside={(event) => event.preventDefault()}
          >
            {children}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
