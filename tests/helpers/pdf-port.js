import { vi } from 'vitest';

export function portEvent() {
  const listeners = new Set();
  return {
    addListener: vi.fn(listener => listeners.add(listener)),
    removeListener: vi.fn(listener => listeners.delete(listener)),
    emit: (...args) => { for (const listener of [...listeners]) listener(...args); }
  };
}

export function mockPdfConnect(receive, connections = []) {
  return vi.fn(({ name }) => {
    const onMessage = portEvent(), onDisconnect = portEvent();
    const port = { name, onMessage, onDisconnect, disconnect: vi.fn(), postMessage: vi.fn(message => {
      receive(message, value => onMessage.emit({ kind: 'result', value }), port);
    }) };
    connections.push(port);
    return port;
  });
}
