// The shared thread view (UI §6.2) — embedded by both the workspace's chat
// tab and the standalone /chat/:listingId route (FRONTEND.md §2: "same
// component the workspace embeds"). Renders identically in both places; only
// the route level differs (the workspace Drawer is already the surrounding
// frame; the standalone route adds its own "← Le mie chat" link around this
// same component). Fetches everything it needs itself (`useThread`) rather
// than accepting a `ListingDetail` prop, so it stays self-sufficient in the
// standalone context too — cross-feature reuse of `features/workspace`'s own
// data layer would cut against FRONTEND.md §1's "cross-feature reuse goes
// through ratings/ and lib/, not deep imports between features".
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import { Lock, LockOpen } from 'lucide-react';
import { useMe } from '../auth/hooks.js';
import {
  formatCurrency,
  formatComuneProvincia,
  formatNumeroAnno,
  formatText,
} from '../dashboard/DataTable/formatting.js';
import { useThread, useCloseThread, useReopenThread } from './hooks.js';
import { MessageList } from './MessageList.js';
import { Composer } from './Composer.js';
import { ParticipantList } from './ParticipantList.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { Button } from '../../components/Button.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { translateLoadError } from '../../lib/translateApiError.js';
import './chat.css';

export interface ThreadViewProps {
  listingId: string;
  /** Rendered inside the workspace drawer, whose header already names the
   *  listing — so the thread's own title would just repeat it. The
   *  standalone /chat/:listingId route has no such frame and keeps it. */
  embedded?: boolean;
}

export function ThreadView({ listingId, embedded = false }: ThreadViewProps) {
  const { t } = useTranslation('chat');
  const { data: me } = useMe();
  const { data, isLoading, isError, error } = useThread(listingId, true);
  const closeThread = useCloseThread(listingId);
  const reopenThread = useReopenThread(listingId);
  const [confirmClose, setConfirmClose] = useState(false);

  if (isLoading) return <StatusDisplay variant="loading" message={t('loading')} />;
  if (isError || !data)
    return <StatusDisplay variant="error" message={translateLoadError(t, error, 'loadError')} />;

  const { thread, messages } = data;
  const isAdmin = me?.user.role === 'admin';

  return (
    <div className="chat-thread-view">
      <div className="chat-thread-header">
        {embedded ? null : (
          // The standalone /chat/:listingId route has no other page-level
          // heading (unlike the workspace drawer, whose own title already
          // covers that role for `embedded`) — this must be an h1, not h2,
          // or the page has none at all (found by Phase 11's axe pass,
          // e2e/accessibility.spec.ts's page-has-heading-one check).
          <h1 className="chat-thread-title">
            {thread.procedura ? (
              thread.procedura.nome
            ) : (
              <>
                {formatText(thread.listing.tipo_bene)}
                {' — '}
                {formatText(thread.listing.tribunale)}
              </>
            )}
          </h1>
        )}
        {isAdmin ? (
          thread.closed ? (
            <Button
              severity="secondary"
              size="small"
              className="chat-thread-close-toggle"
              onClick={() => reopenThread.mutate()}
              disabled={reopenThread.isPending}
            >
              <LockOpen aria-hidden="true" size={14} />
              {t('closed.reopenAction')}
            </Button>
          ) : (
            <Button
              severity="secondary"
              size="small"
              className="chat-thread-close-toggle"
              onClick={() => setConfirmClose(true)}
              disabled={closeThread.isPending}
            >
              <Lock aria-hidden="true" size={14} />
              {t('closed.closeAction')}
            </Button>
          )
        ) : null}
      </div>

      {thread.procedura ? (
        // A procedure's thread: its own drawer already frames it when
        // embedded; standalone, it needs a way back to the procedure.
        embedded ? null : (
          <div className="chat-thread-listing-facts">
            <span>
              {t(`procedure:tipo.${thread.procedura.tipo}`)}
              {' · '}
              {formatNumeroAnno(thread.procedura.numero, thread.procedura.anno)}
              {' · '}
              {formatText(thread.procedura.tribunale)}
            </span>
            <Link to="/procedure" search={{ procedura: thread.procedura.id, pannello: 'dettagli' }}>
              {t('procedura.apri')}
            </Link>
          </div>
        )
      ) : thread.listing.listing_available ? (
        <div className="chat-thread-listing-facts">
          <span>{formatComuneProvincia(thread.listing.comune, thread.listing.provincia)}</span>
          <span>
            {t('listing.valueLabel')}
            {': '}
            {formatCurrency(thread.listing.valore_richiesto)}
          </span>
          {thread.listing.link ? (
            <a href={thread.listing.link} target="_blank" rel="noopener noreferrer">
              {t('listing.goToListing')}
            </a>
          ) : null}
        </div>
      ) : (
        <StatusDisplay variant="info" message={t('removedListing.notice')} />
      )}

      <ParticipantList
        listingId={listingId}
        participants={thread.participants}
        closed={thread.closed}
      />

      {thread.closed ? (
        <p className="chat-closed-notice" role="status">
          {t('closed.notice')}
        </p>
      ) : null}

      <MessageList messages={messages} currentUserId={me?.user.id ?? ''} />

      {thread.closed ? null : (
        <Composer listingId={listingId} disabled={false} participants={thread.participants} />
      )}

      <ConfirmDialog
        open={confirmClose}
        title={t('closed.closeAction')}
        description={t('closed.closeConfirm')}
        confirmLabel={t('common:actions.confirm')}
        cancelLabel={t('common:actions.cancel')}
        destructive
        onConfirm={() => closeThread.mutate()}
        onOpenChange={setConfirmClose}
      />
    </div>
  );
}
