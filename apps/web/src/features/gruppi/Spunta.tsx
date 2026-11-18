// The tick column of the people and procedure tables: a box per row and one
// in the header for every row shown (half-ticked when only some are).
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

export interface Selezione {
  selezionati: ReadonlySet<string>;
  /** Ticks (or unticks) these rows. */
  onCambia: (ids: readonly string[], spuntati: boolean) => void;
}

export const LARGHEZZA_SPUNTA = '44px';

export function SpuntaIntestazione({
  ids,
  selezione,
}: {
  ids: readonly string[];
  selezione: Selezione;
}) {
  const { t } = useTranslation('gruppi');
  const ref = useRef<HTMLInputElement>(null);
  const quanti = ids.filter((id) => selezione.selezionati.has(id)).length;
  const tutti = ids.length > 0 && quanti === ids.length;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = quanti > 0 && !tutti;
  }, [quanti, tutti]);
  return (
    <th
      role="columnheader"
      className="data-table-cell"
      style={{ flexBasis: LARGHEZZA_SPUNTA, flexGrow: 0 }}
    >
      <input
        ref={ref}
        type="checkbox"
        className="tabella-spunta"
        aria-label={t('selezionaTutti')}
        checked={tutti}
        onChange={(e) => selezione.onCambia(ids, e.target.checked)}
      />
    </th>
  );
}

export function SpuntaRiga({
  id,
  etichetta,
  selezione,
}: {
  id: string;
  etichetta: string;
  selezione: Selezione;
}) {
  const { t } = useTranslation('gruppi');
  return (
    <td
      role="cell"
      className="data-table-cell"
      style={{ flexBasis: LARGHEZZA_SPUNTA, flexGrow: 0 }}
    >
      <input
        type="checkbox"
        className="tabella-spunta"
        aria-label={t('seleziona', { nome: etichetta })}
        checked={selezione.selezionati.has(id)}
        onChange={(e) => selezione.onCambia([id], e.target.checked)}
      />
    </td>
  );
}
