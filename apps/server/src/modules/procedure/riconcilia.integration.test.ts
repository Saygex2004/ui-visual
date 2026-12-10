// Integration — correcting a Fallco procedure's codice fiscale, and
// reconciling a hand entry with the same procedure on Fallco (DOMAIN_RULES.md
// §13, DATA_MODEL.md §19), over the emulator.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../../config.js';
import { buildApp } from '../../app.js';
import type { SnapshotCache } from '../../cache/index.js';
import { reseed, testDb } from '../../testSupport/emulator.js';
import { loginAs } from '../../testSupport/auth.js';
import { usersRepo } from '../../repositories/index.js';

const TEST_ENV = {
  PVPDASH_FIRESTORE_PROJECT_ID: 'demo-pvp-dashboard',
  PVPDASH_SESSION_SECRET: 'x'.repeat(32),
  PVPDASH_ENV: 'production',
  PVPDASH_LOG_LEVEL: 'silent',
  PVPDASH_META_POLL_SECONDS: '3600',
  PVPDASH_SESSION_TTL_DAYS: '30',
} satisfies NodeJS.ProcessEnv;

const BARI = 'fc-seedBari55Aa'; // fallimento 55/2023, CF 05412330728, lot 1020
const ROMA = 'fc-seedRoma77Bb'; // liquidazione giudiziale 77/2022, no CF

function textBody(text: string) {
  return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
}

describe('procedure: codice fiscale corrections and reconciliation (HTTP, over the emulator)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let adminCookie: string;

  beforeEach(async () => {
    await reseed();
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb()));
    adminCookie = await loginAs(app, 'admin', 'AdminPass123!');
  }, 30_000);

  afterEach(async () => {
    cache?.stopPolling();
    await app.close();
  });

  async function utente(): Promise<{ cookie: string; id: string }> {
    const u = await usersRepo.getByUsername(testDb(), 'mrossi');
    await testDb().collection('users').doc(u!.id).update({ must_change_password: false });
    await usersRepo.setViste(testDb(), u!.id, ['procedure', 'immobili']);
    return { cookie: await loginAs(app, 'mrossi', 'UserPass123!'), id: u!.id };
  }

  const call = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    body?: object,
    cookie = adminCookie,
  ) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie },
      ...(body ? { payload: body } : {}),
    });

  async function riga(id: string) {
    const res = await call('GET', '/procedure');
    return (res.json().procedure as { id: string }[]).find((r) => r.id === id) as
      Record<string, unknown> | undefined;
  }

  async function importa(): Promise<void> {
    await cache!.rebuild('immobili');
    await cache!.rebuild('corporate');
  }

  /** Publishes on "Fallco" the same procedure as a hand entry — what the
   *  scraper does once it reads the entry's key. */
  async function pubblicaSuFallco(docId: string, overrides: Record<string, unknown>) {
    const bari = (
      await testDb().collection('procedure_concorsuali').doc('seedBari55Aa').get()
    ).data()!;
    await testDb()
      .collection('procedure_concorsuali')
      .doc(docId)
      .set({ ...bari, id: docId, ...overrides });
    await importa();
  }

  describe('codice fiscale of a Fallco procedure', () => {
    it('is corrected by any account with the view, everywhere it is shown, never logged', async () => {
      const { cookie } = await utente();
      const res = await call(
        'PATCH',
        `/procedure/${BARI}`,
        { codice_fiscale: ' rssmra80a01h501u ' },
        cookie,
      );
      expect(res.statusCode).toBe(200);
      const { dettaglio } = res.json();
      expect(dettaglio.procedura).toMatchObject({
        codice_fiscale: 'RSSMRA80A01H501U',
        codice_fiscale_corretto: true,
      });
      expect(dettaglio.codice_fiscale_fallco).toBe('05412330728');
      // The Fallco panel keeps saying what Fallco says.
      expect(dettaglio.fallco.debitore.codice_fiscale).toBe('05412330728');
      expect(await riga(BARI)).toMatchObject({ codice_fiscale: 'RSSMRA80A01H501U' });

      // The lot of the procedure shows it too.
      const lotto = (await call('GET', '/listings/1020')).json();
      expect(lotto.procedura_concorsuale.codice_fiscale_corretto).toBe('RSSMRA80A01H501U');

      const storico = (await call('GET', `/procedure/${BARI}/activity`)).json().events;
      expect(storico[0]).toMatchObject({
        type: 'procedura_modificata',
        details: { campi: ['codice_fiscale'] },
      });
      expect(JSON.stringify(storico)).not.toContain('RSSMRA80A01H501U');

      // The import rewrites the Fallco record; the correction stays.
      await importa();
      expect(await riga(BARI)).toMatchObject({ codice_fiscale: 'RSSMRA80A01H501U' });
    });

    it("goes back to Fallco's code with null, or when given Fallco's own", async () => {
      await call('PATCH', `/procedure/${BARI}`, { codice_fiscale: '01234567890' });
      const indietro = await call('PATCH', `/procedure/${BARI}`, { codice_fiscale: null });
      expect(indietro.json().dettaglio.procedura).toMatchObject({
        codice_fiscale: '05412330728',
        codice_fiscale_corretto: false,
      });
      await call('PATCH', `/procedure/${BARI}`, { codice_fiscale: '05412330728' });
      expect((await testDb().collection('procedure_correzioni').get()).size).toBe(0);
      const storico = (await call('GET', `/procedure/${BARI}/activity`)).json().events;
      // Setting and clearing; the no-op left nothing.
      expect(storico).toHaveLength(2);
    });

    it('refuses a code a lookup cannot use, and any other field', async () => {
      const corto = await call('PATCH', `/procedure/${BARI}`, { codice_fiscale: '123' });
      expect(corto.statusCode).toBe(400);
      expect(corto.json().error.key).toBe('errors.procedure.codiceFiscaleNonValido');
      const altro = await call('PATCH', `/procedure/${BARI}`, {
        codice_fiscale: '01234567890',
        nome: 'x',
      });
      expect(altro.statusCode).toBe(400);
      expect(altro.json().error.key).toBe('errors.procedure.soloOperatore');
      expect(
        (await call('PATCH', '/procedure/fc-inesistente', { codice_fiscale: null })).statusCode,
      ).toBe(404);
    });

    it('makes the InfoCamere lookup possible on a procedure Fallco gave no code', async () => {
      expect(
        (await call('GET', `/procedure/${ROMA}/relazione`)).json().relazione.identificativo,
      ).toBeNull();
      await call('PATCH', `/procedure/${ROMA}`, { codice_fiscale: '01234567890' });
      expect(
        (await call('GET', `/procedure/${ROMA}/relazione`)).json().relazione.identificativo,
      ).toBe('codice_fiscale');
    });
  });

  describe('reconciliation', () => {
    const veronaAMano = {
      tipo: 'fallimento',
      tribunale: 'Tribunale di Verona',
      numero: '09',
      anno: '2024',
      nome: 'Verona a mano',
      codice_fiscale: '01234567890',
    };
    const VERONA_FALLCO = {
      nome: 'VERONA COSTRUZIONI SRL',
      tribunale: { nome: 'Verona', chiave: 'VERONA' },
      rg: { completo: '9/2024', numero: '9', numero_base: '9', anno: 2024 },
      debitore: {
        codice_fiscale: '09876543210',
        partita_iva: null,
        ragione_sociale: 'VERONA COSTRUZIONI SRL',
        citta: 'Verona',
        indirizzo: null,
      },
    };

    it('moves everything done on the hand entry to the Fallco procedure, then drops the entry', async () => {
      const { cookie: utenteCookie, id: utenteId } = await utente();
      const creata = await call('POST', '/procedure', veronaAMano);
      expect(creata.statusCode).toBe(201);
      const mano = creata.json().dettaglio.procedura.id as string;

      // What operators did on the hand entry.
      await call('PATCH', `/procedure/${mano}/scheda`, {
        valutazione: 'ottimo_affare',
        cassa_cent: 100,
      });
      await testDb()
        .collection('procedure_relazioni')
        .doc(mano)
        .set({
          caricate: {
            c1: {
              id: 'c1',
              data_relazione: '2026-09-01',
              nome_file: 'relazione.pdf',
              caricata_at: new Date('2026-09-02T10:00:00Z'),
              caricata_by: 'x',
              storage_path: `procedure-relazioni/${mano}/c1.pdf`,
              bytes: 10,
            },
          },
        });
      expect((await call('GET', `/chats/proc-${mano}`)).statusCode).toBe(200);
      await call('POST', `/chats/proc-${mano}/participants`, { user_id: utenteId });
      await call('POST', `/chats/proc-${mano}/messages`, { body: textBody('ciao') });
      const contatore = async () =>
        ((await testDb().collection('user_counters').doc(utenteId).get()).data()
          ?.unread_total as number) ?? 0;
      const nonLettiPrima = await contatore();
      expect(nonLettiPrima).toBeGreaterThan(0);
      const gruppo = (
        await call('POST', '/procedure/gruppi', { nome: 'Veneto', membri: [mano] })
      ).json().gruppo;

      // Fallco publishes the same procedure: listed twice, each naming the other.
      await pubblicaSuFallco('seedVerona9', VERONA_FALLCO);
      const FALLCO = 'fc-seedVerona9';
      expect(await riga(mano)).toMatchObject({ gemella: FALLCO });
      expect(await riga(FALLCO)).toMatchObject({ gemella: mano });
      const vistoAMano = (await call('GET', `/procedure/${mano}`)).json().dettaglio;
      expect(vistoAMano.gemella).toMatchObject({ id: FALLCO, rimossa: false });
      expect(vistoAMano.gemella.fallco.nome).toBe('VERONA COSTRUZIONI SRL');
      expect((await call('GET', `/procedure/${FALLCO}`)).json().dettaglio.gemella).toMatchObject({
        id: mano,
        nome: 'Verona a mano',
      });

      // Administrators only.
      expect(
        (await call('POST', `/procedure/${mano}/riconcilia`, undefined, utenteCookie)).statusCode,
      ).toBe(403);

      const res = await call('POST', `/procedure/${mano}/riconcilia`);
      expect(res.statusCode).toBe(200);
      const { dettaglio } = res.json();
      expect(dettaglio.procedura).toMatchObject({
        id: FALLCO,
        gemella: null,
        // Typed by hand, different from Fallco's: kept as the correction.
        codice_fiscale: '01234567890',
        codice_fiscale_corretto: true,
      });
      expect(dettaglio.scheda).toMatchObject({ valutazione: 'ottimo_affare', cassa_cent: 100 });

      // The entry is gone, and says where it went.
      expect(await riga(mano)).toBeUndefined();
      const vecchio = await call('GET', `/procedure/${mano}`);
      expect(vecchio.statusCode).toBe(404);
      expect(vecchio.json().error).toMatchObject({
        key: 'errors.procedure.riconciliata',
        details: { id: FALLCO },
      });
      expect((await testDb().collection('procedure_operatore').get()).size).toBe(0);
      expect((await testDb().collection('procedure_schede').doc(mano).get()).exists).toBe(false);

      // Reports, chat (counters unchanged), groups.
      const relazione = (await call('GET', `/procedure/${FALLCO}/relazione`)).json().relazione;
      expect(relazione.caricate.map((c: { id: string }) => c.id)).toEqual(['c1']);
      const chat = (await call('GET', `/chats/proc-${FALLCO}`)).json();
      expect(chat.messages).toHaveLength(1);
      expect((await testDb().collection('chat_threads').doc(`proc-${mano}`).get()).exists).toBe(
        false,
      );
      expect(await contatore()).toBe(nonLettiPrima);
      const gruppi = (await call('GET', '/procedure/gruppi')).json().gruppi as {
        id: string;
        membri: string[];
      }[];
      expect(gruppi.find((g) => g.id === gruppo.id)!.membri).toEqual([FALLCO]);

      // One history: the entry's own events read along with the procedure's.
      const tipi = (await call('GET', `/procedure/${FALLCO}/activity`))
        .json()
        .events.map((e: { type: string }) => e.type);
      expect(tipi[0]).toBe('procedura_riconciliata');
      expect(tipi).toEqual(expect.arrayContaining(['procedura_creata', 'procedura_valutata']));

      // Nothing left to reconcile.
      expect((await call('POST', `/procedure/${mano}/riconcilia`)).statusCode).toBe(404);
    });

    it('refuses without a twin, and while an InfoCamere answer is on its way', async () => {
      const mano = (await call('POST', '/procedure', veronaAMano)).json().dettaglio.procedura.id;
      const senza = await call('POST', `/procedure/${mano}/riconcilia`);
      expect(senza.statusCode).toBe(409);
      expect(senza.json().error.key).toBe('errors.procedure.nessunaGemella');

      await pubblicaSuFallco('seedVerona9', VERONA_FALLCO);
      await testDb()
        .collection('procedure_relazioni')
        .doc(mano)
        .set({ in_corso: { at: new Date(), by: 'x' } });
      const occupata = await call('POST', `/procedure/${mano}/riconcilia`);
      expect(occupata.statusCode).toBe(409);
      expect(occupata.json().error.key).toBe('errors.procedure.relazioneInCorso');
      // A Fallco id is not a hand entry.
      expect((await call('POST', `/procedure/${BARI}/riconcilia`)).statusCode).toBe(400);
    });

    it('brings back a removed Fallco procedure entered by hand meanwhile', async () => {
      expect((await call('DELETE', `/procedure/${BARI}`)).statusCode).toBe(204);
      const mano = (
        await call('POST', '/procedure', {
          tipo: 'fallimento',
          tribunale: 'Bari',
          numero: '55',
          anno: '2023',
          nome: 'Bari a mano',
          codice_fiscale: '05412330728',
        })
      ).json().dettaglio.procedura.id as string;

      // Only administrators see the removed twin.
      const { cookie } = await utente();
      expect(
        (await call('GET', `/procedure/${mano}`, undefined, cookie)).json().dettaglio.gemella,
      ).toBeNull();
      expect((await call('GET', `/procedure/${mano}`)).json().dettaglio.gemella).toMatchObject({
        id: BARI,
        rimossa: true,
      });
      expect((await call('GET', '/procedure/rimosse')).json().procedure[0]).toMatchObject({
        id: BARI,
        gemella: mano,
      });

      const res = await call('POST', `/procedure/${mano}/riconcilia`);
      expect(res.statusCode).toBe(200);
      // Same code as Fallco's: no correction.
      expect(res.json().dettaglio.procedura).toMatchObject({
        id: BARI,
        codice_fiscale_corretto: false,
      });
      expect(await riga(BARI)).toBeDefined();
      expect(await riga(mano)).toBeUndefined();
      expect((await call('GET', '/procedure/rimosse')).json().procedure).toEqual([]);
    });
  });
});
