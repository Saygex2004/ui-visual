// The write side shared by the home-page announcements strip and the
// changelog page: the draft being edited, save/delete, and the outcome line.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BachecaVoceView, RichTextNode, TipoBacheca } from '@pvp/shared';
import { translateApiError } from '../../lib/translateApiError.js';
import { useEliminaVoce, useSalvaVoce } from './hooks.js';

const DOC_VUOTO: RichTextNode = { type: 'doc', content: [{ type: 'paragraph' }] };

export interface Bozza {
  /** Null while writing a new entry. */
  id: string | null;
  titolo: string;
  testo: RichTextNode;
  versione: string;
}

export type Esito = { kind: 'error' | 'success'; text: string } | null;

export function useBachecaEditor(tipo: TipoBacheca) {
  const { t } = useTranslation('bacheca');
  const salva = useSalvaVoce(tipo);
  const elimina = useEliminaVoce(tipo);
  const [bozza, setBozza] = useState<Bozza | null>(null);
  const [daEliminare, setDaEliminare] = useState<BachecaVoceView | null>(null);
  const [esito, setEsito] = useState<Esito>(null);

  function apri(voce: BachecaVoceView | null) {
    setEsito(null);
    setBozza(
      voce
        ? { id: voce.id, titolo: voce.titolo, testo: voce.testo, versione: voce.versione ?? '' }
        : { id: null, titolo: '', testo: DOC_VUOTO, versione: '' },
    );
  }

  function salvaBozza() {
    if (!bozza) return;
    setEsito(null);
    salva.mutate(
      {
        id: bozza.id,
        body: { titolo: bozza.titolo, testo: bozza.testo, versione: bozza.versione },
      },
      {
        onSuccess: () => {
          setBozza(null);
          setEsito({ kind: 'success', text: t('salvata') });
        },
        onError: (err) =>
          setEsito({ kind: 'error', text: translateApiError(t, err, t('erroreSalva')) }),
      },
    );
  }

  function confermaEliminazione() {
    const id = daEliminare?.id;
    setDaEliminare(null);
    if (!id) return;
    elimina.mutate(id, {
      onSuccess: () => setEsito({ kind: 'success', text: t('eliminata') }),
      onError: (err) =>
        setEsito({ kind: 'error', text: translateApiError(t, err, t('erroreSalva')) }),
    });
  }

  return {
    bozza,
    setBozza,
    apri,
    salvaBozza,
    salvando: salva.isPending,
    daEliminare,
    setDaEliminare,
    confermaEliminazione,
    esito,
  };
}
