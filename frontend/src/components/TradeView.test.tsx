import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TradeClient } from '@starbound-realms/sdk';
import { TradeView } from './TradeView';
import { NotificationProvider } from './Notifications';

vi.mock('../lib/starboundClient', () => ({
  getStarboundClient: vi.fn().mockReturnValue({}),
}));

vi.mock('@starbound-realms/sdk', () => ({
  TradeClient: vi.fn(),
}));

const WALLET = 'GPLAYER1111111111111111111111111111111111111111111111111111';
const OTHER  = 'GOTHER22222222222222222222222222222222222222222222222222222';

const OPEN_OFFERS = [
  {
    offerId: 1,
    maker: OTHER,
    offerResource: 'Iron',
    offerAmount: 100n,
    wantResource: 'Energy',
    wantAmount: 50n,
    status: 'open',
    createdAt: 0,
    expiresAt: 0,
  },
  {
    offerId: 2,
    maker: WALLET,
    offerResource: 'Plasma',
    offerAmount: 20n,
    wantResource: 'Iron',
    wantAmount: 10n,
    status: 'open',
    createdAt: 0,
    expiresAt: 0,
  },
];

function mockTradeClient(overrides: Record<string, ReturnType<typeof vi.fn>>) {
  vi.mocked(TradeClient).mockImplementation(
    () => ({ listOffers: vi.fn().mockResolvedValue([]), ...overrides } as unknown as TradeClient)
  );
}

function renderTradeView() {
  return render(
    <NotificationProvider>
      <TradeView walletAddress={WALLET} backendUrl="http://localhost" />
    </NotificationProvider>
  );
}

// ── Loading skeleton ──────────────────────────────────────────────────────────

describe('TradeView — loading state', () => {
  it('shows a loading skeleton while offers are fetching', () => {
    vi.mocked(TradeClient).mockImplementation(
      () => ({ listOffers: vi.fn(() => new Promise(() => {})) } as unknown as TradeClient)
    );
    renderTradeView();
    expect(screen.getByTestId('trade-view-skeleton')).toBeInTheDocument();
  });
});

// ── Empty state ───────────────────────────────────────────────────────────────

describe('TradeView — no offers', () => {
  beforeEach(() => mockTradeClient({ listOffers: vi.fn().mockResolvedValue([]) }));

  it('renders the empty-state message when there are no open offers', async () => {
    renderTradeView();
    expect(await screen.findByTestId('trade-empty-state')).toBeInTheDocument();
    expect(screen.getByText(/no open trade offers yet/i)).toBeInTheDocument();
  });
});

// ── Offers list ───────────────────────────────────────────────────────────────

describe('TradeView — with open offers', () => {
  beforeEach(() => mockTradeClient({ listOffers: vi.fn().mockResolvedValue(OPEN_OFFERS) }));

  it('renders a row for each open offer', async () => {
    renderTradeView();
    expect(await screen.findByText(/100 Iron/i)).toBeInTheDocument();
    expect(screen.getByText(/20 Plasma/i)).toBeInTheDocument();
  });

  it('disables the Accept button on the player\'s own offer', async () => {
    renderTradeView();
    const ownBtn = await screen.findByRole('button', { name: /your own offer/i });
    expect(ownBtn).toBeDisabled();
  });

  it('never calls acceptOffer for the player\'s own offer, even when clicked', async () => {
    const acceptOffer = vi.fn().mockResolvedValue({});
    mockTradeClient({
      listOffers: vi.fn().mockResolvedValue([OPEN_OFFERS[1]]),
      acceptOffer,
    });
    renderTradeView();

    const ownBtn = await screen.findByRole('button', { name: /your own offer/i });
    fireEvent.click(ownBtn);
    await userEvent.setup().click(ownBtn);

    expect(ownBtn).toBeDisabled();
    expect(ownBtn).toHaveTextContent('Your offer');
    expect(screen.queryByRole('button', { name: /accept offer #2/i })).not.toBeInTheDocument();
    expect(acceptOffer).not.toHaveBeenCalled();
  });

  it('enables the Accept button on offers made by other players', async () => {
    renderTradeView();
    const acceptBtn = await screen.findByRole('button', { name: /accept offer #1/i });
    expect(acceptBtn).toBeEnabled();
  });
});

// ── Accepting an offer ────────────────────────────────────────────────────────

describe('TradeView — accept an offer', () => {
  it('calls acceptOffer and shows a success notification', async () => {
    const user = userEvent.setup();
    const acceptOffer = vi.fn().mockResolvedValue(undefined);
    mockTradeClient({
      listOffers: vi.fn().mockResolvedValue(OPEN_OFFERS),
      acceptOffer,
    });

    renderTradeView();
    const acceptBtn = await screen.findByRole('button', { name: /accept offer #1/i });
    await user.click(acceptBtn);

    await waitFor(() => expect(acceptOffer).toHaveBeenCalledWith(1, WALLET));
    expect(await screen.findByText(/trade offer #1 accepted/i)).toBeInTheDocument();
  });

  it('shows an error message when acceptOffer rejects', async () => {
    const user = userEvent.setup();
    const acceptOffer = vi.fn().mockRejectedValue(new Error('insufficient balance'));
    mockTradeClient({
      listOffers: vi.fn().mockResolvedValue(OPEN_OFFERS),
      acceptOffer,
    });

    renderTradeView();
    const acceptBtn = await screen.findByRole('button', { name: /accept offer #1/i });
    await user.click(acceptBtn);

    expect(await screen.findByText('insufficient balance')).toBeInTheDocument();
  });
});

// ── Creating an offer ─────────────────────────────────────────────────────────

describe('TradeView — create an offer', () => {
  it('submits the form and shows a success notification', async () => {
    const user = userEvent.setup();
    const createOffer = vi.fn().mockResolvedValue(undefined);
    mockTradeClient({
      listOffers: vi.fn().mockResolvedValue([]),
      createOffer,
    });

    renderTradeView();
    await screen.findByTestId('trade-empty-state');

    await user.clear(screen.getByPlaceholderText('e.g. 100'));
    await user.type(screen.getByPlaceholderText('e.g. 100'), '200');
    await user.clear(screen.getByPlaceholderText('e.g. 50'));
    await user.type(screen.getByPlaceholderText('e.g. 50'), '100');
    await user.click(screen.getByRole('button', { name: /post offer/i }));

    await waitFor(() => expect(createOffer).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Trade offer posted')).toBeInTheDocument();
  });

  it('shows a validation error when amounts are zero', async () => {
    mockTradeClient({ listOffers: vi.fn().mockResolvedValue([]) });

    renderTradeView();
    await screen.findByTestId('trade-empty-state');

    // Use fireEvent.submit to bypass jsdom's native HTML5 constraint validation
    // so the component's own BigInt guard fires with the default empty-string amounts.
    const form = screen.getByRole('form', { name: /create trade offer/i });
    fireEvent.submit(form);

    expect(await screen.findByText(/amounts must be greater than zero/i)).toBeInTheDocument();
  });

  it('shows an error message when createOffer rejects', async () => {
    const user = userEvent.setup();
    const createOffer = vi.fn().mockRejectedValue(new Error('server error'));
    mockTradeClient({
      listOffers: vi.fn().mockResolvedValue([]),
      createOffer,
    });

    renderTradeView();
    await screen.findByTestId('trade-empty-state');

    await user.type(screen.getByPlaceholderText('e.g. 100'), '10');
    await user.type(screen.getByPlaceholderText('e.g. 50'), '5');
    await user.click(screen.getByRole('button', { name: /post offer/i }));

    expect(await screen.findByText('server error')).toBeInTheDocument();
  });
});
