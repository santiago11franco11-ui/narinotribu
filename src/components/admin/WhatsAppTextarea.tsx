import React, { useRef, useState } from 'react';
import {
  Bold,
  Code,
  Eye,
  EyeOff,
  Italic,
  List,
  ListOrdered,
  Quote,
  Strikethrough,
} from 'lucide-react';
import {
  applyWhatsAppToolbarAction,
  type WhatsAppFormatAction,
} from '../../utils/whatsappFormat';
import { WhatsAppText } from '../WhatsAppText';

interface WhatsAppTextareaProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  ariaLabel: string;
  rows?: number;
  label?: string;
  required?: boolean;
  testId?: string;
}

const TOOLBAR_ITEMS: Array<{
  action: WhatsAppFormatAction;
  label: string;
  title: string;
  icon: React.ReactNode;
}> = [
  {
    action: 'bold',
    label: 'Negrita (*texto*)',
    title: 'Negrita: *texto*',
    icon: <Bold className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  {
    action: 'italic',
    label: 'Cursiva (_texto_)',
    title: 'Cursiva: _texto_',
    icon: <Italic className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  {
    action: 'strike',
    label: 'Tachado (~texto~)',
    title: 'Tachado: ~texto~',
    icon: <Strikethrough className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  {
    action: 'mono',
    label: 'Monoespaciado (`texto`)',
    title: 'Monoespaciado: `texto`',
    icon: <Code className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  {
    action: 'bullet',
    label: 'Lista con viñetas (* elemento)',
    title: 'Lista con viñetas: * elemento',
    icon: <List className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  {
    action: 'numbered',
    label: 'Lista numerada (1. elemento)',
    title: 'Lista numerada: 1. elemento',
    icon: <ListOrdered className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  {
    action: 'quote',
    label: 'Cita (> texto)',
    title: 'Cita: > texto',
    icon: <Quote className="w-3.5 h-3.5" aria-hidden="true" />,
  },
];

export const WhatsAppTextarea: React.FC<WhatsAppTextareaProps> = ({
  value,
  onChange,
  placeholder,
  ariaLabel,
  rows = 6,
  label,
  required = false,
  testId,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  const handleAction = (action: WhatsAppFormatAction) => {
    const el = textareaRef.current;
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    const { nextValue, nextSelectionStart, nextSelectionEnd } =
      applyWhatsAppToolbarAction(value, start, end, action);
    onChange(nextValue);
    requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(nextSelectionStart, nextSelectionEnd);
    });
  };

  return (
    <div className="space-y-1.5" data-testid={testId}>
      {label && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#F3EFE6]">{label}</span>
          <span className="text-[11px] font-mono text-[#9AA59F]">
            Respeta saltos de línea, espacios y formato WhatsApp (*negrita*, _cursiva_, ~tachado~, listas)
          </span>
        </div>
      )}

      <div className="rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D] overflow-hidden focus-within:border-[#D99B26]/60 transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 border-b border-[#F3EFE6]/10 bg-[#121715]/80">
          <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Formato estilo WhatsApp">
            {TOOLBAR_ITEMS.map((item) => (
              <button
                key={item.action}
                type="button"
                onClick={() => handleAction(item.action)}
                title={item.title}
                aria-label={item.label}
                className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[#9AA59F] hover:text-[#F3EFE6] hover:bg-[#F3EFE6]/10 transition-colors"
              >
                {item.icon}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            aria-pressed={showPreview}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
              showPreview
                ? 'bg-[#D99B26]/20 text-[#EAB344] border border-[#D99B26]/40'
                : 'text-[#9AA59F] hover:text-[#F3EFE6] hover:bg-[#F3EFE6]/10'
            }`}
          >
            {showPreview ? (
              <>
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                Ocultar vista previa
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                Vista previa
              </>
            )}
          </button>
        </div>

        <textarea
          ref={textareaRef}
          rows={rows}
          required={required}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={ariaLabel}
          className="w-full bg-transparent px-3 py-2.5 text-sm text-[#F3EFE6] leading-relaxed resize-y focus:outline-none"
        />

        {showPreview && (
          <div
            data-testid={testId ? `${testId}-preview` : undefined}
            className="border-t border-[#F3EFE6]/10 bg-[#121715]/60 px-3.5 py-3 space-y-1.5"
          >
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#EAB344]">
              Vista previa pública (tal cual lo verán los caminantes)
            </p>
            {value.trim() ? (
              <WhatsAppText
                text={value}
                className="text-sm leading-relaxed text-[#F3EFE6]/90"
              />
            ) : (
              <p className="text-xs text-[#9AA59F] italic">
                Escribe o pega tu texto arriba para ver cómo se verá publicado.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
