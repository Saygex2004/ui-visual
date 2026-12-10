// The procedure table: the same virtualized, flex-row table the clusters use
// (dashboard/DataTable — its stylesheet and conventions), with this view's own
// columns. A separate component rather than a generalised DataTable: that one
// is built around listings (ratings, blocco jumps, area links), and bending it
// to procedures would make both harder to read.
import { useRef, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, History, MessageSquare, MoreHorizontal } from 'lucide-react';
import type { ProceduraRow } from '@pvp/shared';
import { Badge } from '../../components/Badge.js';
import { Button } from '../../components/Button.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from '../../components/DropdownMenu.js';
import { formatNumeroAnno, formatText } from '../dashboard/DataTable/formatting.js';
import type { PannelloProcedura } from './urlState.js';
import type { SortProcedure } from './procedureData.js';
import { ValutazioneDot } from './Valutazione.js';
import { SpuntaIntestazione, SpuntaRiga, type Selezione } from '../gruppi/Spunta.js';
import { GruppiCella, rigaGruppo } from '../gruppi/Colori.js';
import type { GruppiDelleRighe } from '../gruppi/hooks.js';
import '../dashboard/DataTable/dataTable.css';

const ROW_HEIGHT_PX = 56;
const VIEWPORT_HEIGHT_PX = 560;
const ACTIONS_WIDTH = '166px';

interface Colonna {
  key: SortProcedure;
  headerKey: string;
  width: string;
  /** Takes the leftover width — the procedure name, the longest text. */
  grow?: boolean;
  render: (r: ProceduraRow) => ReactNode;
}

export interface ProcedureTableProps {
  rows: readonly ProceduraRow[];
  unreadById: ReadonlyMap<string, number>;
  sortKey: SortProcedure | undefined;
  sortDir: 'asc' | 'desc';
  onSort: (key: SortProcedure) => void;
  onOpen: (id: string, pannello: PannelloProcedura) => void;
  emptyMessage: string;
  onEmptyReset?: () => void;
  /** Tick boxes, for the groups and the CSV. */
  selezione?: Selezione;
  /** The groups column and the row colours (DOMAIN_RULES.md §17). */
  gruppi?: GruppiDelleRighe;
}

export function ProcedureTable({
  rows,
  unreadById,
  sortKey,
  sortDir,
  onSort,
  onOpen,
  emptyMessage,
  onEmptyReset,
  selezione,
  gruppi,
}: ProcedureTableProps) {
  const { t } = useTranslation('procedure');
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT_PX,
    overscan: 12,
    getItemKey: (index) => rows[index]!.id,
  });

  // In the order the owner asked for (2026-10-28).
  const colonne: Colonna[] = [
    {
      key: 'numero',
      headerKey: 'columns.numeroAnno',
      width: '104px',
      render: (r) => formatNumeroAnno(r.numero, r.anno),
    },
    {
      key: 'tribunale',
      headerKey: 'columns.tribunale',
      width: '140px',
      render: (r) => formatText(r.tribunale),
    },
    {
      key: 'valutazione',
      headerKey: 'columns.valutazione',
      width: '170px',
      render: (r) => (
        <span className="procedure-cell-valutazione">
          <ValutazioneDot value={r.valutazione} />
          {r.valutazione ? t(`valutazione.value.${r.valutazione}`) : null}
        </span>
      ),
    },
    {
      key: 'tipo',
      headerKey: 'columns.tipo',
      width: '170px',
      render: (r) => t(`tipo.${r.tipo}`),
    },
    {
      key: 'relazione',
      headerKey: 'columns.relazione',
      width: '150px',
      render: (r) => (r.relazione ? t(`relazione.value.${r.relazione}`) : '—'),
    },
    {
      key: 'nome',
      headerKey: 'columns.nome',
      // 44px less than before the tick column, so «Fonte» still fits at 1440.
      width: '216px',
      grow: true,
      // The procedure's groups under its name: a column of their own would
      // push the table past the screen at 1440 (DOMAIN_RULES.md §17).
      render: (r) => {
        const suoi = gruppi?.gruppiDi(r.id) ?? [];
        return (
          <span className="procedure-cell-nome-gruppi">
            <span className="procedure-cell-nome" title={r.nome}>
              {r.nome}
            </span>
            {suoi.length > 0 ? <GruppiCella gruppi={suoi} /> : null}
          </span>
        );
      },
    },
    {
      key: 'codice_fiscale',
      headerKey: 'columns.codiceFiscale',
      width: '160px',
      render: (r) => r.codice_fiscale ?? '—',
    },
    {
      key: 'fonte',
      headerKey: 'columns.fonte',
      width: '150px',
      render: (r) => (
        <span className="procedure-cell-fonte">
          <Badge variant={r.fonte === 'fallco' ? 'neutral' : 'accent'}>
            {t(`fonte.${r.fonte}`)}
          </Badge>
          {/* Listed twice until reconciled (DOMAIN_RULES.md §13). */}
          {r.gemella ? (
            <Badge variant="warning" title={t('gemella.badgeTitolo')}>
              {t('gemella.badge')}
            </Badge>
          ) : null}
        </span>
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
    const target = event.target as HTMLElement;
    if (target.closest('a, button, input, label, [role="menu"], [role="dialog"]')) return;
    onOpen(id, 'dettagli');
  }

  const cellStyle = (c: Colonna) => ({ flexBasis: c.width, flexGrow: c.grow ? 1 : 0 });

  return (
    <div className="data-table-scroll" ref={scrollRef} style={{ height: VIEWPORT_HEIGHT_PX }}>
      <table className="data-table procedure-table" role="table">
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
            const unread = unreadById.get(row.id) ?? 0;
            return (
              <tr
                key={row.id}
                role="row"
                className={`data-table-row data-table-body-row${riga.className}`}
                data-valutazione={row.valutazione ?? undefined}
                style={{ height: v.size, transform: `translateY(${v.start}px)`, ...riga.style }}
                onClick={(e) => handleRowClick(e, row.id)}
              >
                {selezione ? (
                  <SpuntaRiga id={row.id} etichetta={row.nome} selezione={selezione} />
                ) : null}
                {colonne.map((c) => (
                  <td key={c.key} role="cell" className="data-table-cell" style={cellStyle(c)}>
                    {c.render(row)}
                  </td>
                ))}
                <td
                  role="cell"
                  className="data-table-cell data-table-actions-cell"
                  style={{ flexBasis: ACTIONS_WIDTH }}
                >
                  <button
                    type="button"
                    className="data-table-open-button"
                    onClick={() => onOpen(row.id, 'dettagli')}
                  >
                    {t('table.open')}
                  </button>
                  <MenuRoot>
                    <MenuTrigger asChild>
                      <Button
                        severity="secondary"
                        size="icon"
                        aria-label={t('table.moreActions')}
                        title={t('table.moreActions')}
                        className="data-table-more-button"
                      >
                        <MoreHorizontal aria-hidden="true" size={16} />
                        {unread > 0 ? (
                          <span
                            className="data-table-chat-badge"
                            aria-label={t('common:userMenu.unread', { count: unread })}
                          >
                            {unread > 9 ? '9+' : unread}
                          </span>
                        ) : null}
                      </Button>
                    </MenuTrigger>
                    <MenuContent align="end">
                      <MenuItem onSelect={() => onOpen(row.id, 'chat')}>
                        <MessageSquare aria-hidden="true" size={16} />
                        {t('table.chat')}
                        {unread > 0 ? (
                          <span className="data-table-chat-badge data-table-chat-badge-menu">
                            {unread > 9 ? '9+' : unread}
                          </span>
                        ) : null}
                      </MenuItem>
                      <MenuItem onSelect={() => onOpen(row.id, 'storico')}>
                        <History aria-hidden="true" size={16} />
                        {t('table.history')}
                      </MenuItem>
                    </MenuContent>
                  </MenuRoot>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
