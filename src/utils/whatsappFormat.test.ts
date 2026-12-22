import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyWhatsAppToolbarAction,
  parseWhatsAppBlocks,
  parseWhatsAppInline,
} from './whatsappFormat';

test('parseWhatsAppInline parses bold, italic, strikethrough, monospace, and nested styles', () => {
  const nodes = parseWhatsAppInline(
    'Usa *colores vivos*, _ropa cómoda_, ~sin afán~ y `calzado seco`.'
  );
  assert.deepEqual(nodes, [
    { type: 'text', text: 'Usa ' },
    { type: 'bold', children: [{ type: 'text', text: 'colores vivos' }] },
    { type: 'text', text: ', ' },
    { type: 'italic', children: [{ type: 'text', text: 'ropa cómoda' }] },
    { type: 'text', text: ', ' },
    { type: 'strike', children: [{ type: 'text', text: 'sin afán' }] },
    { type: 'text', text: ' y ' },
    { type: 'code', text: 'calzado seco' },
    { type: 'text', text: '.' },
  ]);

  const nested = parseWhatsAppInline('*_Negrita cursiva_* y ```mono inline```');
  assert.deepEqual(nested, [
    {
      type: 'bold',
      children: [{ type: 'italic', children: [{ type: 'text', text: 'Negrita cursiva' }] }],
    },
    { type: 'text', text: ' y ' },
    { type: 'code', text: 'mono inline' },
  ]);
});

test('parseWhatsAppInline leaves snake_case, math stars, and unmatched markers untouched', () => {
  const snake = parseWhatsAppInline('ruta_volcan_galeras y 2 * 3 = 6');
  assert.deepEqual(snake, [{ type: 'text', text: 'ruta_volcan_galeras y 2 * 3 = 6' }]);

  const unmatched = parseWhatsAppInline('*Descenso: Cascada de 50 metros en Genoy.');
  assert.deepEqual(unmatched, [
    { type: 'text', text: '*Descenso: Cascada de 50 metros en Genoy.' },
  ]);
});

test('parseWhatsAppBlocks preserves exact line breaks, blank lines, indentation, lists, quotes, and WhatsApp pasted copy', () => {
  const sample = [
    'La actividad de *Torrentismo* es apta desde los 9 años. 💦',
    '',
    '*Descenso:* Cascada de 50 metros en Genoy.',
    '💰 *Valor:* $100.000 por persona.',
    '',
    '🎒 *Recomendaciones:*',
    '* Llevar dinero para el bus',
    '* Si quieres salir mejor en las fotos 📸 usa *colores vivos*',
    '- Ropa de cambio',
    '1. Llegar puntual a las 7:45 a.m.',
    '> Envía tu comprobante para confirmar asistencia.',
    '  Espacio inicial conservado',
  ].join('\r\n');

  const blocks = parseWhatsAppBlocks(sample);
  assert.equal(blocks.length, 12);
  assert.equal(blocks[0].type, 'paragraph');
  assert.equal(blocks[1].type, 'blank');
  assert.equal(blocks[2].type, 'paragraph');
  assert.equal(blocks[3].type, 'paragraph');
  assert.equal(blocks[4].type, 'blank');
  assert.equal(blocks[5].type, 'paragraph');
  assert.equal(blocks[6].type, 'bullet');
  assert.equal(blocks[7].type, 'bullet');
  if (blocks[7].type === 'bullet') {
    const boldChild = blocks[7].children.find((c) => c.type === 'bold');
    assert.ok(boldChild, 'Expected bold node inside bullet item');
  }
  assert.equal(blocks[8].type, 'bullet');
  assert.equal(blocks[9].type, 'numbered');
  if (blocks[9].type === 'numbered') {
    assert.equal(blocks[9].number, '1');
  }
  assert.equal(blocks[10].type, 'quote');
  assert.equal(blocks[11].type, 'paragraph');
  if (blocks[11].type === 'paragraph') {
    assert.equal(blocks[11].indent, '  ');
  }
});

test('parseWhatsAppBlocks handles fenced multi-line monospace blocks without altering inner lines', () => {
  const text = 'Horario:\n```\n07:45  Encuentro\n08:00  Salida\n```\n¡Te esperamos!';
  const blocks = parseWhatsAppBlocks(text);
  assert.equal(blocks.length, 3);
  assert.equal(blocks[1].type, 'codeblock');
  if (blocks[1].type === 'codeblock') {
    assert.equal(blocks[1].text, '07:45  Encuentro\n08:00  Salida');
  }
});

test('applyWhatsAppToolbarAction wraps selections and formats lists/quotes cleanly', () => {
  const bold = applyWhatsAppToolbarAction('Usa colores vivos hoy', 4, 17, 'bold');
  assert.equal(bold.nextValue, 'Usa *colores vivos* hoy');

  const italicEmpty = applyWhatsAppToolbarAction('', 0, 0, 'italic');
  assert.equal(italicEmpty.nextValue, '_texto en cursiva_');

  const bullet = applyWhatsAppToolbarAction('Recomendaciones:', 16, 16, 'bullet');
  assert.equal(bullet.nextValue, 'Recomendaciones:\n* Elemento');

  const numbered = applyWhatsAppToolbarAction('Paso A\nPaso B', 0, 13, 'numbered');
  assert.equal(numbered.nextValue, '1. Paso A\n2. Paso B');

  const quote = applyWhatsAppToolbarAction('Nota importante', 0, 15, 'quote');
  assert.equal(quote.nextValue, '> Nota importante');
});
