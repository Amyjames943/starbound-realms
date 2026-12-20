import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../../db/queries', () => ({
  fetchOpenTradeOffers: vi.fn(),
  fetchTradeOfferById: vi.fn(),
  insertTradeOffer: vi.fn(),
  acceptTradeOffer: vi.fn(),
}));

import { fetchTradeOfferById, acceptTradeOffer } from '../../db/queries';
import { createTradeRouter } from './trade';

const db = {} as any;

const MAKER = 'G' + 'A'.repeat(55);
const TAKER_ONE = 'G' + 'B'.repeat(55);
const TAKER_TWO = 'G' + 'C'.repeat(55);

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/trades', createTradeRouter(db));
  app.use((err: any, _req: any, res: any, _next: any) => {
    res.status(err.statusCode ?? 500).json({ error: err.message });
  });
  return app;
}

const openOffer = { offer_id: 5, maker: MAKER, status: 'open' };

beforeEach(() => {
  vi.mocked(fetchTradeOfferById).mockReset();
  vi.mocked(acceptTradeOffer).mockReset();
});

describe('POST /trades/:offerId/accept', () => {
  it('accepts an open offer', async () => {
    vi.mocked(fetchTradeOfferById).mockResolvedValue(openOffer);
    vi.mocked(acceptTradeOffer).mockResolvedValue({ ...openOffer, status: 'accepted', taker: TAKER_ONE });

    const res = await request(buildApp()).post('/trades/5/accept').send({ taker: TAKER_ONE });

    expect(res.status).toBe(200);
    expect(res.body.trade).toMatchObject({ status: 'accepted', taker: TAKER_ONE });
  });

  it('rejects the maker accepting their own offer', async () => {
    vi.mocked(fetchTradeOfferById).mockResolvedValue(openOffer);

    const res = await request(buildApp()).post('/trades/5/accept').send({ taker: MAKER });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Cannot accept your own offer' });
    expect(acceptTradeOffer).not.toHaveBeenCalled();
  });

  it('answers 409 when the offer was already accepted before the request', async () => {
    vi.mocked(fetchTradeOfferById).mockResolvedValue({ ...openOffer, status: 'accepted' });

    const res = await request(buildApp()).post('/trades/5/accept').send({ taker: TAKER_ONE });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'Offer is no longer open' });
    expect(acceptTradeOffer).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown offer', async () => {
    vi.mocked(fetchTradeOfferById).mockResolvedValue(null);

    const res = await request(buildApp()).post('/trades/99/accept').send({ taker: TAKER_ONE });

    expect(res.status).toBe(404);
  });

  it('lets one of two concurrent accepts win and gives the loser a clean 409', async () => {
    // Both requests read the offer as open before either update runs.
    vi.mocked(fetchTradeOfferById).mockResolvedValue(openOffer);
    let accepted = false;
    vi.mocked(acceptTradeOffer).mockImplementation(async (_db, _id, taker) => {
      if (accepted) return null; // the guarded UPDATE matched no row
      accepted = true;
      return { ...openOffer, status: 'accepted', taker };
    });
    const app = buildApp();

    const [first, second] = await Promise.all([
      request(app).post('/trades/5/accept').send({ taker: TAKER_ONE }),
      request(app).post('/trades/5/accept').send({ taker: TAKER_TWO }),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]);
    const loser = first.status === 409 ? first : second;
    expect(loser.body).toEqual({ error: 'Offer is no longer open' });
    const winner = first.status === 200 ? first : second;
    expect(winner.body.trade.status).toBe('accepted');
    expect(acceptTradeOffer).toHaveBeenCalledTimes(2);
  });
});
