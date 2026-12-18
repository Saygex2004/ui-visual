// «Ente morale» (DOMAIN_RULES.md §2.3): what a property of entimorali.it adds
// to a lot — where its sale stands, how offers are made and until when, and
// the property's own facts as the site lists them. The site names no seller
// and no one else, and the agency's contacts are cut from the description:
// nothing personal is stored, so nothing is shown. Only the facts the site
// gives are listed; a column of N/D would say nothing.
import { useTranslation } from 'react-i18next';
import type { DatiEnteMorale } from '@pvp/shared';
import {
  formatDate,
  formatSuperficie,
  formatText,
  NOT_AVAILABLE,
} from '../dashboard/DataTable/formatting.js';
import { EnteMoraleStato } from '../dashboard/DataTable/EnteMoraleStato.js';

function intero(n: number | null | undefined): string {
  return n == null ? NOT_AVAILABLE : String(n);
}

function maiuscola(testo: string | null | undefined): string {
  if (testo == null || testo.length === 0) return NOT_AVAILABLE;
  return testo.charAt(0).toUpperCase() + testo.slice(1);
}

export function EnteMoralePanel({ enteMorale }: { enteMorale: DatiEnteMorale }) {
  const { t } = useTranslation('workspace');
  const fatti: { chiave: string; valore: string }[] = [
    { chiave: 'modalita', valore: maiuscola(enteMorale.modalita) },
    { chiave: 'scadenza', valore: formatDate(enteMorale.scadenza_gara ?? null) },
    { chiave: 'indirizzo', valore: formatText(enteMorale.indirizzo) },
    { chiave: 'superficie', valore: formatSuperficie(enteMorale.superficie_mq) },
    { chiave: 'locali', valore: intero(enteMorale.locali) },
    { chiave: 'bagni', valore: intero(enteMorale.bagni) },
    {
      chiave: 'dotazioni',
      valore: enteMorale.dotazioni.length > 0 ? enteMorale.dotazioni.join(', ') : NOT_AVAILABLE,
    },
    { chiave: 'occupazione', valore: maiuscola(enteMorale.stato_occupazione) },
    { chiave: 'classeEnergetica', valore: formatText(enteMorale.classe_energetica) },
    { chiave: 'catastali', valore: formatText(enteMorale.dati_catastali) },
  ];
  const presenti = fatti.filter((f) => f.valore !== NOT_AVAILABLE);

  return (
    <section className="workspace-notarile" aria-labelledby="workspace-ente-morale-title">
      <h3 id="workspace-ente-morale-title">{t('enteMorale.title')}</h3>
      <p className="workspace-ente-morale-stato">
        <EnteMoraleStato stato={enteMorale.stato} scadenza={enteMorale.scadenza_gara ?? null} />
      </p>
      <dl className="workspace-facts">
        {presenti.map((f) => (
          <div key={f.chiave}>
            <dt>{t(`enteMorale.${f.chiave}`)}</dt>
            <dd>{f.valore}</dd>
          </div>
        ))}
      </dl>
      <p className="workspace-ente-morale-nota">{t('enteMorale.notaPrezzo')}</p>
    </section>
  );
}
