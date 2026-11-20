// Group colours in the page (DOMAIN_RULES.md §17): the palette picker, the
// cell listing an item's groups, and the row tint. The shades are theme
// tokens (`--gruppo-<colore>`, light and dark).
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { COLORI_GRUPPO, type ColoreGruppo } from '@pvp/shared';
import type { GruppoBreve } from './hooks.js';

const tinta = (c: ColoreGruppo) => `var(--gruppo-${c})`;
/** An empty cell, as the other columns show one. */
const NESSUNO = '—';

/** The row of a member: tinted with its group's colour. */
export function rigaGruppo(colore: ColoreGruppo | null): {
  className: string;
  style: CSSProperties;
} {
  if (!colore) return { className: '', style: {} };
  return {
    className: ' riga-gruppo',
    style: { '--riga-gruppo': tinta(colore) } as CSSProperties,
  };
}

export function Pallino({ colore }: { colore: ColoreGruppo }) {
  return (
    <span
      className="gruppi-pallino"
      aria-hidden="true"
      style={{ '--pallino': tinta(colore) } as CSSProperties}
    />
  );
}

/** An item's groups in a table cell: two at most, then «+N». */
export function GruppiCella({ gruppi }: { gruppi: readonly GruppoBreve[] }) {
  const { t } = useTranslation('gruppi');
  if (gruppi.length === 0) return <span className="gruppi-cella-vuota">{NESSUNO}</span>;
  const mostrati = gruppi.slice(0, 2);
  return (
    <span className="gruppi-cella" title={gruppi.map((g) => g.nome).join(', ')}>
      {mostrati.map((g) => (
        <span key={g.id} className="gruppi-chip">
          <Pallino colore={g.colore} />
          <span className="gruppi-chip-nome">{g.nome}</span>
        </span>
      ))}
      {gruppi.length > 2 ? (
        <span className="gruppi-chip gruppi-chip-altri">
          {t('altri', { count: gruppi.length - 2 })}
        </span>
      ) : null}
    </span>
  );
}

/** The palette: one swatch per colour, a radio group. */
export function ScegliColore({
  value,
  onChange,
  name,
}: {
  value: ColoreGruppo;
  onChange: (c: ColoreGruppo) => void;
  name: string;
}) {
  const { t } = useTranslation('gruppi');
  return (
    <fieldset className="gruppi-colori">
      <legend className="gruppi-colori-legenda">{t('colore.label')}</legend>
      {COLORI_GRUPPO.map((c) => (
        <label key={c} className="gruppi-colore" title={t(`colore.nomi.${c}`)}>
          <input
            type="radio"
            name={name}
            value={c}
            checked={value === c}
            onChange={() => onChange(c)}
            aria-label={t(`colore.nomi.${c}`)}
          />
          <span
            className="gruppi-colore-tinta"
            style={{ '--pallino': tinta(c) } as CSSProperties}
          />
        </label>
      ))}
    </fieldset>
  );
}
