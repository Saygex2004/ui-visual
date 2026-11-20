// The person table: the clusters' virtualized flex-row table (dashboard/
// DataTable — its stylesheet and conventions), with this view's columns.
import { useRef, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { PersonaSisterRow } from '@pvp/shared';
import { Button } from '../../components/Button.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { formatTimestamp } from '../dashboard/DataTable/formatting.js';
import type { SortPersone } from './sisterData.js';
import { Badge } from '../../components/Badge.js';
import { StatoPersona } from './StatoPersona.js';
import { SpuntaIntestazione, SpuntaRiga, type Selezione } from '../gruppi/Spunta.js';
import { GruppiCella, rigaGruppo } from '../gruppi/Colori.js';
import type { GruppiDelleRighe } from '../gruppi/hooks.js';
import '../dashboard/DataTable/dataTable.css';

const ROW_HEIGHT_PX = 56;
const GRUPPI_WIDTH = '170px';
const VIEWPORT_MAX_PX = 560;
const ACTIONS_WIDTH = '96px';

interface Colonna {
  key: SortPersone;
  headerKey: string;
  width: string;
  grow?: boolean;
  render: (r: PersonaSisterRow) => ReactNode;
}

export interface PersoneTableProps {
  rows: readonly PersonaSisterRow[];
  sortKey: SortPersone | undefined;
  sortDir: 'asc' | 'desc';
  inCorso: (id: string) => boolean;
  onSort: (key: SortPersone) => void;
  onOpen: (id: string) => void;
  emptyMessage: string;
  onEmptyReset?: () => void;
  /** Tick boxes, for the groups and the CSV. */
  selezione?: Selezione;
  /** The groups column and the row colours (DOMAIN_RULES.md §17). */
  gruppi?: GruppiDelleRighe;
}

/** The shareholdings flag: asked for by the file, and where they stand. */
function FlagPartecipazioni({ p }: { p: PersonaSisterRow['partecipazioni'] }) {
  const { t } = useTranslation('sister');
  if (p.n !== null) {
    return <Badge variant="accent">{t('flag.societa', { count: p.n })}</Badge>;
  }
  if (p.esito === 'trovato') return <Badge variant="accent">{t('flag.trovate')}</Badge>;
  if (p.esito === 'nessun_risultato') return <Badge variant="neutral">{t('flag.nessuna')}</Badge>;
  if (p.auto) return <Badge variant="warning">{t('flag.daCercare')}</Badge>;
  return <span className="sister-cell-muted">{'—'}</span>;
}

export function PersoneTable({
  rows,
  sortKey,
  sortDir,
  inCorso,
  onSort,
  onOpen,
  emptyMessage,
  onEmptyReset,
  selezione,
  gruppi,
}: PersoneTableProps) {
  const { t } = useTranslation('sister');
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT_PX,
    overscan: 12,
    getItemKey: (index) => rows[index]!.id,
  });

  const colonne: Colonna[] = [
    {
      key: 'codice_fiscale',
      headerKey: 'columns.codiceFiscale',
      width: '170px',
      render: (r) => <span className="sister-cf">{r.codice_fiscale}</span>,
    },
    {
      key: 'nominativo',
      headerKey: 'columns.nominativo',
      width: '180px',
      grow: true,
      render: (r) =>
        r.nominativo ? (
          <span className="sister-cell-nome" title={r.nominativo}>
            {r.nominativo}
          </span>
        ) : (
          <span className="sister-cell-muted">{t('table.daIdentificare')}</span>
        ),
    },
    {
      key: 'portafoglio',
      headerKey: 'columns.portafoglio',
      width: '150px',
      render: (r) => r.portafoglio,
    },
    {
      key: 'fabbricati',
      headerKey: 'columns.fabbricati',
      width: '100px',
      render: (r) => r.fabbricati,
    },
    {
      key: 'terreni',
      headerKey: 'columns.terreni',
      width: '90px',
      render: (r) => r.terreni,
    },
    {
      key: 'partecipazioni',
      headerKey: 'columns.partecipazioni',
      width: '130px',
      render: (r) => <FlagPartecipazioni p={r.partecipazioni} />,
    },
    {
      key: 'stato',
      headerKey: 'columns.stato',
      width: '150px',
      render: (r) => <StatoPersona stato={r.stato} inCorso={inCorso(r.id)} />,
    },
    {
      key: 'ultima_ricerca',
      headerKey: 'columns.ultimaRicerca',
      width: '150px',
      render: (r) =>
        r.ultima_ricerca_at ? (
          <span className="sister-cell-quando">
            {formatTimestamp(r.ultima_ricerca_at)}
            {r.ultima_ricerca_by_nome ? <small>{r.ultima_ricerca_by_nome}</small> : null}
          </span>
        ) : (
          '—'
        ),
    },
  ];

  if (rows.length === 0) {
    return (
      <StatusDisplay
        variant="empty"
        layout="block"
        className="data-table-empty"
        message={emptyMessage}
        action={
          onEmptyReset ? (
            <Button severity="primary" onClick={onEmptyReset}>
              {t('filters.reset')}
            </Button>
          ) : undefined
        }
      />
    );
  }

  function handleRowClick(event: MouseEvent, id: string) {
    if ((event.target as HTMLElement).closest('a, button, input, label')) return;
    onOpen(id);
  }

  const cellStyle = (c: Colonna) => ({ flexBasis: c.width, flexGrow: c.grow ? 1 : 0 });

  return (
    <div className="data-table-scroll" ref={scrollRef} style={{ maxHeight: VIEWPORT_MAX_PX }}>
      <table className="data-table sister-table" role="table">
        <caption className="ui-visually-hidden">{t('tableCaption')}</caption>
        <thead className="data-table-head" role="rowgroup">
          <tr className="data-table-row data-table-head-row" role="row">
            {selezione ? (
              <SpuntaIntestazione ids={rows.map((r) => r.id)} selezione={selezione} />
            ) : null}
            {colonne.map((c) => (
              <th
                key={c.key}
                role="columnheader"
                className="data-table-cell"
                style={cellStyle(c)}
                aria-sort={
                  c.key === sortKey ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'
                }
              >
                <button
                  type="button"
                  className="data-table-sort-button"
                  onClick={() => onSort(c.key)}
                >
                  {t(c.headerKey)}
                  {c.key === sortKey ? (
                    sortDir === 'asc' ? (
                      <ArrowUp aria-hidden="true" size={14} />
                    ) : (
                      <ArrowDown aria-hidden="true" size={14} />
                    )
                  ) : null}
                </button>
              </th>
            ))}
            {gruppi ? (
              <th
                role="columnheader"
                className="data-table-cell"
                style={{ flexBasis: GRUPPI_WIDTH, flexGrow: 0 }}
              >
                {t('gruppi:colonna')}
              </th>
            ) : null}
            <th
              role="columnheader"
              className="data-table-cell data-table-cell-right data-table-actions-cell"
              style={{ flexBasis: ACTIONS_WIDTH }}
            >
              {t('columns.azioni')}
            </th>
          </tr>
        </thead>
        <tbody
          className="data-table-body"
          role="rowgroup"
          style={{ height: virtualizer.getTotalSize() }}
        >
          {virtualizer.getVirtualItems().map((v) => {
            const row = rows[v.index]!;
            const riga = rigaGruppo(gruppi?.coloreDi(row.id) ?? null);
            return (
              <tr
                key={row.id}
                role="row"
                className={`data-table-row data-table-body-row${riga.className}`}
                data-stato={row.stato}
                style={{ height: v.size, transform: `translateY(${v.start}px)`, ...riga.style }}
                onClick={(e) => handleRowClick(e, row.id)}
              >
                {selezione ? (
                  <SpuntaRiga
                    id={row.id}
                    etichetta={row.nominativo ?? row.codice_fiscale}
                    selezione={selezione}
                  />
                ) : null}
                {colonne.map((c) => (
                  <td key={c.key} role="cell" className="data-table-cell" style={cellStyle(c)}>
                    {c.render(row)}
                  </td>
                ))}
                {gruppi ? (
                  <td
                    role="cell"
                    className="data-table-cell"
                    style={{ flexBasis: GRUPPI_WIDTH, flexGrow: 0 }}
                  >
                    <GruppiCella gruppi={gruppi.gruppiDi(row.id)} />
                  </td>
                ) : null}
                <td
                  role="cell"
                  className="data-table-cell data-table-actions-cell"
                  style={{ flexBasis: ACTIONS_WIDTH }}
                >
                  <button
                    type="button"
                    className="data-table-open-button"
                    onClick={() => onOpen(row.id)}
                  >
                    {t('table.open')}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
