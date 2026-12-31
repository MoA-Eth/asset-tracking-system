import React, { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Dialog, Heading, Modal as AriaModal, ModalOverlay } from 'react-aria-components';
import { CloseButton } from './CloseButton';
import { BackButton } from './BackButton';

export interface ModalBreadcrumb {
  label: string;
  onClick?: () => void;
}

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  breadcrumbs?: ModalBreadcrumb[];
  onBack?: () => void;
  children: React.ReactNode;
  /** Width class — defaults to lg */
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
}

const SIZE_CLASS: Record<string, string> = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-4xl',
  '2xl': 'max-w-5xl',
};

/**
 * A modal window, built on React Aria as the tip reporting system's dialogs are: it keeps the keyboard inside,
 * closes with Escape, stops the page behind it scrolling, and puts focus back on whatever opened it.
 * Once something is typed or picked inside, closing it asks first, and a click outside no longer closes it.
 */
export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  breadcrumbs,
  onBack,
  children,
  size = 'lg',
}) => {
  // Set once the user types or picks anything inside, so an accidental close can't discard it
  const [edited, setEdited] = useState(false);
  const [confirmingClose, setConfirmingClose] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setEdited(false);
      setConfirmingClose(false);
    }
  }, [isOpen]);

  /** Escape, the X and a click outside all come here: ask first when something was typed */
  const requestClose = () => {
    if (confirmingClose) setConfirmingClose(false);
    else if (edited) setConfirmingClose(true);
    else onClose();
  };

  const markEdited = () => {
    if (!edited) setEdited(true);
  };

  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
      // A click outside never discards typed data; it only closes an untouched window
      isDismissable={!edited}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[rgba(25,33,43,0.5)] animate-fadeIn"
    >
      <AriaModal
        className={`relative w-full ${SIZE_CLASS[size]} max-h-[90vh] flex flex-col bg-white rounded-[var(--radius-card)] shadow-[0_12px_40px_rgba(25,33,43,0.28)] overflow-hidden`}
      >
        <Dialog className="flex min-h-0 flex-1 flex-col outline-none">
          <div onInput={markEdited} onChange={markEdited} className="flex min-h-0 flex-1 flex-col">
            {/* Header */}
            <div className="flex items-start justify-between px-6 py-4 border-b border-line-soft shrink-0">
              <div className="flex items-start gap-2.5 min-w-0">
                {onBack && <BackButton onBack={onBack} label="Back" title="Back (Esc)" />}
                <div className="min-w-0">
                  {breadcrumbs && breadcrumbs.length > 0 && (
                    <nav aria-label="Breadcrumb navigation" className="mb-1 flex items-center gap-1.5 text-xs text-slate-500 flex-wrap">
                      {breadcrumbs.map((crumb, idx) => (
                        <React.Fragment key={idx}>
                          {crumb.onClick ? (
                            <button
                              type="button"
                              onClick={crumb.onClick}
                              className="font-medium text-slate-500 hover:text-moa-green hover:underline transition cursor-pointer"
                            >
                              {crumb.label}
                            </button>
                          ) : (
                            <span className="text-slate-500">{crumb.label}</span>
                          )}
                          {idx < breadcrumbs.length - 1 && <ChevronRight className="h-3 w-3 text-slate-400 shrink-0" aria-hidden="true" />}
                        </React.Fragment>
                      ))}
                    </nav>
                  )}
                  <Heading slot="title" className="text-xl font-bold text-ink truncate">
                    {title}
                  </Heading>
                  {subtitle && <p className="text-sm text-ink-muted mt-0.5 truncate">{subtitle}</p>}
                </div>
              </div>
              <CloseButton onClose={requestClose} label="Close modal" title="Close (Esc)" className="shrink-0 ml-4" />
            </div>

            {/* Body: scrolls, the header stays put */}
            <div className="overflow-y-auto flex-1 px-6 py-5">{children}</div>
          </div>

          {confirmingClose && (
            <div role="alertdialog" aria-label="Discard what you entered?" className="absolute inset-0 z-10 flex items-center justify-center bg-white/80 p-6 backdrop-blur-[2px]">
              <div className="w-full max-w-sm rounded-[var(--radius-card)] border border-line-soft bg-white p-5 shadow-[0_8px_24px_rgba(25,33,43,0.16)]">
                <h3 className="text-lg font-bold text-ink">Discard what you entered?</h3>
                <p className="mt-1 text-sm text-ink-muted">Nothing has been saved yet. If you close this window, what you typed is lost.</p>
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setConfirmingClose(false)}
                    className="h-9 rounded-[var(--radius-control)] border border-line bg-white px-3 text-sm font-semibold text-moa-green hover:border-moa-green cursor-pointer"
                  >
                    Keep editing
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="h-9 rounded-[var(--radius-control)] border border-error bg-error px-3 text-sm font-semibold text-white hover:bg-error-hover cursor-pointer"
                  >
                    Discard
                  </button>
                </div>
              </div>
            </div>
          )}
        </Dialog>
      </AriaModal>
    </ModalOverlay>
  );
};
