import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import PostloginAnalyst from './PostloginAnalyst';
import { apiRequest, clearToken } from '../../config/api';

vi.mock('../../config/api', () => ({
  API_ENDPOINTS: { ADMIN_STATS: '/stats', GET_USERS: '/users', SERVICE_REQUESTS: '/requests/' },
  apiRequest: vi.fn(),
  clearToken: vi.fn(),
}));

const QUEUE = [
  { id: 1, service_request_id: 'aaaa1111-x', service_status: 'PROCESSING', sample_code: 'GEN-001', status_since: new Date().toISOString() },
  { id: 2, service_request_id: 'bbbb2222-x', service_status: 'WAITING_SAMPLE', sample_code: 'GEN-002', status_since: '2020-01-01T00:00:00Z' },
  { id: 3, service_request_id: 'cccc3333-x', service_status: 'COMPLETED', sample_code: 'GEN-003', status_since: '2020-01-01T00:00:00Z' },
];

let root;
let container;
const Where = () => <output data-testid="at">{useLocation().pathname}</output>;
const render = async () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  await act(async () => root.render(<MemoryRouter initialEntries={['/dashboard']}><PostloginAnalyst user={{ id: 9, username: 'Ana' }} /><Where /></MemoryRouter>));
  return container;
};
const api = (advance) => apiRequest.mockImplementation(async (url) => {
  if (url === '/users') return { ok: true, data: QUEUE };
  if (url === '/stats') return { ok: true, data: { total_users: 12 } };
  return advance;
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

it('shows the queue by Sample ID with stage counts and KPIs', async () => {
  api();
  const view = await render();
  const codes = [...view.querySelectorAll('.an-code')].map((b) => b.textContent);
  expect(codes).toEqual(['GEN-002', 'GEN-001', 'GEN-003']); // ordered by stage
  expect([...view.querySelectorAll('.an-kpis dd')].map((d) => d.textContent)).toEqual(['12', '3', '2', '1']);
});

it('offers no "received" step for a paid service with no registered sample', async () => {
  QUEUE.push({ id: 4, service_request_id: 'dddd4444-x', service_status: 'WAITING_SAMPLE', sample_code: null, status_since: null });
  api();
  const view = await render();
  QUEUE.pop();
  const row = [...view.querySelectorAll('.pgx-row')].find((r) => r.textContent.includes('Sin Sample ID'));
  expect(row.textContent).toContain('recepción no registró la muestra');
  await act(async () => row.click());
  expect(view.querySelector('.an-go')).toBeNull();
  expect(view.querySelector('.an-confirm').textContent).toContain('no se puede mover');
});

it('filters by stage from the partition bar', async () => {
  api();
  const view = await render();
  await act(async () => view.querySelector('.an-seg--COMPLETED').click());
  expect([...view.querySelectorAll('.an-code')].map((b) => b.textContent)).toEqual(['GEN-003']);
});

it('advances a sample only after confirming, then shows its new stage', async () => {
  api({ ok: true, data: { status: 'COMPLETED' } });
  const view = await render();
  const row = [...view.querySelectorAll('.pgx-row')].find((r) => r.textContent.includes('GEN-001'));
  await act(async () => row.click());
  expect(apiRequest.mock.calls.some(([url]) => url.startsWith('/requests/'))).toBe(false);
  await act(async () => view.querySelector('.an-go').click());
  expect(apiRequest).toHaveBeenCalledWith('/requests/aaaa1111-x/advance/', { method: 'POST', body: '{}' });
  expect(view.querySelector('.an-notice').textContent).toBe('GEN-001 pasó a «Completado».');
  expect([...view.querySelectorAll('.an-kpis dd')].map((d) => d.textContent)).toEqual(['12', '3', '1', '2']);
});

it('steps an analysis back to received, and never undoes received or completed', async () => {
  api({ ok: true, data: { status: 'SAMPLE_RECEIVED' } });
  const view = await render();
  const row = (code) => [...view.querySelectorAll('.pgx-row')].find((r) => r.textContent.includes(code));
  await act(async () => row('GEN-001').click());
  expect(view.querySelector('.an-back').textContent).toBe('Volver a «Muestra recibida»');
  await act(async () => view.querySelector('.an-back').click());
  expect(apiRequest).toHaveBeenCalledWith('/requests/aaaa1111-x/revert/', { method: 'POST', body: '{}' });
  expect(view.querySelector('.an-notice').textContent).toBe('GEN-001 volvió a «Muestra recibida».');
  expect(row('GEN-001').textContent).toContain('↩ Retrocedida');
  await act(async () => row('GEN-003').click()); // Completado: history only, no moves
  expect(view.querySelector('.an-actions')).toBeNull();
  await act(async () => row('GEN-002').click()); // first stage: forward only
  expect(view.querySelector('.an-back')).toBeNull();
  expect(view.querySelector('.an-go').textContent).toBe('Recibir en laboratorio');
  await act(async () => row('GEN-001').click()); // now Muestra recibida: the tube is in the lab, no way back
  expect(view.querySelector('.an-back')).toBeNull();
  expect(view.querySelector('.an-go').textContent).toBe('Iniciar análisis');
});

it('opens the sample trail on demand, newest first, with step backs marked', async () => {
  const trail = [
    { status: 'SAMPLE_RECEIVED', changed_at: '2026-11-26T15:34:29Z', actor_name: 'Ana Lista', actor_role: 'Analista', step_back: true },
    { status: 'PROCESSING', changed_at: '2026-11-26T15:34:26Z', actor_name: 'Ana Lista', actor_role: 'Analista', step_back: false },
  ];
  apiRequest.mockImplementation(async (url) => {
    if (url === '/users') return { ok: true, data: QUEUE };
    if (url === '/stats') return { ok: true, data: { total_users: 12 } };
    if (url === '/requests/aaaa1111-x/history/') return { ok: true, data: trail };
    return { ok: false, data: {} };
  });
  const view = await render();
  await act(async () => [...view.querySelectorAll('.pgx-row')].find((r) => r.textContent.includes('GEN-001')).click());
  expect(apiRequest.mock.calls.some(([url]) => url.endsWith('/history/'))).toBe(false); // nothing asked until opened
  await act(async () => view.querySelector('.an-history__toggle').click());
  const items = [...view.querySelectorAll('.an-history__list li')];
  expect(items.map((li) => li.className)).toEqual(['is-back', '']);
  expect(items[0].textContent).toContain('↩ Muestra recibida');
  expect(items[0].textContent).toContain('Ana Lista · Analista');
});

it('logs out through the account menu', async () => {
  api();
  clearToken.mockResolvedValue();
  const view = await render();
  await act(async () => view.querySelector('.acct__toggle').click());
  await act(async () => view.querySelector('.acct__item--danger').click());
  expect(clearToken).toHaveBeenCalledOnce();
  expect(view.querySelector('[data-testid="at"]').textContent).toBe('/');
});

it('tells the lab which waiting samples reception already took, and who', async () => {
  const mark = { received_at: '2026-11-26T15:40:00Z', received_by: 'Raúl Recepción' };
  Object.assign(QUEUE[1], mark); // GEN-002, waiting
  Object.assign(QUEUE[0], mark); // GEN-001, already in the lab: no mark needed
  api();
  const view = await render();
  for (const r of [QUEUE[0], QUEUE[1]]) { delete r.received_at; delete r.received_by; }
  const row = (code) => [...view.querySelectorAll('.pgx-row')].find((r) => r.textContent.includes(code));
  expect(row('GEN-002').querySelector('.an-received').textContent).toMatch(/Recibida en recepción.*Raúl Recepción/);
  expect(row('GEN-001').querySelector('.an-received')).toBeNull();
  expect(row('GEN-003').querySelector('.an-received')).toBeNull();
});
