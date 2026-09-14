// Reads a .docx into the HTML the accettazione quotes.
//
// mammoth's own convertToHtml() produces "semantic" HTML and deliberately
// discards direct formatting — alignment and indentation among it. For a
// quoted proposal that is exactly the wrong trade: the point of citing the
// original is that it looks like the original. So we intercept the document
// model mammoth has already parsed (it handles runs, styles and lists for us)
// and serialise it ourselves, keeping those properties.
//
// mammoth is a heavy dependency and is loaded on demand, inside the reader
// below, so that opening the letterhead view does not pay for a feature most
// letters never use.

function escapeHtml(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Twip = the native OOXML unit (1/1440 inch) → px at 96dpi. */
function twipsToPx(twips: unknown): number {
  const n = parseInt(String(twips ?? ''), 10);
  return n ? Math.round((n / 1440) * 96) : 0;
}

const ALIGN_MAP: Record<string, string> = {
  left: 'left',
  right: 'right',
  center: 'center',
  both: 'justify',
};

export interface Nodo {
  type: string;
  value?: string;
  href?: string;
  isBold?: boolean;
  isItalic?: boolean;
  isUnderline?: boolean;
  alignment?: string;
  indent?: { start?: unknown; end?: unknown; firstLine?: unknown; hanging?: unknown };
  children?: Nodo[];
}

function runChildToHtml(node: Nodo): string {
  if (node.type === 'text') return escapeHtml(node.value ?? '');
  // Solo i tab OLTRE il primo finiscono qui: il primo divide il paragrafo in
  // etichetta e corpo (vedi dividiAlPrimoTab). Uno spazio, perche' l'HTML
  // riduce comunque a uno qualunque sequenza di spazi: fingere di renderne
  // quattro sarebbe una bugia.
  if (node.type === 'tab') return ' ';
  if (node.type === 'break') return '<br/>';
  return '';
}

/** La divisione di un paragrafo al primo TAB: cio' che sta prima e cio' che
 *  sta dopo. */
interface Diviso {
  etichetta: Nodo[];
  corpo: Nodo[];
}

/**
 * Un TAB in un documento Word non e' uno spazio largo: e' un salto alla
 * tabulazione successiva, cioe' a una colonna in posizione fissa. E' cosi' che
 * sono composte le righe «Interessi:  …», «Erogazione:  …», «Rimborso:  …»
 * di una proposta — e trattandolo come spazio se ne perdeva la colonna, che e'
 * tutto il punto di citare l'originale.
 *
 * La divisione avviene sul modello del documento, non sull'HTML gia' prodotto:
 * spezzare una stringa in mezzo a un <strong> lascerebbe markup non chiuso, e
 * il tab in Word sta spesso proprio dentro il run dell'etichetta in grassetto.
 *
 * `null` quando il paragrafo non contiene tabulazioni, che e' il caso normale.
 */
function dividiAlPrimoTab(nodi: Nodo[]): Diviso | null {
  for (let i = 0; i < nodi.length; i++) {
    const nodo = nodi[i]!;
    if (nodo.type === 'tab') {
      return { etichetta: nodi.slice(0, i), corpo: nodi.slice(i + 1) };
    }
    if (nodo.type === 'run') {
      const figli = nodo.children ?? [];
      const t = figli.findIndex((f) => f.type === 'tab');
      if (t === -1) continue;
      // Il run va spezzato in due conservando la propria formattazione: il
      // grassetto dell'etichetta non deve colare sul corpo ne' sparire.
      const prima: Nodo = { ...nodo, children: figli.slice(0, t) };
      const dopo: Nodo = { ...nodo, children: figli.slice(t + 1) };
      return {
        etichetta: [...nodi.slice(0, i), prima],
        corpo: [dopo, ...nodi.slice(i + 1)],
      };
    }
  }
  return null;
}

function inlineToHtml(nodes: Nodo[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'run') {
        let html = (node.children ?? []).map(runChildToHtml).join('');
        if (node.isBold) html = `<strong>${html}</strong>`;
        if (node.isItalic) html = `<em>${html}</em>`;
        if (node.isUnderline) html = `<u>${html}</u>`;
        return html;
      }
      if (node.type === 'hyperlink') {
        return `<a href="${escapeHtml(node.href ?? '')}">${inlineToHtml(node.children ?? [])}</a>`;
      }
      return runChildToHtml(node);
    })
    .join('');
}

function paragraphStyleAttr(p: Nodo): string {
  const styles: string[] = [];
  const align = p.alignment ? ALIGN_MAP[p.alignment] : undefined;
  if (align) styles.push(`text-align:${align}`);
  const indent = p.indent ?? {};
  const left = twipsToPx(indent.start);
  if (left) styles.push(`padding-left:${left}px`);
  const right = twipsToPx(indent.end);
  if (right) styles.push(`padding-right:${right}px`);
  if (indent.firstLine) styles.push(`text-indent:${twipsToPx(indent.firstLine)}px`);
  else if (indent.hanging) styles.push(`text-indent:-${twipsToPx(indent.hanging)}px`);
  return styles.length ? ` style="${styles.join(';')}"` : '';
}

function blockToHtml(el: Nodo): string {
  if (el.type === 'paragraph') {
    const figli = el.children ?? [];
    // Una riga tabulata viene marcata, non appiattita: l'anteprima la mette in
    // colonna col CSS e il generatore con una vera tabulazione Word. Senza la
    // marcatura i due non potrebbero ricostruire dove finisce l'etichetta.
    const diviso = dividiAlPrimoTab(figli);
    if (diviso) {
      const etichetta = inlineToHtml(diviso.etichetta);
      const corpo = inlineToHtml(diviso.corpo);
      return `<p class="carta-tabbed"${paragraphStyleAttr(el)}><span class="carta-tab-label">${etichetta}</span><span class="carta-tab-body">${corpo}</span></p>`;
    }
    const inner = inlineToHtml(figli);
    return `<p${paragraphStyleAttr(el)}>${inner || '&nbsp;'}</p>`;
  }
  if (el.type === 'table') {
    return (el.children ?? [])
      .map((row) =>
        (row.children ?? [])
          .map((cell) => (cell.children ?? []).map(blockToHtml).join(''))
          .join(''),
      )
      .join('');
  }
  return '';
}

async function convertDocxToHtml(arrayBuffer: ArrayBuffer): Promise<string> {
  // The package entry, not its browser bundle: mammoth's own `browser` field
  // already redirects the two Node-only modules, so this resolves correctly in
  // the bundle and keeps the published type declarations.
  const mammoth = await import('mammoth');
  let captured: Nodo | null = null;
  await mammoth.convertToHtml(
    { arrayBuffer },
    {
      transformDocument: (doc: Nodo) => {
        captured = doc;
        return doc;
      },
    },
  );
  const documento = captured as Nodo | null;
  return documento ? documentoToHtml(documento) : '';
}

/** La parte pura della conversione: dal modello che mammoth ha gia' letto
 *  all'HTML. Separata perche' e' qui che vive tutto cio' che vale la pena
 *  verificare — la divisione delle righe tabulate su tutte — e verificarlo non
 *  deve richiedere un file .docx vero ne' caricare mammoth. */
export function documentoToHtml(documento: Nodo): string {
  return (documento.children ?? []).map(blockToHtml).join('');
}

/** Drops the trailing signature block — the row of underscores and everything
 *  after it (name, role). Quoting someone's signature back at them inside a
 *  letter of acceptance is not what the citation is for. */
function stripTrailingSignature(html: string): string {
  const dom = new DOMParser().parseFromString(`<html><body>${html}</body></html>`, 'text/html');
  const blocks = Array.from(dom.body.children);
  const sigIndex = blocks.findIndex((el) => /^_{5,}$/.test((el.textContent ?? '').trim()));
  if (sigIndex !== -1) {
    for (let i = blocks.length - 1; i >= sigIndex; i--) blocks[i]!.remove();
  }
  return dom.body.innerHTML;
}

/** A .docx keeps its formatting; a .txt becomes one paragraph per line. */
export async function leggiFileCitazione(file: File): Promise<string> {
  if (file.name.toLowerCase().endsWith('.docx')) {
    return stripTrailingSignature(await convertDocxToHtml(await file.arrayBuffer()));
  }
  const testo = await file.text();
  return testo
    .split('\n')
    .map((riga) => `<p>${riga ? escapeHtml(riga) : '<br>'}</p>`)
    .join('');
}
