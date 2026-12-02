import { describe, it, expect } from 'vitest';
import {
  dataRoma,
  finestraSettimana,
  invioPrevisto,
  oraRoma,
  periodoCoperto,
  settimanaChiusa,
  settimanaInCorso,
  spostaGiorni,
} from './settimana.js';

describe('settimana', () => {
  it('Friday to Thursday: from Friday on, the week that ended yesterday', () => {
    // Thursday 3 December 2026, late evening in Italy: the week is not over.
    expect(settimanaChiusa(new Date('2026-12-03T22:59:00Z'))).toEqual({
      dal: '2026-11-20',
      al: '2026-11-26',
    });
    // Friday 4 December, 00:00 in Italy (23:00 UTC the day before).
    const venerdi = { dal: '2026-11-27', al: '2026-12-03' };
    expect(settimanaChiusa(new Date('2026-12-03T23:00:00Z'))).toEqual(venerdi);
    // ...and it stays that week up to the next Thursday.
    expect(settimanaChiusa(new Date('2026-12-07T08:00:00Z'))).toEqual(venerdi);
    expect(settimanaChiusa(new Date('2026-12-10T22:00:00Z'))).toEqual(venerdi);
  });

  it('the window is Italian midnight to midnight, the send Monday 09:00 in Italy', () => {
    const s = { dal: '2026-11-27', al: '2026-12-03' };
    expect(finestraSettimana(s)).toEqual({
      da: new Date('2026-11-26T23:00:00Z'),
      a: new Date('2026-12-03T23:00:00Z'),
    });
    expect(invioPrevisto(s)).toEqual(new Date('2026-12-07T08:00:00Z'));
  });

  it('summer time and the clock changes', () => {
    expect(oraRoma('2026-07-10', 9)).toEqual(new Date('2026-07-10T07:00:00Z'));
    // 25 October 2026: back to winter time at 03:00.
    expect(oraRoma('2026-10-25')).toEqual(new Date('2026-10-24T22:00:00Z'));
    expect(oraRoma('2026-10-26')).toEqual(new Date('2026-10-25T23:00:00Z'));
    // 29 March 2026: to summer time at 02:00.
    expect(oraRoma('2026-03-29', 9)).toEqual(new Date('2026-03-29T07:00:00Z'));
    expect(dataRoma(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    expect(spostaGiorni('2026-12-30', 4)).toBe('2027-01-03');
  });

  it('the week still running, and what a message frozen early covers', () => {
    // Wednesday 2 December 2026.
    const mercoledi = new Date('2026-12-02T11:00:00Z');
    const s = settimanaInCorso(mercoledi);
    expect(s).toEqual({ dal: '2026-11-27', al: '2026-12-03' });
    expect(periodoCoperto(s, mercoledi)).toEqual({ dal: '2026-11-27', al: '2026-12-02' });
    expect(periodoCoperto(s, new Date('2026-12-05T10:00:00Z'))).toEqual(s);
    // On Friday the running week starts that day.
    expect(settimanaInCorso(new Date('2026-12-04T09:00:00Z'))).toEqual({
      dal: '2026-12-04',
      al: '2026-12-10',
    });
  });
});
