import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkStopBrokerSync, verifyNightlyStops } from './stop-broker-sync-check';

const { findUnique, update, sendAlert } = vi.hoisted(() => ({
  findUnique: vi.fn(), update: vi.fn(), sendAlert: vi.fn(),
}));
vi.mock('./prisma', () => ({ default: { user: { findUnique }, position: { update } } }));
vi.mock('./crypto', () => ({ decryptField: (value: string) => value }));
vi.mock('./alert-service', () => ({ sendAlert }));

const ticker = 'TEST_US_EQ';
const instrument = { ticker, isin: 'US0000000001', currency: 'USD' };
const position = {
  accountType: 'invest', shares: 0.32, currentStop: 161.8037719726562, t212Ticker: ticker,
  stock: { ticker: 'TEST', t212Ticker: ticker, currency: 'USD' },
};
const account = {
  t212Connected: true, t212ApiKey: 'invest', t212AccountId: '10', t212Environment: 'demo',
  t212IsaConnected: false, t212IsaApiKey: 'isa', t212IsaAccountId: '20',
  positions: [position],
};
const order = {
  ticker, instrument, type: 'STOP', side: 'SELL', quantity: -0.32, filledQuantity: 0,
  status: 'NEW', timeInForce: 'GOOD_TILL_CANCEL', stopPrice: 161.803772,
};

function broker() {
  return {
    summary: { id: 10 }, holdings: [{ instrument, quantity: 0.32 }],
    orders: [structuredClone(order)], failOrders: false,
  };
}
let invest: ReturnType<typeof broker>;
let isa: ReturnType<typeof broker>;
const requests = vi.fn(async (url: string, options: RequestInit) => {
  if (options.method !== 'GET') throw new Error('Unexpected broker mutation');
  const client = new Headers(options.headers).get('Authorization') === 'isa' ? isa : invest;
  switch (new URL(url).pathname) {
    case '/api/v0/equity/account/summary': return Response.json(client.summary);
    case '/api/v0/equity/positions': return Response.json(client.holdings);
    case '/api/v0/equity/orders': return client.failOrders
      ? new Response('sensitive broker error', { status: 503 }) : Response.json(client.orders);
    default: throw new Error('Unexpected broker route');
  }
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', requests);
  vi.stubEnv('ENABLE_DRIFT_AUTOCORRECT', 'true');
  vi.stubEnv('BROKER_ADAPTER', '');
  findUnique.mockResolvedValue(account);
  invest = broker();
  isa = broker();
  isa.summary.id = 20;
});

afterEach(() => {
  expect(update).not.toHaveBeenCalled();
  expect(requests.mock.calls.every(([, options]) => options.method === 'GET')).toBe(true);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('nightly stop verification', () => {
  it('checks a no-raise night, accepts broker precision and scopes the query to this user', async () => {
    const report = await verifyNightlyStops('owner', []);
    expect(report).toMatchObject({ status: 'VERIFIED', checked: 1, verified: 1, issues: [], errors: [] });
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'owner' } }));
    expect(requests).toHaveBeenCalledTimes(3);
    expect(sendAlert).not.toHaveBeenCalled();
  });

  it('does not use an ISA order to protect the same Invest ticker, or vice versa', async () => {
    findUnique.mockResolvedValue({ ...account, t212IsaConnected: true, positions: [position, { ...position, accountType: 'isa' }] });
    invest.orders = [];
    const report = await checkStopBrokerSync('owner');
    expect(report).toMatchObject({ status: 'MISMATCH', checked: 2, verified: 1 });
    expect(report.issues).toEqual([{ account: 'invest', ticker: 'TEST', reason: 'no pending STOP/SELL' }]);
    expect(requests).toHaveBeenCalledTimes(6);
  });

  it('reports wrong-account and unreadable snapshots as unverified, never as protected or missing', async () => {
    invest.summary.id = 99;
    expect(await checkStopBrokerSync('owner')).toMatchObject({ status: 'UNVERIFIED', issues: [], verified: 0 });
    invest.summary.id = 10;
    invest.failOrders = true;
    const alerts: string[] = [];
    const report = await verifyNightlyStops('owner', alerts);
    expect(report).toMatchObject({ status: 'UNVERIFIED', verified: 0, issues: [] });
    expect(alerts[0]).toContain('pending orders failed');
    expect(alerts[0]).not.toContain('sensitive broker error');
    expect(sendAlert).toHaveBeenCalledWith(expect.objectContaining({ type: 'STOP_MISMATCH', priority: 'CRITICAL' }));
  });

  it('does not claim complete success when only one connected account could be read', async () => {
    findUnique.mockResolvedValue({ ...account, t212IsaConnected: true });
    isa.failOrders = true;
    const report = await checkStopBrokerSync('owner');
    expect(report).toMatchObject({ status: 'UNVERIFIED', verified: 1 });
    expect(report.errors[0]).toContain('isa');
  });

  it('does not count a shared account ID twice or assume an unknown account is Invest', async () => {
    findUnique.mockResolvedValue({ ...account, t212IsaConnected: true, t212IsaAccountId: '10' });
    expect((await checkStopBrokerSync('owner')).status).toBe('UNVERIFIED');
    expect(requests).not.toHaveBeenCalled();
    findUnique.mockResolvedValue({ ...account, positions: [{ ...position, accountType: null }] });
    const report = await checkStopBrokerSync('owner');
    expect(report.verified).toBe(0);
    expect(report.errors[0]).toContain('unknown account type');
  });

  it('keeps the nightly report available after database and notification failures', async () => {
    findUnique.mockRejectedValueOnce(new Error('unavailable'));
    sendAlert.mockRejectedValueOnce(new Error('delivery failed'));
    const alerts: string[] = [];
    const report = await verifyNightlyStops('owner', alerts);
    expect(report.status).toBe('UNVERIFIED');
    expect(report.errors).toHaveLength(2);
    expect(alerts[0]).toContain('Cannot verify positions');
    expect(requests).not.toHaveBeenCalled();
  });

  it('accepts only the remaining shares of a partially filled stop', async () => {
    invest.orders = [{ ...order, status: 'PARTIALLY_FILLED', quantity: -0.42, filledQuantity: -0.1 }];
    expect((await checkStopBrokerSync('owner')).status).toBe('VERIFIED');
    invest.orders[0].filledQuantity = 0.15;
    expect((await checkStopBrokerSync('owner')).issues[0].reason).toContain('stop covers');
  });

  it.each([
    ['duplicate', [order, order]],
    ['STOP/SELL', [{ ...order, side: 'BUY' }]],
    ['STOP/SELL', [{ ...order, type: 'STOP_LIMIT' }]],
    ['status', [{ ...order, status: 'CANCELLING' }]],
    ['status', [{ ...order, status: 'UNCONFIRMED' }]],
    ['validity', [{ ...order, timeInForce: 'DAY' }]],
    ['covers', [{ ...order, quantity: -0.33 }]],
    ['covers', [{ ...order, quantity: -0.31 }]],
    ['stop price', [{ ...order, stopPrice: 161.78 }]],
    ['stop price', [{ ...order, stopPrice: 162 }]],
    ['instrument', [{ ...order, instrument: { ...instrument, isin: 'OTHER' } }]],
  ] as const)('reports %s mismatch without correcting anything', async (reason, orders) => {
    invest.orders = [...orders];
    const report = await checkStopBrokerSync('owner');
    expect(report.status).toBe('MISMATCH');
    expect(report.verified).toBe(0);
    expect(report.issues[0].reason).toContain(reason);
  });

  it('uses fresh broker holdings, not just local shares, and alerts even without an adjustment', async () => {
    invest.holdings[0].quantity = 0.4;
    const report = await verifyNightlyStops('owner', []);
    expect(report.issues.map(i => i.reason)).toEqual(['holding 0.4 vs local 0.32 shares', 'stop covers 0.32 of 0.4 shares']);
    expect(sendAlert).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('TEST (invest)') }));
  });

  it('detects an untracked holding and missing protection even with an empty local book', async () => {
    findUnique.mockResolvedValue({ ...account, positions: [] });
    invest.orders = [];
    const report = await checkStopBrokerSync('owner');
    expect(report.issues.map(i => i.reason)).toEqual(['no matching local position', 'no pending STOP/SELL']);
  });

  it('does not silently skip missing mappings or unavailable connections', async () => {
    findUnique.mockResolvedValue({ ...account, positions: [{ ...position, t212Ticker: null, stock: { ...position.stock, t212Ticker: null } }] });
    expect((await checkStopBrokerSync('owner')).issues[0].reason).toContain('no broker ticker');
    findUnique.mockResolvedValue({ ...account, t212Connected: false });
    expect((await checkStopBrokerSync('owner')).status).toBe('UNVERIFIED');
    findUnique.mockResolvedValue({ ...account, t212Connected: false, positions: [] });
    expect((await checkStopBrokerSync('owner')).status).toBe('NOT_CONFIGURED');
  });
});
