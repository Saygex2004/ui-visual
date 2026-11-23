import { describe, it, expect } from 'vitest';
import { contentDisposition } from './index.js';

describe('contentDisposition', () => {
  it('a plain name, as is', () => {
    expect(contentDisposition('inline', 'perizia.pdf')).toBe(
      `inline; filename="perizia.pdf"; filename*=UTF-8''perizia.pdf`,
    );
  });

  it('accents, quotes and brackets: ASCII for old clients, RFC 5987 for the rest', () => {
    expect(contentDisposition('attachment', 'perizia "è" (1).pdf')).toBe(
      `attachment; filename="perizia ___ (1).pdf"; filename*=UTF-8''perizia%20%22%C3%A8%22%20%281%29.pdf`,
    );
  });

  it('a line break in the name cannot break the header', () => {
    const v = contentDisposition('inline', 'a\r\nSet-Cookie: x=1.pdf');
    expect(v).not.toMatch(/[\r\n]/);
    expect(v).toContain('filename="a__Set-Cookie: x=1.pdf"');
  });

  it('a name with nothing printable still has one', () => {
    expect(contentDisposition('inline', '')).toContain('filename="allegato"');
  });
});
