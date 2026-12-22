import React from 'react';
import {
  parseWhatsAppBlocks,
  type WhatsAppInlineNode,
} from '../utils/whatsappFormat';

interface WhatsAppTextProps {
  text?: string | null;
  className?: string;
  testId?: string;
}

function renderInlineNodes(nodes: WhatsAppInlineNode[], keyPrefix: string): React.ReactNode {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return <React.Fragment key={key}>{node.text}</React.Fragment>;
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-[#F3EFE6]">
            {renderInlineNodes(node.children, key)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic">
            {renderInlineNodes(node.children, key)}
          </em>
        );
      case 'strike':
        return (
          <del key={key} className="line-through opacity-75">
            {renderInlineNodes(node.children, key)}
          </del>
        );
      case 'code':
        return (
          <code
            key={key}
            className="font-mono text-[0.9em] px-1.5 py-0.5 rounded bg-[#F3EFE6]/10 text-[#EAB344]"
          >
            {node.text}
          </code>
        );
    }
  });
}

export const WhatsAppText: React.FC<WhatsAppTextProps> = ({
  text,
  className = 'text-sm sm:text-[15px] leading-relaxed text-[#F3EFE6]/90',
  testId,
}) => {
  if (!text) return null;
  const blocks = parseWhatsAppBlocks(text);
  if (blocks.length === 0) return null;

  return (
    <div data-testid={testId} className={`space-y-1 break-words ${className}`}>
      {blocks.map((block, idx) => {
        const key = `wa-b-${idx}`;
        switch (block.type) {
          case 'blank':
            return <div key={key} aria-hidden="true" className="h-3" />;
          case 'codeblock':
            return (
              <pre
                key={key}
                className="my-1.5 rounded-lg border border-[#F3EFE6]/15 bg-[#0B0E0D]/80 px-3 py-2 font-mono text-xs text-[#EAB344] whitespace-pre-wrap overflow-x-auto"
              >
                {block.text}
              </pre>
            );
          case 'quote':
            return (
              <blockquote
                key={key}
                className="border-l-2 border-[#D99B26]/70 bg-[#F3EFE6]/[0.03] pl-3 pr-2 py-1 rounded-r text-[#F3EFE6]/85 whitespace-pre-wrap"
              >
                {renderInlineNodes(block.children, key)}
              </blockquote>
            );
          case 'bullet':
            return (
              <div
                key={key}
                className="flex items-start gap-2 pl-1 whitespace-pre-wrap"
              >
                {block.indent && <span aria-hidden="true">{block.indent}</span>}
                <span className="text-[#D99B26] font-bold select-none shrink-0" aria-hidden="true">
                  •
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap">
                  {renderInlineNodes(block.children, key)}
                </span>
              </div>
            );
          case 'numbered':
            return (
              <div
                key={key}
                className="flex items-start gap-2 pl-1 whitespace-pre-wrap"
              >
                {block.indent && <span aria-hidden="true">{block.indent}</span>}
                <span className="font-mono text-[#D99B26] font-semibold select-none shrink-0">
                  {block.number}.
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap">
                  {renderInlineNodes(block.children, key)}
                </span>
              </div>
            );
          case 'paragraph':
            return (
              <p key={key} className="whitespace-pre-wrap">
                {block.indent}
                {renderInlineNodes(block.children, key)}
              </p>
            );
        }
      })}
    </div>
  );
};
