import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { WsServer, WS_OPEN, buildWsMessage, WebSocketLike, WebSocketServerLike } from './wsServer';
import { ContractEvent } from '../indexer/processor';

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeClient(readyState: number): WebSocketLike {
  return {
    readyState,
    send: vi.fn(),
    on: vi.fn(),
  };
}

function makeWss(clients: WebSocketLike[] = []): WebSocketServerLike {
  return {
    clients: new Set(clients),
    on: vi.fn(),
    close: vi.fn(),
  };
}

// ── buildWsMessage ────────────────────────────────────────────────────────────

describe('buildWsMessage', () => {
  it('maps a ContractEvent to the wire protocol shape', () => {
    const event: ContractEvent = {
      contractId: 'C1',
      topic: ['claimed', 'GPLAYER'],
      value: 7,
      ledgerSequence: 100,
    };

    const msg = buildWsMessage(event);

    expect(msg).toEqual({
      type: 'claimed',
      topic: ['claimed', 'GPLAYER'],
      ledgerSequence: 100,
      payload: 7,
    });
  });

  it('uses "unknown" as the type when topic is empty', () => {
    const event: ContractEvent = {
      contractId: 'C1',
      topic: [],
      value: null,
      ledgerSequence: 1,
    };

    expect(buildWsMessage(event).type).toBe('unknown');
  });
});

// ── WsServer.broadcast ────────────────────────────────────────────────────────

describe('WsServer.broadcast', () => {
  it('sends a JSON message to every open client', () => {
    const open = makeClient(WS_OPEN);
    const wss = makeWss([open]);
    const server = new WsServer(wss);

    const event: ContractEvent = {
      contractId: 'C1',
      topic: ['claimed', 'GPLAYER'],
      value: 3,
      ledgerSequence: 50,
    };
    server.broadcast(event);

    expect(open.send).toHaveBeenCalledOnce();
    const sent = JSON.parse(vi.mocked(open.send).mock.calls[0][0] as string);
    expect(sent).toMatchObject({ type: 'claimed', ledgerSequence: 50 });
  });

  it('skips clients that are not in the OPEN state', () => {
    const closed = makeClient(3); // 3 = CLOSED
    const wss = makeWss([closed]);
    const server = new WsServer(wss);

    server.broadcast({
      contractId: 'C1',
      topic: ['claimed', 'GPLAYER'],
      value: 1,
      ledgerSequence: 1,
    });

    expect(closed.send).not.toHaveBeenCalled();
  });

  it('sends to open clients and skips non-open ones in the same set', () => {
    const open = makeClient(WS_OPEN);
    const closing = makeClient(2); // 2 = CLOSING
    const wss = makeWss([open, closing]);
    const server = new WsServer(wss);

    server.broadcast({
      contractId: 'C1',
      topic: ['transfer', '1'],
      value: ['GOLD', 'GNEW'],
      ledgerSequence: 200,
    });

    expect(open.send).toHaveBeenCalledOnce();
    expect(closing.send).not.toHaveBeenCalled();
  });

  it('sends nothing when there are no connected clients', () => {
    const wss = makeWss([]);
    const server = new WsServer(wss);

    // Should not throw
    expect(() =>
      server.broadcast({ contractId: 'C1', topic: ['claimed', 'G'], value: 1, ledgerSequence: 1 })
    ).not.toThrow();
  });
});

// ── WsServer.close ────────────────────────────────────────────────────────────

describe('WsServer.close', () => {
  it('delegates to the underlying WebSocketServer', () => {
    const wss = makeWss();
    const server = new WsServer(wss);
    const cb = vi.fn();

    server.close(cb);

    expect(wss.close).toHaveBeenCalledWith(cb);
  });
});

// ── WsServer heartbeat ────────────────────────────────────────────────────────

describe('WsServer heartbeat', () => {
  const INTERVAL_MS = 1_000;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Minimal WebSocketServer double that lets the test connect clients. */
  function makeWssWithConnections() {
    let onConnection: ((ws: unknown) => void) | undefined;
    const clients = new Set<WebSocketLike>();
    const wss: WebSocketServerLike = {
      clients,
      on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
        if (event === 'connection') {
          onConnection = listener as (ws: unknown) => void;
        }
      }),
      close: vi.fn(),
    };
    const connect = (client: WebSocketLike) => {
      clients.add(client);
      onConnection?.(client);
    };
    return { wss, connect };
  }

  /** Client double that records pong listeners so the test can answer pings. */
  function makeHeartbeatClient() {
    const pongListeners: Array<() => void> = [];
    const client = {
      readyState: WS_OPEN,
      send: vi.fn(),
      on: vi.fn((event: string, listener: () => void) => {
        if (event === 'pong') {
          pongListeners.push(listener);
        }
      }),
      ping: vi.fn(),
      terminate: vi.fn(),
    };
    const pong = () => pongListeners.forEach((listener) => listener());
    return { client, pong };
  }

  it('pings each open client on every heartbeat interval', () => {
    const { wss, connect } = makeWssWithConnections();
    new WsServer(wss, { heartbeatIntervalMs: INTERVAL_MS });
    const { client } = makeHeartbeatClient();
    connect(client);

    vi.advanceTimersByTime(INTERVAL_MS);

    expect(client.ping).toHaveBeenCalledTimes(1);
    expect(client.terminate).not.toHaveBeenCalled();
  });

  it('terminates a client that did not answer the previous ping', () => {
    const { wss, connect } = makeWssWithConnections();
    new WsServer(wss, { heartbeatIntervalMs: INTERVAL_MS });
    const { client } = makeHeartbeatClient();
    connect(client);

    // First sweep pings; no pong arrives.
    vi.advanceTimersByTime(INTERVAL_MS);
    expect(client.terminate).not.toHaveBeenCalled();

    // Second sweep finds the client still silent and drops it.
    vi.advanceTimersByTime(INTERVAL_MS);
    expect(client.terminate).toHaveBeenCalledTimes(1);
  });

  it('keeps a client that answers every ping', () => {
    const { wss, connect } = makeWssWithConnections();
    new WsServer(wss, { heartbeatIntervalMs: INTERVAL_MS });
    const { client, pong } = makeHeartbeatClient();
    connect(client);

    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(INTERVAL_MS);
      pong();
    }

    expect(client.ping).toHaveBeenCalledTimes(3);
    expect(client.terminate).not.toHaveBeenCalled();
  });

  it('does not ping clients that are not in the OPEN state', () => {
    const { wss, connect } = makeWssWithConnections();
    new WsServer(wss, { heartbeatIntervalMs: INTERVAL_MS });
    const { client } = makeHeartbeatClient();
    client.readyState = 3; // CLOSED
    connect(client);

    vi.advanceTimersByTime(INTERVAL_MS);

    expect(client.ping).not.toHaveBeenCalled();
  });

  it('stops the heartbeat when the server is closed', () => {
    const { wss, connect } = makeWssWithConnections();
    const server = new WsServer(wss, { heartbeatIntervalMs: INTERVAL_MS });
    const { client } = makeHeartbeatClient();
    connect(client);

    server.close();
    vi.advanceTimersByTime(INTERVAL_MS * 3);

    expect(client.ping).not.toHaveBeenCalled();
    expect(client.terminate).not.toHaveBeenCalled();
  });
});
