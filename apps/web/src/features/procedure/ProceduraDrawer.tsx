// The procedure scheda: the same right-hand drawer as a listing's
// (workspace.css), with the same three tabs — Dettagli, Storico, Chat. The
// chat and history hang off `proc-<id>`, so they are the listing ones,
// reused as they are.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { soggettoProcedura, type ProceduraOperatoreInput } from '@pvp/shared';
import { TabsRoot, TabsList, TabsTab, TabsPanel } from '../../components/Tabs.js';
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogClose,
} from '../../components/Dialog.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { Button } from '../../components/Button.js';
import { ApiError } from '../../lib/apiClient.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { ActivityTimelineView } from '../workspace/ActivityTimeline.js';
import { ThreadView } from '../chat/ThreadView.js';
import { closeActiveMention } from '../chat/mention/activeMentionRegistry.js';
import { formatNumeroAnno } from '../dashboard/DataTable/formatting.js';
import { translateApiError, translateLoadError } from '../../lib/translateApiError.js';
import {
  useDeleteProcedura,
  useProcedura,
  useProceduraActivity,
  useUpdateProcedura,
} from './hooks.js';
import { ProceduraDettagli } from './ProceduraDettagli.js';
import { ProceduraForm } from './ProceduraForm.js';
import { ValutazioneDot } from './Valutazione.js';
import type { PannelloProcedura } from './urlState.js';
import '../workspace/workspace.css';

/** The Fallco procedure a reconciled hand entry became, from the 404. */
function riconciliataIn(error: unknown): string | null {
  return error instanceof ApiError &&
    error.key === 'errors.procedure.riconciliata' &&
    typeof error.details.id === 'string'
    ? error.details.id
    : null;
}

export interface ProceduraDrawerProps {
  id: string;
  pannello: PannelloProcedura;
  unread: number;
  onPannello: (p: PannelloProcedura) => void;
  onClose: () => void;
  /** Opens another procedure in place of this one. */
  onApri: (id: string) => void;
}

export function ProceduraDrawer({
  id,
  pannello,
  unread,
  onPannello,
  onClose,
  onApri,
}: ProceduraDrawerProps) {
  const { t } = useTranslation('procedure');
  const { data, isLoading, isError, error } = useProcedura(id);
  const storico = useProceduraActivity(id, pannello === 'storico');
  const update = useUpdateProcedura(id);
  const remove = useDeleteProcedura(id);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [azioneErrore, setAzioneErrore] = useState<string | null>(null);
  const [opener] = useState<HTMLElement | null>(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );

  const dettaglio = data?.dettaglio;
  const procedura = dettaglio?.procedura;
  // A Fallco procedure is hidden and can be put back; a hand entry is deleted.
  const conferma = procedura?.fonte === 'fallco' ? 'remove' : 'delete';

  function handleUpdate(dati: ProceduraOperatoreInput) {
    setAzioneErrore(null);
    update.mutate(dati, {
      onSuccess: () => setEditing(false),
      onError: (err) => setAzioneErrore(translateApiError(t, err, t('drawer.saveError'))),
    });
  }

  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogOverlay className="workspace-drawer-backdrop" />
        <DialogContent
          className="workspace-drawer-popup procedure-drawer"
          onEscapeKeyDown={(event) => {
            if (closeActiveMention()) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener?.focus({ preventScroll: true });
          }}
        >
          <div className="workspace-drawer-header">
            <div className="workspace-drawer-heading">
              {procedura ? (
                <span className="workspace-drawer-kicker">
                  <ValutazioneDot value={dettaglio.scheda.valutazione} />
                  <span className="ui-micro-label">
                    {t(`tipo.${procedura.tipo}`)}
                    {' · '}
                    {formatNumeroAnno(procedura.numero, procedura.anno)}
                    {' · '}
                    {procedura.tribunale ?? ''}
                  </span>
                </span>
              ) : null}
              <DialogTitle className="workspace-drawer-title">
                {procedura ? procedura.nome : t('title')}
              </DialogTitle>
            </div>
            <DialogClose className="workspace-drawer-close" aria-label={t('drawer.close')}>
              <X aria-hidden="true" size={18} />
            </DialogClose>
          </div>
          <div className="workspace-drawer-content">
            {isLoading ? <StatusDisplay variant="loading" message={t('drawer.loading')} /> : null}
            {isError ? (
              <StatusDisplay
                variant="error"
                message={translateLoadError(t, error, 'drawer.loadError')}
              />
            ) : null}
            {/* An old link to a hand entry reconciled since: where it went. */}
            {isError && riconciliataIn(error) ? (
              <Button severity="secondary" onClick={() => onApri(riconciliataIn(error)!)}>
                {t('gemella.apriFallco')}
              </Button>
            ) : null}
            {azioneErrore ? <StatusDisplay variant="error" message={azioneErrore} /> : null}
            {dettaglio && editing ? (
              <div className="procedure-edit">
                <h3 className="procedure-section-title">{t('drawer.editTitle')}</h3>
                <ProceduraForm
                  iniziale={dettaglio.operatore}
                  submitting={update.isPending}
                  onSubmit={handleUpdate}
                  onCancel={() => setEditing(false)}
                />
              </div>
            ) : null}
            {dettaglio && !editing ? (
              <TabsRoot
                className="workspace-tabs-root"
                value={pannello}
                onValueChange={(value) => onPannello(value as PannelloProcedura)}
              >
                <TabsList className="ui-tabs-list workspace-tabs">
                  <TabsTab value="dettagli" className="ui-tab">
                    {t('drawer.tabs.dettagli')}
                  </TabsTab>
                  <TabsTab value="storico" className="ui-tab">
                    {t('drawer.tabs.storico')}
                  </TabsTab>
                  <TabsTab value="chat" className="ui-tab">
                    {t('drawer.tabs.chat')}
                    {unread > 0 ? (
                      <span className="ui-badge ui-badge-accent">{unread > 9 ? '9+' : unread}</span>
                    ) : null}
                  </TabsTab>
                </TabsList>
                <TabsPanel value="dettagli">
                  <ProceduraDettagli
                    dettaglio={dettaglio}
                    onEdit={() => {
                      setAzioneErrore(null);
                      setEditing(true);
                    }}
                    onDelete={() => setConfirmDelete(true)}
                    onApri={onApri}
                  />
                </TabsPanel>
                <TabsPanel value="storico">
                  <ActivityTimelineView
                    query={storico}
                    procedura={{
                      valutazione: (v) => t(`valutazione.value.${v}`),
                      campo: (c) => t(`campi.${c}`, { defaultValue: c }),
                    }}
                  />
                </TabsPanel>
                <TabsPanel value="chat">
                  <ThreadView listingId={soggettoProcedura(id)} embedded />
                </TabsPanel>
              </TabsRoot>
            ) : null}
          </div>
          <ConfirmDialog
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            title={t(`drawer.${conferma}Title`)}
            description={t(`drawer.${conferma}Body`)}
            confirmLabel={t(`drawer.${conferma}Confirm`)}
            cancelLabel={t('actions.cancel')}
            destructive
            onConfirm={() => {
              setAzioneErrore(null);
              remove.mutate(undefined, {
                onSuccess: onClose,
                onError: (err) =>
                  setAzioneErrore(translateApiError(t, err, t(`drawer.${conferma}Error`))),
              });
            }}
          />
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  );
}
