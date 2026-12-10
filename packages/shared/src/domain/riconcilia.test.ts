import { describe, expect, it } from 'vitest';
import { schedaVuota } from '../schemas/partB/procedure.js';
import type { RelazioneCuratore } from '../schemas/partB/relazioneCuratore.js';
import { relazioneInCorso, unisciRelazioni, unisciSchede } from './riconcilia.js';

const FC = 'fc-abc';
const OP = 'op-1';

describe('unisciSchede', () => {
  it('takes what only one side answered, from either side', () => {
    const fallco = { ...schedaVuota(FC), cassa_cent: 500, giudizi_in_corso: 'si' as const };
    const mano = { ...schedaVuota(OP), valutazione: 'ottimo_affare' as const, cassa_cent: null };
    const { scheda, conflitti } = unisciSchede(fallco, mano, FC);
    expect(scheda).toMatchObject({
      procedura_id: FC,
      cassa_cent: 500,
      giudizi_in_corso: 'si',
      valutazione: 'ottimo_affare',
    });
    expect(conflitti).toEqual([]);
  });

  it("keeps the hand entry's answer where both differ, and names the field", () => {
    const fallco = { ...schedaVuota(FC), cassa_cent: 500, valutazione: 'da_evitare' as const };
    const mano = { ...schedaVuota(OP), cassa_cent: 900, valutazione: 'da_evitare' as const };
    const { scheda, conflitti } = unisciSchede(fallco, mano, FC);
    expect(scheda.cassa_cent).toBe(900);
    expect(conflitti).toEqual(['cassa_cent']);
  });

  it('moves the attivo range as one answer, never min from one side and max from the other', () => {
    const fallco = { ...schedaVuota(FC), attivo_min_cent: 100, attivo_max_cent: 200 };
    const mano = { ...schedaVuota(OP), attivo_min_cent: 300, attivo_max_cent: null };
    const { scheda, conflitti } = unisciSchede(fallco, mano, FC);
    expect([scheda.attivo_min_cent, scheda.attivo_max_cent]).toEqual([300, null]);
    expect(conflitti).toEqual(['attivo_min_cent', 'attivo_max_cent']);
  });

  it('keeps the latest registry check, without calling it a conflict', () => {
    const fallco = {
      ...schedaVuota(FC),
      stato_registro: 'aperta' as const,
      stato_registro_verificato_at: '2026-11-01T10:00:00.000Z',
      stato_registro_verificato_by: 'u1',
    };
    const mano = {
      ...schedaVuota(OP),
      stato_registro: 'chiusa' as const,
      stato_registro_data_chiusura: '2026-11-15',
      stato_registro_verificato_at: '2026-12-01T10:00:00.000Z',
      stato_registro_verificato_by: 'u2',
    };
    const { scheda, conflitti } = unisciSchede(fallco, mano, FC);
    expect(scheda).toMatchObject({
      stato_registro: 'chiusa',
      stato_registro_data_chiusura: '2026-11-15',
      stato_registro_verificato_by: 'u2',
    });
    expect(conflitti).toEqual([]);
  });

  it('joins the evaluators only while work done stays true', () => {
    const fallco = { ...schedaVuota(FC), attivita_svolta: true, valutato_da: ['u1', 'u2'] };
    const mano = { ...schedaVuota(OP), attivita_svolta: true, valutato_da: ['u2', 'u3'] };
    expect(unisciSchede(fallco, mano, FC).scheda.valutato_da).toEqual(['u2', 'u3', 'u1']);
    const no = { ...mano, attivita_svolta: false, valutato_da: [] };
    expect(unisciSchede(fallco, no, FC).scheda.valutato_da).toEqual([]);
  });
});

function relazione(id: string, extra: Partial<RelazioneCuratore> = {}): RelazioneCuratore {
  return { procedura_id: id, ricerca: null, documenti: {}, caricate: {}, in_corso: null, ...extra };
}

const atto = {
  kdoc: 'K1',
  codice: 'A15',
  descrizione: null,
  data_deposito: '2026-10-01',
  data_atto: null,
  protocollo: null,
};

describe('unisciRelazioni', () => {
  it('keeps every report of both sides and the newest lookup', () => {
    const caricata = (id: string) => ({
      id,
      data_relazione: '2026-09-01',
      nome_file: `${id}.pdf`,
      caricata_at: '2026-09-02T10:00:00.000Z',
      caricata_by: 'u1',
      storage_path: `procedure-relazioni/x/${id}.pdf`,
      bytes: 10,
    });
    const ricerca = (at: string) => ({
      at,
      by: 'u1',
      identificativo: 'codice_fiscale' as const,
      esito: 'trovato' as const,
      atto,
      totale: 1,
      id_richiesta: null,
    });
    const unita = unisciRelazioni(
      relazione(FC, {
        caricate: { a: caricata('a') },
        ricerca: ricerca('2026-10-01T10:00:00.000Z'),
      }),
      relazione(OP, {
        caricate: { b: caricata('b') },
        ricerca: ricerca('2026-11-01T10:00:00.000Z'),
      }),
      FC,
    );
    expect(unita.procedura_id).toBe(FC);
    expect(Object.keys(unita.caricate).sort()).toEqual(['a', 'b']);
    expect(unita.caricate.b?.storage_path).toBe('procedure-relazioni/x/b.pdf');
    expect(unita.ricerca?.at).toBe('2026-11-01T10:00:00.000Z');
    expect(unita.in_corso).toBeNull();
  });
});

describe('relazioneInCorso', () => {
  const adesso = new Date('2026-12-10T10:00:00.000Z');
  it('holds back while a reservation is live or a PDF is being prepared', () => {
    expect(relazioneInCorso(relazione(OP), adesso, 120_000)).toBe(false);
    const prenotata = relazione(OP, { in_corso: { at: '2026-12-10T09:59:30.000Z', by: 'u1' } });
    expect(relazioneInCorso(prenotata, adesso, 120_000)).toBe(true);
    const scaduta = relazione(OP, { in_corso: { at: '2026-12-10T09:50:00.000Z', by: 'u1' } });
    expect(relazioneInCorso(scaduta, adesso, 120_000)).toBe(false);
    const inPreparazione = relazione(OP, {
      documenti: {
        K1: {
          kdoc: 'K1',
          atto,
          stato: 'in_preparazione',
          lotto: 'L1',
          richiesto_at: '2026-12-10T09:00:00.000Z',
          richiesto_by: 'u1',
          controllato_at: null,
          pronto_at: null,
          storage_path: null,
          bytes: null,
          errore: null,
        },
      },
    });
    expect(relazioneInCorso(inPreparazione, adesso, 120_000)).toBe(true);
  });
});
