// "Partecipazioni in imprese" in a person's scheda (DOMAIN_RULES.md §16): the
// person's shares in companies, from the Registro Imprese through InfoCamere,
// shown as data. A possibility, never automatic: two paid steps, each
// confirmed — the lookup (does the code hold shares anywhere? "nothing found"
// is an answer too), then the data, kept in the scheda.
//
// Two ways in, same steps: the block itself, below the properties, and a
// button at the top of the scheda (`PulsantePartecipazioni`), which runs the
// next step and brings the block into view.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, ListChecks, Search } from 'lucide-react';
import type { Partecipazione, PartecipazioniSisterView } from '@pvp/shared';
import { Button } from '../../components/Button.js';
import { ConfirmDialog } from '../../components/ConfirmDialog.js';
import { StatusDisplay } from '../../components/StatusDisplay.js';
import { formatTimestamp } from '../dashboard/DataTable/formatting.js';
import { translateApiError } from '../../lib/translateApiError.js';
import { useCercaPartecipazioni, useDatiPartecipazioni, usePartecipazioni } from './hooks.js';

const ID_SEZIONE = 'sister-partecipazioni';

type Passo = 'ricerca' | 'dati';

/** The step a click runs next: the lookup first, the data once it found
 *  something; null when there is nothing left to ask. */
function prossimoPasso(p: PartecipazioniSisterView): Passo | null {
  if (!p.ricerca) return 'ricerca';
  if (p.ricerca.esito === 'trovato' && !p.dati) return 'dati';
  return null;
}

function mostraSezione() {
  document.getElementById(ID_SEZIONE)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** The two paid steps, with their confirmation and their error. */
function usePassi(personaId: string) {
  const { t } = useTranslation('sister');
  const cerca = useCercaPartecipazioni(personaId);
  const dati = useDatiPartecipazioni(personaId);
  const [conferma, setConferma] = useState<Passo | null>(null);
  const [errore, setErrore] = useState<string | null>(null);

  function esegui(dopo?: () => void) {
    const passo = conferma;
    setConferma(null);
    setErrore(null);
    const opzioni = {
      onSuccess: () => dopo?.(),
      onError: (err: unknown) =>
        setErrore(translateApiError(t, err, t('partecipazioni.erroreGenerico'))),
    };
    if (passo === 'ricerca') cerca.mutate(undefined, opzioni);
    else if (passo === 'dati') dati.mutate(undefined, opzioni);
  }

  const dialogo = (dopo?: () => void) => (
    <ConfirmDialog
      open={conferma !== null}
      title={t(`partecipazioni.conferma.${conferma ?? 'ricerca'}.title`)}
      description={t(`partecipazioni.conferma.${conferma ?? 'ricerca'}.description`)}
      confirmLabel={t(`partecipazioni.conferma.${conferma ?? 'ricerca'}.confirm`)}
      cancelLabel={t('actions.cancel')}
      onConfirm={() => esegui(dopo)}
      onOpenChange={(open) => {
        if (!open) setConferma(null);
      }}
    />
  );

  return { pending: cerca.isPending || dati.isPending, errore, chiedi: setConferma, dialogo };
}

/** The shortcut at the top of the scheda. */
export function PulsantePartecipazioni({ personaId }: { personaId: string }) {
  const { t } = useTranslation('sister');
  const query = usePartecipazioni(personaId);
  const passi = usePassi(personaId);
  const p = query.data?.partecipazioni;
  if (!p || !p.abilitata) return null;

  const passo = prossimoPasso(p);
  const etichetta =
    passo === 'ricerca'
      ? t('partecipazioni.scorciatoia.cerca')
      : passo === 'dati'
        ? t('partecipazioni.scorciatoia.dati')
        : t('partecipazioni.scorciatoia.vedi');
  return (
    <>
      <Button
        severity="secondary"
        size="small"
        disabled={passi.pending || p.in_corso}
        onClick={() => (passo ? passi.chiedi(passo) : mostraSezione())}
      >
        <Building2 aria-hidden="true" size={14} />
        {etichetta}
      </Button>
      {passi.errore ? <StatusDisplay variant="error" message={passi.errore} /> : null}
      {passi.dialogo(mostraSezione)}
    </>
  );
}

function SchedaPartecipazione({ p }: { p: Partecipazione }) {
  const { t } = useTranslation('sister');
  return (
    <li className="sister-partecipazione">
      <div className="sister-partecipazione-testa">
        <strong>{p.impresa ?? t('partecipazioni.impresaSenzaNome')}</strong>
        {p.codice_fiscale ? (
          <span className="sister-meta">{t('partecipazioni.cf', { cf: p.codice_fiscale })}</span>
        ) : null}
      </div>
      <dl className="sister-partecipazione-fatti">
        <div>
          <dt>{t('partecipazioni.quota')}</dt>
          <dd>{p.quota ?? '—'}</dd>
        </div>
        <div>
          <dt>{t('partecipazioni.diritto')}</dt>
          <dd>{p.diritto ?? '—'}</dd>
        </div>
      </dl>
      <details className="sister-partecipazione-campi">
        <summary>{t('partecipazioni.tuttiIDati', { n: p.campi.length })}</summary>
        <dl>
          {p.campi.map((c, i) => (
            <div key={`${c.etichetta}-${i}`}>
              <dt>{c.etichetta}</dt>
              <dd>{c.valore}</dd>
            </div>
          ))}
        </dl>
      </details>
    </li>
  );
}

export function Partecipazioni({ personaId }: { personaId: string }) {
  const { t } = useTranslation('sister');
  const query = usePartecipazioni(personaId);
  const passi = usePassi(personaId);

  const p = query.data?.partecipazioni;
  if (!p || !p.abilitata) return null;

  const occupato = passi.pending || p.in_corso;
  const { ricerca, dati } = p;
  const passo = prossimoPasso(p);

  return (
    <section id={ID_SEZIONE} className="sister-box" aria-labelledby="sister-partecipazioni-title">
      <h3 id="sister-partecipazioni-title" className="sister-section-title">
        {t('partecipazioni.title')}
      </h3>
      <p className="sister-meta">{t('partecipazioni.intro')}</p>

      {ricerca ? (
        <p className="sister-partecipazioni-esito" role="status">
          <strong>
            {ricerca.esito === 'nessun_risultato'
              ? t('partecipazioni.nessunRisultato')
              : ricerca.posizioni
                ? t('partecipazioni.trovate', { n: ricerca.posizioni })
                : t('partecipazioni.trovateSenzaNumero')}
          </strong>
          <span className="sister-meta">
            {t('partecipazioni.cercataIl', {
              quando: formatTimestamp(ricerca.at),
              chi: ricerca.by_nome ?? '—',
            })}
          </span>
        </p>
      ) : null}

      {dati ? (
        <div className="sister-partecipazioni-dati">
          <p className="sister-meta">
            {t('partecipazioni.datiDel', {
              quando: formatTimestamp(dati.at),
              chi: dati.by_nome ?? '—',
            })}
          </p>
          {dati.partecipazioni.length === 0 ? (
            <p className="sister-meta">{t('partecipazioni.datiVuoti')}</p>
          ) : (
            <ul className="sister-partecipazioni-elenco">
              {dati.partecipazioni.map((x, i) => (
                <SchedaPartecipazione key={`${x.codice_fiscale ?? x.impresa ?? ''}-${i}`} p={x} />
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {passi.errore ? <StatusDisplay variant="error" message={passi.errore} /> : null}

      <div className="sister-azioni">
        {passo === 'dati' ? (
          <Button disabled={occupato} onClick={() => passi.chiedi('dati')}>
            <ListChecks aria-hidden="true" size={15} />
            {t('partecipazioni.chiediDati')}
          </Button>
        ) : null}
        {ricerca?.esito === 'trovato' && dati ? (
          <Button severity="secondary" disabled={occupato} onClick={() => passi.chiedi('dati')}>
            <ListChecks aria-hidden="true" size={15} />
            {t('partecipazioni.aggiornaDati')}
          </Button>
        ) : null}
        <Button
          severity={ricerca ? 'secondary' : 'primary'}
          disabled={occupato}
          onClick={() => passi.chiedi('ricerca')}
        >
          <Search aria-hidden="true" size={15} />
          {ricerca ? t('partecipazioni.cercaDiNuovo') : t('partecipazioni.cerca')}
        </Button>
      </div>
      {occupato ? (
        <p className="sister-meta" role="status">
          {t('partecipazioni.inCorso')}
        </p>
      ) : null}

      {passi.dialogo()}
    </section>
  );
}
