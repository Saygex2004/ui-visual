// Smoke test for the shared Valutazione control (UI §5). The collaborative
// poll path (two users, real server) is covered by
// e2e/ratings-collaboration.spec.ts — this only proves the three
// interactions this component itself owns: setting, clearing via the active
// option, and disabling while a mutation is pending. `./api.js` is mocked so
// no real network call happens.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { RatingValue } from '@pvp/shared';
import '../../i18n/index.js';
import { RatingControl } from './RatingControl.js';
import * as ratingsApi from './api.js';

vi.mock('./api.js', () => ({
  fetchRatingsDelta: vi.fn(),
  setRating: vi.fn(),
  clearRating: vi.fn(),
}));

const ratingFixture = {
  value: 'ottimo_affare' as const,
  set_by: 'user-1',
  set_at: '2026-07-02T09:00:00.000Z',
};

function renderControl(value: RatingValue | null, altriLottiProcedura?: readonly string[]) {
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <RatingControl listingId="1001" value={value} altriLottiProcedura={altriLottiProcedura} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(ratingsApi.setRating)
    .mockReset()
    .mockResolvedValue({ rating: ratingFixture, listing_ids: ['1001'] });
  vi.mocked(ratingsApi.clearRating).mockReset().mockResolvedValue(undefined);
});

// Phase 13 (Claude Design reference) removed the FASE 10.5 emoji prefixes
// from rating copy (dashboard:rating.value.*) — the accessible names
// changed deliberately, not a bug; these are the exact labels again.
const OTTIMO_AFFARE = 'Ottimo affare';
const DA_VERIFICARE = 'Da verificare';
const DA_EVITARE = 'Da evitare';

describe('RatingControl', () => {
  it('marks the active option as pressed and leaves the others unpressed', () => {
    renderControl('da_verificare');
    expect(screen.getByRole('button', { name: OTTIMO_AFFARE }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(screen.getByRole('button', { name: DA_VERIFICARE }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('button', { name: DA_EVITARE }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('clicking an inactive option sets that rating', async () => {
    renderControl(null);
    fireEvent.click(screen.getByRole('button', { name: OTTIMO_AFFARE }));
    await waitFor(() => {
      expect(ratingsApi.setRating).toHaveBeenCalledWith('1001', 'ottimo_affare', false);
    });
    expect(ratingsApi.clearRating).not.toHaveBeenCalled();
  });

  it('clicking the active option clears the rating', async () => {
    renderControl('ottimo_affare');
    fireEvent.click(screen.getByRole('button', { name: OTTIMO_AFFARE }));
    await waitFor(() => {
      expect(ratingsApi.clearRating).toHaveBeenCalledWith('1001', false);
    });
    expect(ratingsApi.setRating).not.toHaveBeenCalled();
  });

  it('disables every option while a mutation is pending', async () => {
    vi.mocked(ratingsApi.setRating).mockReturnValue(new Promise(() => {}));
    renderControl(null);
    fireEvent.click(screen.getByRole('button', { name: OTTIMO_AFFARE }));
    for (const name of [OTTIMO_AFFARE, DA_VERIFICARE, DA_EVITARE]) {
      await waitFor(() => {
        expect(screen.getByRole('button', { name }).hasAttribute('disabled')).toBe(true);
      });
    }
  });
});

describe('valutare tutta la procedura', () => {
  const CASELLA = /Applica a tutti i 3 immobili di questa procedura/;
  const ALTRI = ['1002', '1003'];

  it('non offre la casella quando il lotto è solo', () => {
    renderControl(null);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('offre la casella contando ANCHE il lotto aperto', () => {
    // Due fratelli piu' se stesso fanno tre: l'etichetta dice quanti immobili
    // verranno valutati, non quanti altri.
    renderControl(null, ALTRI);
    expect(screen.getByLabelText(CASELLA)).toBeTruthy();
  });

  it('parte sempre spenta: un clic vale solo per il lotto aperto', async () => {
    renderControl(null, ALTRI);
    fireEvent.click(screen.getByRole('button', { name: OTTIMO_AFFARE }));
    await waitFor(() =>
      expect(ratingsApi.setRating).toHaveBeenCalledWith('1001', 'ottimo_affare', false),
    );
  });

  it('spuntata, estende la valutazione alla procedura', async () => {
    renderControl(null, ALTRI);
    fireEvent.click(screen.getByLabelText(CASELLA));
    fireEvent.click(screen.getByRole('button', { name: DA_EVITARE }));
    await waitFor(() =>
      expect(ratingsApi.setRating).toHaveBeenCalledWith('1001', 'da_evitare', true),
    );
  });

  it('vale anche per la rimozione', async () => {
    // Chi ha valutato per sbaglio un'intera procedura deve poter tornare
    // indietro con lo stesso gesto, non lotto per lotto.
    renderControl('da_evitare', ALTRI);
    fireEvent.click(screen.getByLabelText(CASELLA));
    fireEvent.click(screen.getByRole('button', { name: DA_EVITARE }));
    await waitFor(() => expect(ratingsApi.clearRating).toHaveBeenCalledWith('1001', true));
  });
});
