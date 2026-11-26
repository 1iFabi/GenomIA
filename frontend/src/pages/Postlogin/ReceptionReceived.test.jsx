import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReceptionReceived from './ReceptionReceived';
import { apiRequest } from '../../config/api';

vi.mock('../../config/api', () => ({
  API_ENDPOINTS: { RECEPTION_RECEIVED: '/received' },
  apiRequest: vi.fn(),
  clearToken: vi.fn(),
}));
vi.mock('../../hooks/useSession', () => ({ useSession: () => ({ user: { id: 3 } }) }));
let barProps;
vi.mock('../../components/ResultsBar/ResultsBar', () => ({ default: (props) => { barProps = props; return <nav />; } }));

const CURSOR = '2026-11-26T15:00:00+00:00_41';
const row = (n, extra = {}) => ({
  id: n, at: '2026-11-26T15:40:00-03:00', sample_code: `GX-0000000${n}`, received_by: 'Raúl Recepción',
  stage: 'WAITING_SAMPLE', ...extra,
});

let container;
let root;
let pages;
const calls = () => apiRequest.mock.calls.map(([url]) => new URL(url, 'http://x').searchParams);
const rows = () => [...container.querySelectorAll('tbody tr:not(.pgx-none)')];
const button = (label) => [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

const render = async () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<MemoryRouter><ReceptionReceived /></MemoryRouter>));
  await flush();
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  apiRequest.mockReset();
  pages = [{ receptions: [row(1), row(2, { stage: 'PROCESSING', received_by: 'Rita Mesón' })], next_before: CURSOR },
    { receptions: [row(3)], next_before: null }];
  apiRequest.mockImplementation(async (url) => ({
    ok: true, data: new URL(url, 'http://x').searchParams.get('before') ? pages[1] : pages[0],
  }));
});
afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root.unmount());
  container.remove();
});

describe('ReceptionReceived', () => {
  it('is the second section of the reception bar and lists today by default', async () => {
    await render();
    expect(barProps.modules.map((m) => m.name)).toEqual(['Recepción', 'Recibidas']);
    expect(calls()[0].get('range')).toBe('today');
    expect(rows()).toHaveLength(2);
    expect(rows()[0].textContent).toContain('GX-00000001');
    expect(rows()[0].textContent).toContain('Raúl Recepción');
    expect(rows()[0].textContent).toContain('Esperando muestra');
    expect(rows()[1].textContent).toContain('En proceso');
  });

  it('switches the range and searches by Sample ID after a pause', async () => {
    await render();
    await act(async () => button('Esta semana').click());
    await flush();
    expect(calls().at(-1).get('range')).toBe('week');

    vi.useFakeTimers();
    const input = container.querySelector('.pgx-search input');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'gx-0001');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const before = apiRequest.mock.calls.length;
    await act(async () => { vi.advanceTimersByTime(299); });
    expect(apiRequest.mock.calls.length).toBe(before);
    await act(async () => { vi.advanceTimersByTime(1); });
    vi.useRealTimers();
    await flush();
    expect(calls().at(-1).get('q')).toBe('gx-0001');
    expect(calls().at(-1).get('range')).toBe('week');
  });

  it('marks a row that has no Sample ID instead of leaving the cell blank', async () => {
    pages[0] = { receptions: [row(1, { sample_code: '' })], next_before: null };
    await render();
    expect(rows()[0].querySelector('.rcv-code').textContent).toBe('Sin código');
  });

  it('loads more with the cursor and then hides the button', async () => {
    await render();
    await act(async () => button('Cargar más').click());
    await flush();
    expect(calls().at(-1).get('before')).toBe(CURSOR);
    expect(rows()).toHaveLength(3);
    expect(button('Cargar más')).toBeUndefined();
  });

  it('says so when nothing was received and offers a retry on failure', async () => {
    pages[0] = { receptions: [], next_before: null };
    await render();
    expect(container.textContent).toContain('Hoy aún no se ha recibido ninguna muestra');

    apiRequest.mockResolvedValueOnce({ ok: false, data: {} });
    await act(async () => button('Todo').click());
    await flush();
    expect(container.querySelector('[role="alert"]').textContent).toContain('No se pudo cargar');
    await act(async () => button('Reintentar').click());
    await flush();
    expect(container.textContent).toContain('Aún no se ha recibido ninguna muestra');
  });
});
