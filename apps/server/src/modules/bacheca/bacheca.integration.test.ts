// Integration — announcements and changelog over the emulator. The boundary:
// every signed-in account reads both lists (no view needed), only an admin
// writes, and what is stored is the SANITIZED text.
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

function doc(...paragrafi: string[]) {
  return {
    type: 'doc',
    content: paragrafi.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
  };
}

describe('bacheca (HTTP, over the emulator)', () => {
  let app: FastifyInstance;
  let cache: SnapshotCache | null;
  let adminCookie: string;

  beforeEach(async () => {
    await reseed();
    // Not one of the seeded collections: clear it or one test's entries leak
    // into the next.
    const rimasti = await testDb().collection('bacheca').get();
    await Promise.all(rimasti.docs.map((d) => d.ref.delete()));

    ({ app, cache } = await buildApp(loadConfig(TEST_ENV), testDb()));
    adminCookie = await loginAs(app, 'admin', 'AdminPass123!');
  }, 30_000);

  afterEach(async () => {
    cache?.stopPolling();
    await app.close();
  });

  /** A plain operator with NO views at all: the lists must still be readable. */
  async function utenteSenzaViste(): Promise<string> {
    const u = await usersRepo.getByUsername(testDb(), 'mrossi');
    await testDb().collection('users').doc(u!.id).update({ must_change_password: false });
    await usersRepo.setViste(testDb(), u!.id, []);
    return loginAs(app, 'mrossi', 'UserPass123!');
  }

  const crea = (tipo: string, body: unknown, cookie = adminCookie) =>
    app.inject({
      method: 'POST',
      url: `/api/bacheca/${tipo}`,
      headers: { cookie },
      payload: body as object,
    });

  const leggi = (tipo: string, cookie = adminCookie) =>
    app.inject({ method: 'GET', url: `/api/bacheca/${tipo}`, headers: { cookie } });

  it('an admin publishes; anyone signed in reads it, newest first, with the author', async () => {
    expect((await crea('annuncio', { titolo: 'Primo', testo: doc('uno') })).statusCode).toBe(201);
    expect((await crea('annuncio', { titolo: 'Secondo', testo: doc('due') })).statusCode).toBe(201);

    const res = await leggi('annuncio', await utenteSenzaViste());
    expect(res.statusCode).toBe(200);
    const voci = res.json().voci;
    expect(voci.map((v: { titolo: string }) => v.titolo)).toEqual(['Secondo', 'Primo']);
    expect(voci[0].autore).toBe('admin');
    expect(voci[0].tipo).toBe('annuncio');
  });

  it('keeps the two lists apart', async () => {
    await crea('annuncio', { titolo: 'Annuncio', testo: doc('a') });
    await crea('changelog', { titolo: 'Versione', testo: doc('c') });

    const changelog = (await leggi('changelog')).json().voci;
    expect(changelog.map((v: { titolo: string }) => v.titolo)).toEqual(['Versione']);
  });

  it('refuses a non-admin write', async () => {
    const cookie = await utenteSenzaViste();
    const res = await crea('annuncio', { titolo: 'No', testo: doc('x') }, cookie);
    expect(res.statusCode).toBe(403);
    expect((await leggi('annuncio')).json().voci).toEqual([]);
  });

  it('stores the sanitized text, never what was sent', async () => {
    const res = await crea('changelog', {
      titolo: 'Link',
      testo: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'clicca',
                marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
              },
            ],
          },
          { type: 'heading', content: [{ type: 'text', text: 'titolo vietato' }] },
        ],
      },
    });
    expect(res.statusCode).toBe(201);
    const testo = JSON.stringify(res.json().voce.testo);
    expect(testo).not.toContain('javascript:');
    expect(testo).not.toContain('heading');
  });

  it('stores the version label; blank or absent is null, too long is refused', async () => {
    const conVersione = await crea('changelog', {
      titolo: 'A',
      testo: doc('a'),
      versione: ' 1.13.0 ',
    });
    expect(conVersione.json().voce.versione).toBe('1.13.0');
    const vuota = await crea('changelog', { titolo: 'B', testo: doc('b'), versione: '' });
    expect(vuota.json().voce.versione).toBeNull();
    const assente = await crea('annuncio', { titolo: 'C', testo: doc('c') });
    expect(assente.json().voce.versione).toBeNull();
    const lunga = await crea('changelog', {
      titolo: 'D',
      testo: doc('d'),
      versione: 'x'.repeat(21),
    });
    expect(lunga.statusCode).toBe(400);
  });

  it('rejects an empty title and an unknown list', async () => {
    expect((await crea('annuncio', { titolo: '   ', testo: doc('x') })).statusCode).toBe(400);
    expect((await crea('novita', { titolo: 'x', testo: doc('x') })).statusCode).toBe(404);
  });

  it('edits and deletes, but only within the list the entry belongs to', async () => {
    const id = (await crea('annuncio', { titolo: 'Prima', testo: doc('x') })).json().voce.id;

    const sbagliata = await app.inject({
      method: 'PUT',
      url: `/api/bacheca/changelog/${id}`,
      headers: { cookie: adminCookie },
      payload: { titolo: 'Dopo', testo: doc('y') },
    });
    expect(sbagliata.statusCode).toBe(404);

    const modifica = await app.inject({
      method: 'PUT',
      url: `/api/bacheca/annuncio/${id}`,
      headers: { cookie: adminCookie },
      payload: { titolo: 'Dopo', testo: doc('y') },
    });
    expect(modifica.statusCode).toBe(200);
    expect(modifica.json().voce.titolo).toBe('Dopo');
    expect(modifica.json().voce.updated_at).not.toBeNull();

    const elimina = await app.inject({
      method: 'DELETE',
      url: `/api/bacheca/annuncio/${id}`,
      headers: { cookie: adminCookie },
    });
    expect(elimina.statusCode).toBe(204);
    expect((await leggi('annuncio')).json().voci).toEqual([]);

    const eventi = await testDb()
      .collection('admin_events')
      .where('type', '==', 'bacheca_changed')
      .get();
    expect(eventi.docs.map((d) => d.get('details.azione')).sort()).toEqual([
      'creata',
      'eliminata',
      'modificata',
    ]);
  });
});
