import { describe, expect, it } from 'vitest';
import { documentoToHtml, type Nodo } from './docxToHtml.js';

const testo = (value: string): Nodo => ({ type: 'text', value });
const run = (children: Nodo[], extra: Partial<Nodo> = {}): Nodo => ({
  type: 'run',
  children,
  ...extra,
});
const paragrafo = (children: Nodo[]): Nodo => ({ type: 'paragraph', children });
const doc = (paragrafi: Nodo[]): Nodo => ({ type: 'document', children: paragrafi });

const TAB: Nodo = { type: 'tab' };

describe('documentoToHtml — righe tabulate', () => {
  it('divide la riga al tab, in etichetta e corpo', () => {
    // È la riga «Interessi:<TAB>il finanziamento sarà infruttifero;» di una
    // proposta: il tab è una colonna, non uno spazio.
    const html = documentoToHtml(
      doc([
        paragrafo([run([testo('Interessi:'), TAB, testo('il finanziamento sarà infruttifero;')])]),
      ]),
    );
    expect(html).toContain('class="carta-tabbed"');
    expect(html).toContain('<span class="carta-tab-label">Interessi:</span>');
    expect(html).toContain(
      '<span class="carta-tab-body">il finanziamento sarà infruttifero;</span>',
    );
  });

  it('conserva la formattazione quando il tab sta DENTRO un run', () => {
    // Word mette spesso etichetta e corpo nello stesso run in grassetto. Il
    // run va spezzato in due, e il grassetto deve restare su entrambi i pezzi
    // — non colare da una parte sola, e soprattutto non lasciare un <strong>
    // aperto.
    const html = documentoToHtml(
      doc([paragrafo([run([testo('Durata:'), TAB, testo('fino al 31/12')], { isBold: true })])]),
    );
    expect(html).toContain('<span class="carta-tab-label"><strong>Durata:</strong></span>');
    expect(html).toContain('<span class="carta-tab-body"><strong>fino al 31/12</strong></span>');
    // Nessun tag lasciato aperto: tanti <strong> quanti </strong>.
    expect((html.match(/<strong>/g) ?? []).length).toBe((html.match(/<\/strong>/g) ?? []).length);
  });

  it('divide al PRIMO tab soltanto', () => {
    const html = documentoToHtml(
      doc([paragrafo([run([testo('a'), TAB, testo('b'), TAB, testo('c')])])]),
    );
    expect(html).toContain('<span class="carta-tab-label">a</span>');
    // Il secondo tab resta dentro il corpo come spazio: una riga ha una sola
    // colonna, e inventarne una seconda cambierebbe l'impaginazione.
    expect(html).toContain('<span class="carta-tab-body">b c</span>');
  });

  it('divide anche quando il tab è un nodo a sé, fuori dai run', () => {
    const html = documentoToHtml(
      doc([paragrafo([run([testo('Rimborso:')]), TAB, run([testo('anche parziale')])])]),
    );
    expect(html).toContain('<span class="carta-tab-label">Rimborso:</span>');
    expect(html).toContain('<span class="carta-tab-body">anche parziale</span>');
  });

  it('lascia in pace un paragrafo senza tab', () => {
    const html = documentoToHtml(doc([paragrafo([run([testo('Egregi Signori,')])])]));
    expect(html).toBe('<p>Egregi Signori,</p>');
    expect(html).not.toContain('carta-tabbed');
  });

  it('un paragrafo vuoto resta una riga vuota', () => {
    expect(documentoToHtml(doc([paragrafo([])]))).toBe('<p>&nbsp;</p>');
  });

  it('protegge il markup dal testo del documento', () => {
    const html = documentoToHtml(doc([paragrafo([run([testo('Rossi & C. <srl>')])])]));
    expect(html).toBe('<p>Rossi &amp; C. &lt;srl&gt;</p>');
  });
});
