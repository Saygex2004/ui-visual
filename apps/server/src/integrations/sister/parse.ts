// What our visura-api fork returns (its README, "Ricerca per soggetto"),
// read leniently: every field may be missing or null, numbers may come as
// text. The output is the shared shape the dashboard stores.
import { z } from 'zod';
import {
  importoEuro,
  quotaDaTitolarita,
  type ImmobileSister,
  type NominativoSister,
  type ProvinciaNazionale,
  type TipoCatasto,
} from '@pvp/shared';

const testo = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => {
    const s = v === null || v === undefined ? '' : String(v).trim();
    return s === '' ? null : s;
  });

const intero = z
  .union([z.number(), z.string()])
  .nullish()
  .transform((v) => {
    const n = typeof v === 'number' ? v : Number.parseInt(String(v ?? '').replace(/\D/g, ''), 10);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
  });

const SoggettoSchema = z.object({
  cognome: testo,
  nome: testo,
  data_nascita: testo,
  luogo_nascita: testo,
});

const ProvinciaSchema = z.object({
  provincia: testo,
  denominazione: testo,
  fabbricati: intero,
  terreni: intero,
});

export const NazionaleSchema = z.object({
  soggetti: z.array(SoggettoSchema).nullish(),
  province: z.array(ProvinciaSchema).nullish(),
});

const ImmobileSchema = z.object({
  comune: testo,
  codice_comune: testo,
  sezione: testo,
  foglio: testo,
  particella: testo,
  subalterno: testo,
  categoria: testo,
  classe: testo,
  consistenza: testo,
  superficie: testo,
  rendita: testo,
  reddito_dominicale: testo,
  reddito_agrario: testo,
  indirizzo: testo,
  partita: testo,
  titolarita: testo,
});

export const ImmobiliSchema = z.object({ immobili: z.array(ImmobileSchema).nullish() });

export interface RisultatoNazionale {
  nominativo: NominativoSister | null;
  province: ProvinciaNazionale[];
}

/** Null when the payload is not what the fork sends. */
export function leggiNazionale(data: unknown): RisultatoNazionale | null {
  const p = NazionaleSchema.safeParse(data ?? {});
  if (!p.success) return null;
  const soggetto = p.data.soggetti?.[0] ?? null;
  const province = new Map<string, ProvinciaNazionale>();
  for (const r of p.data.province ?? []) {
    const sigla = (r.provincia ?? '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(sigla) || r.fabbricati + r.terreni === 0) continue;
    // The same province can come once per municipality: add them up.
    const prima = province.get(sigla);
    province.set(sigla, {
      provincia: sigla,
      denominazione: prima?.denominazione ?? r.denominazione,
      fabbricati: (prima?.fabbricati ?? 0) + r.fabbricati,
      terreni: (prima?.terreni ?? 0) + r.terreni,
    });
  }
  return {
    nominativo: soggetto && (soggetto.cognome || soggetto.nome) ? soggetto : null,
    province: [...province.values()],
  };
}

/** Null when the payload is not what the fork sends. */
export function leggiImmobili(data: unknown, tipo: TipoCatasto): ImmobileSister[] | null {
  const p = ImmobiliSchema.safeParse(data ?? {});
  if (!p.success) return null;
  return (p.data.immobili ?? []).map((r) => ({
    tipo_catasto: tipo,
    ...r,
    subalterno: tipo === 'F' ? r.subalterno : null,
    rendita_euro: tipo === 'F' ? importoEuro(r.rendita) : null,
    quota: quotaDaTitolarita(r.titolarita),
  }));
}
