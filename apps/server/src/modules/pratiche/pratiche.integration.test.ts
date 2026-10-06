// Integration — pratiche module, HTTP layer (TESTING.md §3). Exercises the
// whole write path against the emulator: admin gating, create → list → patch
// → delete, and the shapes the schema is there to enforce (trimming to null,
// exact cents, valid stage, ISO dates). Fixture accounts: admin/AdminPass123! is an admin,
// mrossi/UserPass123! is not (seed/fixtures/users.json).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../../config.js';
import { buildApp } from '../../app.js';
import type { SnapshotCache } from '../../cache/index.js';
import { reseed, testDb } from '../../testSupport/emulator.js';
import { usersRepo } from '../../repositories/index.js';
import type { Vista } from '@pvp/shared';
import { loginAs } from '../../testSupport/auth.js';

const TEST_ENV = {
  PVPDASH_FIRESTORE_PROJECT_ID: 'demo-pvp-dashboard',
  PVPDASH_SESSION_SECRET: 'x'.repeat(32),
  PVPDASH_ENV: 'production',
  PVPDASH_LOG_LEVEL: 'silent',
  PVPDASH_META_POLL_SECONDS: '3600',
  PVPDASH_SESSION_TTL_DAYS: '30',
  PVPDASH_SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x',
  PVPDASH_SLACK_MENTION_ID: 'U01234ABC',
} satisfies NodeJS.ProcessEnv;

const NUOVA = {
  ndg: ['900123'],
  numero_pratica: '163354',
  portafoglio: 'Augusto',
  stato: 'spedito',
  n_scatole: '3, 7',
  note: 'Rinnovo ipoteca',
  ordinato_da: null,
  data_richiesta: '2026-08-20',
  data_spedizione: '2026-08-21',
  data_consegna_prevista: '2026-08-25',
  data_consegna_effettiva: null,
  costo_spedizione_cent: 1250,
};

describe('pratiche module (HTTP, over the emulator)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let adminCookie: string;

  beforeEach(async () => {
    await reseed();
    // `reseed` non conosce la coda `mail`: senza pulizia, i documenti lasciati
    // da un test verrebbero contati da quello dopo.
    const coda = await testDb().collection('mail').get();
    await Promise.all(coda.docs.map((d) => d.ref.delete()));
    const risposte = await testDb().collection('pratiche_risposte').get();
    await Promise.all(risposte.docs.map((d) => d.ref.delete()));
    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb()));
    adminCookie = await loginAs(app, 'admin', 'AdminPass123!');
  }, 30_000);

  afterEach(async () => {
    cache?.stopPolling();
    await app.close();
  });

  // `await`ed inside rather than returned raw: app.inject() hands back a
  // chainable that is also a promise, and returning it un-awaited types as
  // the chain (no .statusCode) even though it resolves fine at runtime.
  async function create(body: object, cookie = adminCookie) {
    return await app.inject({
      method: 'POST',
      url: '/api/pratiche',
      headers: { cookie },
      payload: body,
    });
  }

  /** The fixture's `mrossi` carries must_change_password: true, and the auth
   *  plugin refuses every route with 403 before any permission is consulted.
   *  A test that skips this proves the password gate, not the one it claims —
   *  which is exactly how the first version of the "refuses a non-admin" case
   *  passed while asserting nothing about views. */
  async function utenteNormale(viste: Vista[] = []): Promise<string> {
    const u = await usersRepo.getByUsername(testDb(), 'mrossi');
    await testDb().collection('users').doc(u!.id).update({ must_change_password: false });
    await usersRepo.setViste(testDb(), u!.id, viste);
    return loginAs(app, 'mrossi', 'UserPass123!');
  }

  async function list(cookie = adminCookie) {
    return await app.inject({ method: 'GET', url: '/api/pratiche', headers: { cookie } });
  }

  it('opens every route to a normal account once the view is granted', async () => {
    // The point of assignable views: a grant has to actually mean something.
    // Enforced here, at the API — the client hiding a card is presentation.
    const userCookie = await utenteNormale(['pratiche']);
    expect((await list(userCookie)).statusCode).toBe(200);
    expect((await create({ ...NUOVA, ndg: ['DA-UTENTE'] }, userCookie)).statusCode).toBe(201);
  });

  it('refuses every route to an account without the view, reads included', async () => {
    // The register names who ordered each file; a read is not harmless here.
    // Granted a DIFFERENT view, so a pass here could only come from the
    // permission check itself — not from the account being unprivileged.
    const userCookie = await utenteNormale(['immobili']);
    expect((await list(userCookie)).statusCode).toBe(403);
    expect((await create(NUOVA, userCookie)).statusCode).toBe(403);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/api/pratiche/whatever',
          headers: { cookie: userCookie },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('refuses an anonymous caller', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/pratiche' })).statusCode).toBe(401);
  });

  it('creates, then returns the pratica in the list with its bookkeeping filled in', async () => {
    const created = await create(NUOVA);
    expect(created.statusCode).toBe(201);
    const pratica = created.json().pratica;
    expect(pratica.id).toBeTruthy();
    expect(pratica.ndg).toEqual(['900123']);
    // created_at is resolved server-side; a sentinel leaking through here is
    // exactly what reading the document back after the write prevents.
    expect(typeof pratica.created_at).toBe('string');
    expect(Number.isNaN(Date.parse(pratica.created_at))).toBe(false);
    expect(pratica.created_by).toBeTruthy();
    expect(pratica.updated_at).toBeNull();

    const listed = await list();
    expect(listed.statusCode).toBe(200);
    const body = listed.json();
    expect(body.pratiche.map((p: { id: string }) => p.id)).toContain(pratica.id);
    // Accounts ship alongside so `ordinato_da` renders as a person and the
    // form knows who can be mentioned — and carry nothing else about the
    // account, the Slack id included.
    expect(body.utenti.length).toBeGreaterThan(0);
    expect(Object.keys(body.utenti[0]).sort()).toEqual(['id', 'taggabile', 'username']);
  });

  it('stores a blank optional field as null, not as an empty string', async () => {
    // Otherwise "no portfolio" and "portfolio typed then cleared" become
    // indistinguishable in every later filter and export.
    const res = await create({ ...NUOVA, portafoglio: '   ', note: '' });
    expect(res.statusCode).toBe(201);
    expect(res.json().pratica.portafoglio).toBeNull();
    expect(res.json().pratica.note).toBeNull();
  });

  it('keeps the shipping cost as an exact integer number of cents', async () => {
    const p = (await create({ ...NUOVA, costo_spedizione_cent: 17700 })).json().pratica;
    expect(p.costo_spedizione_cent).toBe(17700);
  });

  it('keeps the tracking dates and the stage as sent', async () => {
    const p = (await create(NUOVA)).json().pratica;
    expect(p.stato).toBe('spedito');
    expect(p.data_spedizione).toBe('2026-08-21');
    expect(p.data_consegna_prevista).toBe('2026-08-25');
    expect(p.data_consegna_effettiva).toBeNull();
  });

  it('defaults a new pratica to `richiesto` when no stage is given', async () => {
    // A record exists because someone asked for the file; that IS the state.
    const body = { ...NUOVA } as Record<string, unknown>;
    delete body.stato;
    expect((await create(body)).json().pratica.stato).toBe('richiesto');
  });

  it('rejects a missing NDG, an unknown stage, a negative cost and a bad date', async () => {
    expect((await create({ ...NUOVA, ndg: ['  '] })).statusCode).toBe(400);
    expect((await create({ ...NUOVA, stato: 'smarrito' })).statusCode).toBe(400);
    expect((await create({ ...NUOVA, costo_spedizione_cent: -1 })).statusCode).toBe(400);
    // Cents, not euros: a fractional cent is not a thing.
    expect((await create({ ...NUOVA, costo_spedizione_cent: 12.5 })).statusCode).toBe(400);
    expect((await create({ ...NUOVA, data_spedizione: '21/08/2026' })).statusCode).toBe(400);
  });

  it('patches only the fields sent, and records who changed it', async () => {
    const id = (await create(NUOVA)).json().pratica.id;
    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/pratiche/${id}`,
      headers: { cookie: adminCookie },
      payload: { stato: 'consegnato', data_consegna_effettiva: '2026-08-24' },
    });
    expect(patched.statusCode).toBe(200);
    const p = patched.json().pratica;
    expect(p.stato).toBe('consegnato');
    expect(p.data_consegna_effettiva).toBe('2026-08-24');
    expect(p.data_spedizione).toBe('2026-08-21'); // untouched by a partial patch
    expect(p.ndg).toEqual(['900123']); // untouched by a partial patch
    expect(p.updated_at).not.toBeNull();
    expect(p.updated_by).toBeTruthy();
  });

  it('answers 404 for a patch or delete on an id that does not exist', async () => {
    // Not a silent upsert: Firestore's own delete succeeds on a missing doc,
    // and `set` would resurrect one.
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/api/pratiche/non-esiste',
          headers: { cookie: adminCookie },
          payload: { stato: 'consegnato' },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/api/pratiche/non-esiste',
          headers: { cookie: adminCookie },
        })
      ).statusCode,
    ).toBe(404);
  });

  it('notifies Slack on creation and on a stage change, but not otherwise', async () => {
    // The wiring, not the message: a patch that leaves `stato` alone must stay
    // silent, or every edited note would ping someone.
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const id = (await create(NUOVA)).json().pratica.id;
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(JSON.parse(fetchSpy.mock.calls[0]![1].body).text).toContain('<@U01234ABC>');

      await app.inject({
        method: 'PATCH',
        url: `/api/pratiche/${id}`,
        headers: { cookie: adminCookie },
        payload: { note: 'solo una nota' },
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1); // unchanged: no transition

      await app.inject({
        method: 'PATCH',
        url: `/api/pratiche/${id}`,
        headers: { cookie: adminCookie },
        payload: { stato: 'consegnato' },
      });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(JSON.parse(fetchSpy.mock.calls[1]![1].body).text).toContain('Consegnato');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('stays silent on Slack when the switch is off, at creation and on a stage change', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const res = await create({ ...NUOVA, invia_slack: false });
      expect(res.statusCode).toBe(201);
      expect(fetchSpy).not.toHaveBeenCalled();
      const id = res.json().pratica.id;

      await app.inject({
        method: 'PATCH',
        url: `/api/pratiche/${id}`,
        headers: { cookie: adminCookie },
        payload: { stato: 'consegnato', invia_slack: false },
      });
      expect(fetchSpy).not.toHaveBeenCalled();

      // The switch belongs to the request: the stored pratica knows nothing of it.
      const salvata = (await testDb().collection('pratiche').doc(id).get()).data()!;
      expect(salvata).not.toHaveProperty('invia_slack');
      expect(salvata).not.toHaveProperty('invia_email');
      expect(salvata.stato).toBe('consegnato');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('waits for the notification before answering — Cloud Run kills what it does not wait for', async () => {
    // The regression this pins: with `void notify(...)` the response returned
    // first, Cloud Run throttled the container's CPU, and the in-flight fetch
    // was cut off. Some notifications arrived, most did not, and nothing was
    // logged because the request never got far enough to fail.
    //
    // Asserting "fetch was called" would NOT catch that — it is called either
    // way. So: hold the fetch open and prove the HTTP response is still
    // pending, which is only true if the handler awaits it.
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => {
        await gate;
        return { ok: true, status: 200 };
      }),
    );
    try {
      let risposto = false;
      const inFlight = create(NUOVA).then((r) => {
        risposto = true;
        return r;
      });
      // A generous wait, not one tick: app.inject() takes several turns of the
      // loop to settle, so a single setImmediate leaves `risposto` false even
      // in the broken version — the first draft of this test passed against
      // the very bug it was meant to pin.
      await new Promise((r) => setTimeout(r, 100));
      expect(risposto).toBe(false); // still waiting on Slack

      release();
      expect((await inFlight).statusCode).toBe(201);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('still creates the pratica when Slack is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    try {
      const res = await create({ ...NUOVA, ndg: ['SENZA-SLACK'] });
      expect(res.statusCode).toBe(201);
      expect(res.json().pratica.ndg).toEqual(['SENZA-SLACK']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('deletes, and the pratica stops being listed', async () => {
    const id = (await create(NUOVA)).json().pratica.id;
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/pratiche/${id}`,
      headers: { cookie: adminCookie },
    });
    expect(deleted.statusCode).toBe(204);
    const ids = (await list()).json().pratiche.map((p: { id: string }) => p.id);
    expect(ids).not.toContain(id);
  });

  // ── Chi viene taggato in Slack ──
  describe('la persona da menzionare', () => {
    it("uses the chosen account's Slack id instead of the installation default", async () => {
      const mrossi = await usersRepo.getByUsername(testDb(), 'mrossi');
      await usersRepo.setSlackId(testDb(), mrossi!.id, 'U99999ZZZ');

      const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      vi.stubGlobal('fetch', fetchSpy);
      try {
        await create({ ...NUOVA, slack_tag_user_ids: [mrossi!.id] });
        const testo = JSON.parse(fetchSpy.mock.calls[0]![1].body).text;
        expect(testo).toContain('<@U99999ZZZ>');
        expect(testo).not.toContain('<@U01234ABC>');
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('mentions several people at once, each with its own token', async () => {
      const mrossi = await usersRepo.getByUsername(testDb(), 'mrossi');
      const admin = await usersRepo.getByUsername(testDb(), 'admin');
      await usersRepo.setSlackId(testDb(), mrossi!.id, 'U99999ZZZ');
      await usersRepo.setSlackId(testDb(), admin!.id, 'U88888YYY');

      const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      vi.stubGlobal('fetch', fetchSpy);
      try {
        await create({ ...NUOVA, slack_tag_user_ids: [mrossi!.id, admin!.id] });
        const testo = JSON.parse(fetchSpy.mock.calls[0]![1].body).text;
        // Two tokens, not one joined string: Slack notifies per mention.
        expect(testo).toContain('<@U99999ZZZ> <@U88888YYY>');
        expect(testo).not.toContain('<@U01234ABC>');
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('keeps the mentionable ones when only some of the chosen have an id', async () => {
      const mrossi = await usersRepo.getByUsername(testDb(), 'mrossi');
      const admin = await usersRepo.getByUsername(testDb(), 'admin');
      await usersRepo.setSlackId(testDb(), mrossi!.id, 'U99999ZZZ');

      const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      vi.stubGlobal('fetch', fetchSpy);
      try {
        await create({ ...NUOVA, slack_tag_user_ids: [mrossi!.id, admin!.id] });
        const testo = JSON.parse(fetchSpy.mock.calls[0]![1].body).text;
        expect(testo).toContain('<@U99999ZZZ>');
        // Not silently swapped for the installation default: the person who
        // CAN be reached still is.
        expect(testo).not.toContain('<@U01234ABC>');
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('falls back to the default when the chosen account has no Slack id', async () => {
      // Chosen but unmentionable: better the installation-wide person than a
      // message that silently names nobody.
      const mrossi = await usersRepo.getByUsername(testDb(), 'mrossi');
      const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      vi.stubGlobal('fetch', fetchSpy);
      try {
        await create({ ...NUOVA, slack_tag_user_ids: [mrossi!.id] });
        expect(JSON.parse(fetchSpy.mock.calls[0]![1].body).text).toContain('<@U01234ABC>');
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('the list never exposes the Slack ids themselves, only who is mentionable', async () => {
      const mrossi = await usersRepo.getByUsername(testDb(), 'mrossi');
      await usersRepo.setSlackId(testDb(), mrossi!.id, 'U99999ZZZ');

      const res = await app.inject({
        method: 'GET',
        url: '/api/pratiche',
        headers: { cookie: adminCookie },
      });
      const utenti = res.json().utenti as { username: string; taggabile: boolean }[];
      expect(utenti.find((u) => u.username === 'mrossi')?.taggabile).toBe(true);
      expect(utenti.find((u) => u.username === 'admin')?.taggabile).toBe(false);
      // The identifier on the external service is not the form's business.
      expect(JSON.stringify(utenti)).not.toContain('U99999ZZZ');
    });
  });

  // ── La richiesta all'archivio, accodata alla creazione ──
  describe('richiesta fascicolo per email', () => {
    async function conDestinatario() {
      return buildApp(
        loadConfig({
          ...TEST_ENV,
          PVPDASH_EMAIL_TO: 'oleksandr@duepuntozero.net',
          PVPDASH_EMAIL_CC: 'alessia@duepuntozero.net',
          PVPDASH_EMAIL_REPLY_TO: 'testoleposta@gmail.com',
        }),
        testDb(),
      );
    }

    it("non accoda niente quando il destinatario non e' configurato", async () => {
      // L'intera suite gira senza destinatario: assenza significa "spento",
      // non errore, e il registro deve funzionare esattamente come prima.
      const prima = (await testDb().collection('mail').get()).size;
      expect((await create({ ...NUOVA, ndg: ['SENZA-MAIL'] })).statusCode).toBe(201);
      expect((await testDb().collection('mail').get()).size).toBe(prima);
    });

    it('accoda una richiesta con destinatario, copia e testo', async () => {
      const { app: conMail, cache: c } = await conDestinatario();
      try {
        const cookie = await loginAs(conMail, 'admin', 'AdminPass123!');
        const res = await conMail.inject({
          method: 'POST',
          url: '/api/pratiche',
          headers: { cookie },
          payload: {
            ...NUOVA,
            ndg: ['1439529'],
            intestatario: 'IMPRESA ZANELLATI SRL',
            portafoglio: 'Diocleziano',
          },
        });
        expect(res.statusCode).toBe(201);

        const coda = await testDb()
          .collection('mail')
          .where('pratica_id', '==', res.json().pratica.id)
          .get();
        expect(coda.size).toBe(1);
        const doc = coda.docs[0]!.data();
        expect(doc.to).toEqual(['oleksandr@duepuntozero.net']);
        expect(doc.cc).toEqual(['alessia@duepuntozero.net']);
        // Il Reply-To e' quello che rende la mail rispondibile: il mittente
        // viene riscritto da Brevo finche' il dominio non e' autenticato, e
        // una risposta a quell'indirizzo non arriverebbe a nessuno.
        // Porta il CODICE della pratica nell'indirizzo: e' cosi' che una
        // risposta torna alla pratica giusta senza indovinare dall'oggetto.
        // Non l'id: quello ha maiuscole, che gli indirizzi perdono.
        expect(doc.replyTo).toBe(`testoleposta+${res.json().pratica.reply_key}@gmail.com`);
        expect(doc.message.subject).toContain('IMPRESA ZANELLATI SRL');
        expect(doc.message.text).toContain('Intestatario: IMPRESA ZANELLATI SRL');
        expect(doc.message.text).toContain(
          'Riferimento operazione: Cessione Diocleziano / DPZ NPL',
        );
      } finally {
        c?.stopPolling();
        await conMail.close();
      }
    }, 30_000);

    it('con la casella tolta non accoda la richiesta (ma Slack resta)', async () => {
      const { app: conMail, cache: c } = await conDestinatario();
      const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      vi.stubGlobal('fetch', fetchSpy);
      try {
        const cookie = await loginAs(conMail, 'admin', 'AdminPass123!');
        const res = await conMail.inject({
          method: 'POST',
          url: '/api/pratiche',
          headers: { cookie },
          payload: { ...NUOVA, ndg: ['SENZA-RICHIESTA'], invia_email: false },
        });
        expect(res.statusCode).toBe(201);
        const coda = await testDb()
          .collection('mail')
          .where('pratica_id', '==', res.json().pratica.id)
          .get();
        expect(coda.size).toBe(0);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
      } finally {
        vi.unstubAllGlobals();
        c?.stopPolling();
        await conMail.close();
      }
    }, 30_000);

    it('un cambio di stato NON accoda una seconda richiesta', async () => {
      // Solo alla creazione: i passaggi di stato restano su Slack.
      const { app: conMail, cache: c } = await conDestinatario();
      try {
        const cookie = await loginAs(conMail, 'admin', 'AdminPass123!');
        const creata = await conMail.inject({
          method: 'POST',
          url: '/api/pratiche',
          headers: { cookie },
          payload: { ...NUOVA, ndg: ['SOLO-CREAZIONE'] },
        });
        const id = creata.json().pratica.id;
        await conMail.inject({
          method: 'PATCH',
          url: `/api/pratiche/${id}`,
          headers: { cookie },
          payload: { stato: 'spedito' },
        });
        const coda = await testDb().collection('mail').where('pratica_id', '==', id).get();
        expect(coda.size).toBe(1);
      } finally {
        c?.stopPolling();
        await conMail.close();
      }
    }, 30_000);
  });

  // ── Ricezione delle risposte dalla casella ──
  describe('risposte alla richiesta', () => {
    const SEGRETO = 'z'.repeat(32);

    async function conRicezione() {
      return buildApp(loadConfig({ ...TEST_ENV, PVPDASH_INBOUND_SECRET: SEGRETO }), testDb());
    }

    function risposta(replyKey: string, over: Record<string, unknown> = {}) {
      return {
        reply_key: replyKey,
        da: 'Eugenia Rossi <eugenia@archivio.test>',
        oggetto: 'Re: Richiesta fascicolo cartaceo',
        testo: 'Ricevuto, spediamo domani.',
        ricevuta_il: '2026-09-09T15:00:00.000Z',
        message_id: '<abc@archivio.test>',
        ...over,
      };
    }

    it("l'endpoint non esiste finche' non e' configurato un segreto", async () => {
      // Una rotta pubblica che accetta scritture non deve stare in piedi
      // senza protezione: meglio 404 che una porta aperta.
      const res = await app.inject({
        method: 'POST',
        url: '/api/pratiche/inbound',
        payload: risposta('qualsiasi'),
      });
      expect(res.statusCode).toBe(404);
    });

    it('rifiuta senza segreto, con segreto sbagliato, e accetta con quello giusto', async () => {
      const { app: conIn, cache: c } = await conRicezione();
      try {
        const cookie = await loginAs(conIn, 'admin', 'AdminPass123!');
        const creata = await conIn.inject({
          method: 'POST',
          url: '/api/pratiche',
          headers: { cookie },
          payload: { ...NUOVA, ndg: ['CON-RISPOSTA'] },
        });
        const chiave = creata.json().pratica.reply_key as string;
        expect(chiave).toMatch(/^[0-9a-f]{16}$/); // minuscolo: gli indirizzi lo normalizzano
        const id = creata.json().pratica.id;

        const senza = await conIn.inject({
          method: 'POST',
          url: '/api/pratiche/inbound',
          payload: risposta(chiave),
        });
        expect(senza.statusCode).toBe(401);

        const sbagliato = await conIn.inject({
          method: 'POST',
          url: '/api/pratiche/inbound',
          headers: { 'x-inbound-secret': 'y'.repeat(32) },
          payload: risposta(chiave),
        });
        expect(sbagliato.statusCode).toBe(401);

        const giusto = await conIn.inject({
          method: 'POST',
          url: '/api/pratiche/inbound',
          headers: { 'x-inbound-secret': SEGRETO },
          payload: risposta(chiave),
        });
        expect(giusto.statusCode).toBe(201);

        // …e la risposta si legge dalla pratica.
        const lette = await conIn.inject({
          method: 'GET',
          url: `/api/pratiche/${id}/risposte`,
          headers: { cookie },
        });
        expect(lette.json().risposte).toHaveLength(1);
        expect(lette.json().risposte[0].testo).toBe('Ricevuto, spediamo domani.');
      } finally {
        c?.stopPolling();
        await conIn.close();
      }
    }, 30_000);

    it('accetta il codice comunque sia stato normalizzato lungo il percorso', async () => {
      // Misurato in produzione: un indirizzo `+gTUD6…` viene consegnato come
      // `+gtud6…`. La ricerca deve reggere entrambe le forme.
      const { app: conIn, cache: c } = await conRicezione();
      try {
        const cookie = await loginAs(conIn, 'admin', 'AdminPass123!');
        const creata = await conIn.inject({
          method: 'POST',
          url: '/api/pratiche',
          headers: { cookie },
          payload: { ...NUOVA, ndg: ['MAIUSCOLE'] },
        });
        const chiave = creata.json().pratica.reply_key as string;
        const res = await conIn.inject({
          method: 'POST',
          url: '/api/pratiche/inbound',
          headers: { 'x-inbound-secret': SEGRETO },
          payload: risposta(chiave.toUpperCase()),
        });
        expect(res.statusCode).toBe(201);
      } finally {
        c?.stopPolling();
        await conIn.close();
      }
    }, 30_000);

    it('lo stesso messaggio due volte non compare due volte', async () => {
      // Lo script puo' ripassare sullo stesso messaggio: a un riavvio, o se
      // una chiamata va a vuoto dopo essere stata elaborata.
      const { app: conIn, cache: c } = await conRicezione();
      try {
        const cookie = await loginAs(conIn, 'admin', 'AdminPass123!');
        const creata = await conIn.inject({
          method: 'POST',
          url: '/api/pratiche',
          headers: { cookie },
          payload: { ...NUOVA, ndg: ['DOPPIONE'] },
        });
        const chiave = creata.json().pratica.reply_key as string;
        const id = creata.json().pratica.id;
        const invia = () =>
          conIn.inject({
            method: 'POST',
            url: '/api/pratiche/inbound',
            headers: { 'x-inbound-secret': SEGRETO },
            payload: risposta(chiave, { message_id: '<stesso@archivio.test>' }),
          });
        expect((await invia()).statusCode).toBe(201);
        expect((await invia()).statusCode).toBe(200); // gia' nota

        const lette = await conIn.inject({
          method: 'GET',
          url: `/api/pratiche/${id}/risposte`,
          headers: { cookie },
        });
        expect(lette.json().risposte).toHaveLength(1);
      } finally {
        c?.stopPolling();
        await conIn.close();
      }
    }, 30_000);

    it('rifiuta una risposta per un codice che non appartiene a nessuna pratica', async () => {
      // Altrimenti creerebbe righe che non compaiono da nessuna parte, e
      // nessuno se ne accorgerebbe.
      const { app: conIn, cache: c } = await conRicezione();
      try {
        const res = await conIn.inject({
          method: 'POST',
          url: '/api/pratiche/inbound',
          headers: { 'x-inbound-secret': SEGRETO },
          payload: risposta('00000000deadbeef'),
        });
        expect(res.statusCode).toBe(404);
      } finally {
        c?.stopPolling();
        await conIn.close();
      }
    }, 30_000);
  });
});
