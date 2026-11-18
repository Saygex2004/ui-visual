import { describe, it, expect } from 'vitest';
import { verificaTokenGoogle } from './token.js';

const AUD = 'https://pvp-aste.web.app';

function con(risposta: Record<string, unknown>, status = 200) {
  const chiamate: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    chiamate.push({ url, init });
    return new Response(JSON.stringify(risposta), { status });
  }) as unknown as typeof fetch;
  return {
    verifica: verificaTokenGoogle({ audience: AUD, progetto: 'pvp-aste', fetchImpl }),
    chiamate,
  };
}

const valido = {
  iss: 'https://accounts.google.com',
  aud: AUD,
  email: 'firebase-adminsdk-x@pvp-aste.iam.gserviceaccount.com',
  email_verified: 'true',
  exp: String(Math.floor(Date.now() / 1000) + 600),
};

describe('verificaTokenGoogle', () => {
  it('accepts a service account of the project, for our audience; the token stays out of the URL', async () => {
    const { verifica, chiamate } = con(valido);
    expect(await verifica('tok')).toBe(valido.email);
    expect(chiamate[0]!.url).toBe('https://oauth2.googleapis.com/tokeninfo');
    expect(String(chiamate[0]!.init?.body)).toBe('id_token=tok');
  });

  it('refuses another audience, another project, a person, an expired token, a 400', async () => {
    expect(await con({ ...valido, aud: 'https://altro.example' }).verifica('t')).toBeNull();
    expect(
      await con({ ...valido, email: 'x@altro-progetto.iam.gserviceaccount.com' }).verifica('t'),
    ).toBeNull();
    expect(await con({ ...valido, email: 'mario@gmail.com' }).verifica('t')).toBeNull();
    expect(await con({ ...valido, email_verified: 'false' }).verifica('t')).toBeNull();
    expect(await con({ ...valido, exp: '1000' }).verifica('t')).toBeNull();
    expect(await con({ ...valido, iss: 'https://evil.example' }).verifica('t')).toBeNull();
    expect(await con({ error: 'invalid_token' }, 400).verifica('t')).toBeNull();
  });
});
