import { createPortal } from 'react-dom';
import { ArrowRight, Gift, Sparkles, X } from 'lucide-react';
import { BrandWordmark } from './BrandWordmark';
import { useModalDismiss } from '../hooks/useModalDismiss';

interface FirstTripWelcomeModalProps {
  open: boolean;
  userName?: string;
  discountPercent: number;
  onClose: () => void;
  onExploreExpeditions: () => void;
}

export function FirstTripWelcomeModal({
  open,
  userName,
  discountPercent,
  onClose,
  onExploreExpeditions,
}: FirstTripWelcomeModalProps) {
  useModalDismiss(open, onClose);

  if (!open || discountPercent <= 0) return null;

  const firstName = userName ? userName.trim().split(' ')[0] : '';

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="first-trip-welcome-title"
      data-testid="first-trip-welcome-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-[#D99B26]/55 bg-[#121715] shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden">
        <div
          aria-hidden="true"
          className="h-1.5 w-full bg-gradient-to-r from-[#3E9E6E] via-[#EAB344] to-[#D99B26]"
        />

        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar anuncio de bono de bienvenida"
          className="absolute top-4 right-4 w-9 h-9 rounded-full border border-[#F3EFE6]/15 bg-[#0B0E0D]/80 text-[#9AA59F] hover:text-[#F3EFE6] hover:border-[#D99B26] flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>

        <div className="p-6 sm:p-7 text-center space-y-5">
          <div className="flex flex-col items-center gap-3">
            <BrandWordmark alt="Nariño Tribu" className="h-8" />
            <div className="w-12 h-12 rounded-2xl border border-[#D99B26]/45 bg-[#D99B26]/15 flex items-center justify-center text-[#EAB344]">
              <Gift className="w-6 h-6" aria-hidden="true" />
            </div>
          </div>

          <div className="space-y-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-[#3E9E6E]">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              {firstName ? `¡Bienvenido a la tribu, ${firstName}!` : '¡Bienvenido a la tribu!'}
            </p>
            <h2
              id="first-trip-welcome-title"
              className="font-display text-2xl sm:text-[26px] font-bold text-[#F3EFE6] leading-snug"
            >
              Te ganaste un bono de descuento para tu primer salida con la tribu.
            </h2>
          </div>

          <div
            data-testid="first-trip-welcome-percent"
            className="rounded-xl border border-[#D99B26]/40 bg-[#0B0E0D] px-5 py-4 space-y-1"
          >
            <p className="font-display text-4xl sm:text-5xl font-bold text-[#EAB344] tabular-nums">
              {discountPercent}% OFF
            </p>
            <p className="text-xs font-medium text-[#F3EFE6]">
              Bono activo del {discountPercent}% de descuento
            </p>
            <p className="text-[11px] text-[#9AA59F] leading-relaxed pt-1">
              Válido únicamente para tu <strong className="text-[#F3EFE6]">cupo principal</strong> en tu primera expedición. Se aplicará automáticamente al reservar.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              data-testid="first-trip-welcome-explore-btn"
              onClick={() => {
                onClose();
                onExploreExpeditions();
              }}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] transition-colors"
            >
              Explorar expediciones
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="first-trip-welcome-dismiss-btn"
              onClick={onClose}
              className="px-4 py-2.5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] text-sm font-medium text-[#F3EFE6] hover:border-[#D99B26]/60 transition-colors"
            >
              Entendido
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
