// The person's scheda: the same right-hand drawer as a listing's or a
// procedure's (workspace.css), with two tabs — Dettagli and Storico. No chat:
// a person is looked up, not discussed.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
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
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { ActivityTimelineView } from '../workspace/ActivityTimeline.js';
import { translateApiError, translateLoadError } from '../../lib/translateApiError.js';
import { useEliminaPersona, usePersona, usePersonaActivity } from './hooks.js';
import { PersonaDettagli } from './PersonaDettagli.js';
import type { PannelloPersona } from './urlState.js';
import '../workspace/workspace.css';

export interface PersonaDrawerProps {
  id: string;
  pannello: PannelloPersona;
  onPannello: (p: PannelloPersona) => void;
  onClose: () => void;
}

export function PersonaDrawer({ id, pannello, onPannello, onClose }: PersonaDrawerProps) {
  const { t } = useTranslation('sister');
  const { data, isLoading, isError, error } = usePersona(id);
  const storico = usePersonaActivity(id, pannello === 'storico');
  const elimina = useEliminaPersona(id);
  const [confermaElimina, setConfermaElimina] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [opener] = useState<HTMLElement | null>(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );

  const persona = data?.persona;
  const nome = persona?.nominativo
    ? [persona.nominativo.cognome, persona.nominativo.nome].filter(Boolean).join(' ')
    : '';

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
          className="workspace-drawer-popup sister-drawer"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener?.focus({ preventScroll: true });
          }}
        >
          <div className="workspace-drawer-header">
            <div className="workspace-drawer-heading">
              {persona ? (
                <span className="workspace-drawer-kicker">
                  <span className="ui-micro-label">
                    {persona.portafoglio}
                    {nome ? ` · ${persona.codice_fiscale}` : ''}
                  </span>
                </span>
              ) : null}
              <DialogTitle className="workspace-drawer-title">
                {persona ? nome || persona.codice_fiscale : t('title')}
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
            {errore ? <StatusDisplay variant="error" message={errore} /> : null}
            {persona ? (
              <TabsRoot
                className="workspace-tabs-root"
                value={pannello}
                onValueChange={(value) => onPannello(value as PannelloPersona)}
              >
                <TabsList className="ui-tabs-list workspace-tabs">
                  <TabsTab value="dettagli" className="ui-tab">
                    {t('drawer.tabs.dettagli')}
                  </TabsTab>
                  <TabsTab value="storico" className="ui-tab">
                    {t('drawer.tabs.storico')}
                  </TabsTab>
                </TabsList>
                <TabsPanel value="dettagli">
                  <PersonaDettagli
                    persona={persona}
                    abilitata={data.abilitata}
                    onDelete={() => setConfermaElimina(true)}
                  />
                </TabsPanel>
                <TabsPanel value="storico">
                  <ActivityTimelineView query={storico} />
                </TabsPanel>
              </TabsRoot>
            ) : null}
          </div>
          <ConfirmDialog
            open={confermaElimina}
            onOpenChange={setConfermaElimina}
            title={t('drawer.deleteTitle')}
            description={t('drawer.deleteBody')}
            confirmLabel={t('drawer.deleteConfirm')}
            cancelLabel={t('actions.cancel')}
            destructive
            onConfirm={() => {
              setErrore(null);
              elimina.mutate(undefined, {
                onSuccess: onClose,
                onError: (err) => setErrore(translateApiError(t, err, t('drawer.deleteError'))),
              });
            }}
          />
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  );
}
