export type WhatsAppInlineNode =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: WhatsAppInlineNode[] }
  | { type: 'italic'; children: WhatsAppInlineNode[] }
  | { type: 'strike'; children: WhatsAppInlineNode[] }
  | { type: 'code'; text: string };

export type WhatsAppBlock =
  | { type: 'blank' }
  | { type: 'paragraph'; indent: string; children: WhatsAppInlineNode[] }
  | { type: 'bullet'; indent: string; children: WhatsAppInlineNode[] }
  | { type: 'numbered'; indent: string; number: string; children: WhatsAppInlineNode[] }
  | { type: 'quote'; children: WhatsAppInlineNode[] }
  | { type: 'codeblock'; text: string };

export type WhatsAppFormatAction =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'mono'
  | 'bullet'
  | 'numbered'
  | 'quote';

const MAX_INLINE_DEPTH = 4;

function isWhitespace(ch: string | undefined): boolean {
  return ch !== undefined && /\s/.test(ch);
}

function isAsciiWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9]/.test(ch);
}

function findMatchingDelimiter(
  input: string,
  startIdx: number,
  delim: '*' | '_' | '~'
): number {
  const afterOpen = input[startIdx + 1];
  if (!afterOpen || isWhitespace(afterOpen) || afterOpen === delim) {
    return -1;
  }

  // Avoid formatting snake_case identifiers/URLs when using underscores
  if (delim === '_' && isAsciiWordChar(input[startIdx - 1])) {
    return -1;
  }

  for (let i = startIdx + 2; i < input.length; i++) {
    if (input[i] !== delim) continue;
    const beforeClose = input[i - 1];
    if (isWhitespace(beforeClose)) continue;
    if (delim === '_' && isAsciiWordChar(input[i + 1])) continue;
    // Must have non-empty content inside
    if (i > startIdx + 1) {
      return i;
    }
  }
  return -1;
}

export function parseWhatsAppInline(
  input: string,
  depth = 0
): WhatsAppInlineNode[] {
  if (!input) return [];
  if (depth >= MAX_INLINE_DEPTH) {
    return [{ type: 'text', text: input }];
  }

  const nodes: WhatsAppInlineNode[] = [];
  let buffer = '';

  const flushBuffer = () => {
    if (buffer) {
      nodes.push({ type: 'text', text: buffer });
      buffer = '';
    }
  };

  let i = 0;
  while (i < input.length) {
    // 1. Inline triple-backtick monospace: ```text```
    if (input.startsWith('```', i)) {
      const closeIdx = input.indexOf('```', i + 3);
      if (closeIdx > i + 3) {
        flushBuffer();
        nodes.push({ type: 'code', text: input.slice(i + 3, closeIdx) });
        i = closeIdx + 3;
        continue;
      }
    }

    // 2. Inline single-backtick code: `text`
    if (input[i] === '`') {
      const closeIdx = input.indexOf('`', i + 1);
      if (closeIdx > i + 1) {
        flushBuffer();
        nodes.push({ type: 'code', text: input.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
    }

    // 3. WhatsApp emphasis markers: *bold*, _italic_, ~strikethrough~
    const ch = input[i];
    if (ch === '*' || ch === '_' || ch === '~') {
      const closeIdx = findMatchingDelimiter(input, i, ch);
      if (closeIdx !== -1) {
        flushBuffer();
        const inner = input.slice(i + 1, closeIdx);
        const type = ch === '*' ? 'bold' : ch === '_' ? 'italic' : 'strike';
        nodes.push({
          type,
          children: parseWhatsAppInline(inner, depth + 1),
        });
        i = closeIdx + 1;
        continue;
      }
    }

    buffer += ch;
    i += 1;
  }

  flushBuffer();
  return nodes;
}

export function parseWhatsAppBlocks(raw: string): WhatsAppBlock[] {
  if (!raw) return [];
  const normalized = raw.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks: WhatsAppBlock[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Multi-line fenced code block starting with ```
    if (line.trim() === '```') {
      const codeLines: string[] = [];
      let j = i + 1;
      let closed = false;
      while (j < lines.length) {
        if (lines[j].trim() === '```') {
          closed = true;
          break;
        }
        codeLines.push(lines[j]);
        j += 1;
      }
      if (closed) {
        blocks.push({ type: 'codeblock', text: codeLines.join('\n') });
        i = j + 1;
        continue;
      }
    }

    // Blank line -> preserve exact paragraph separation
    if (line.trim() === '') {
      blocks.push({ type: 'blank' });
      i += 1;
      continue;
    }

    // Blockquote: > text
    const quoteMatch = line.match(/^[ \t]*>[ \t]?(.*)$/);
    if (quoteMatch) {
      blocks.push({
        type: 'quote',
        children: parseWhatsAppInline(quoteMatch[1]),
      });
      i += 1;
      continue;
    }

    // Unordered bullet list: * item, - item, or • item
    const bulletMatch = line.match(/^([ \t]*)(?:[*-]|•)[ \t]+(.*)$/);
    if (bulletMatch) {
      blocks.push({
        type: 'bullet',
        indent: bulletMatch[1],
        children: parseWhatsAppInline(bulletMatch[2]),
      });
      i += 1;
      continue;
    }

    // Ordered numbered list: 1. item
    const numMatch = line.match(/^([ \t]*)(\d+)\.[ \t]+(.*)$/);
    if (numMatch) {
      blocks.push({
        type: 'numbered',
        indent: numMatch[1],
        number: numMatch[2],
        children: parseWhatsAppInline(numMatch[3]),
      });
      i += 1;
      continue;
    }

    // Standard line preserving leading/internal whitespace
    const indentMatch = line.match(/^([ \t]*)(.*)$/);
    const indent = indentMatch ? indentMatch[1] : '';
    const content = indentMatch ? indentMatch[2] : line;
    blocks.push({
      type: 'paragraph',
      indent,
      children: parseWhatsAppInline(content),
    });
    i += 1;
  }

  return blocks;
}

export function applyWhatsAppToolbarAction(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  action: WhatsAppFormatAction
): { nextValue: string; nextSelectionStart: number; nextSelectionEnd: number } {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const selected = value.slice(start, end);
  const before = value.slice(0, start);
  const after = value.slice(end);

  const wrap = (marker: string, placeholder: string) => {
    const inner = selected || placeholder;
    const inserted = `${marker}${inner}${marker}`;
    return {
      nextValue: `${before}${inserted}${after}`,
      nextSelectionStart: start + marker.length,
      nextSelectionEnd: start + marker.length + inner.length,
    };
  };

  if (action === 'bold') return wrap('*', 'texto en negrita');
  if (action === 'italic') return wrap('_', 'texto en cursiva');
  if (action === 'strike') return wrap('~', 'texto tachado');
  if (action === 'mono') return wrap('`', 'monoespaciado');

  // Line-prefix actions: bullet, numbered, quote
  const needsLeadingNewline = before.length > 0 && !before.endsWith('\n');
  const lead = needsLeadingNewline ? '\n' : '';
  const sourceLines = (selected || (action === 'quote' ? 'Cita destacada' : 'Elemento')).split('\n');

  const formattedLines = sourceLines.map((line, idx) => {
    if (action === 'bullet') return `* ${line}`;
    if (action === 'numbered') return `${idx + 1}. ${line}`;
    return `> ${line}`;
  });

  const inserted = `${lead}${formattedLines.join('\n')}`;
  const cursorPos = start + inserted.length;
  return {
    nextValue: `${before}${inserted}${after}`,
    nextSelectionStart: cursorPos,
    nextSelectionEnd: cursorPos,
  };
}
