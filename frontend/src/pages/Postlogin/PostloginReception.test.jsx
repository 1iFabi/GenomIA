import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PostloginReception from './PostloginReception';
import { apiRequest } from '../../config/api';
import { printLabel } from './printLabel';

vi.mock('../../config/api', () => ({
  API_ENDPOINTS: { RECEPTION_SEARCH: '/search', CONFIRM_PAYMENT: '/payments', RECEPTION_VERIFY_RUT: '/verify-rut', RECEPTION_COMPLETE: '/complete' },
  apiRequest: vi.fn(),
  clearToken: vi.fn(),
}));
vi.mock('./printLabel', () => ({ printLabel: vi.fn() }));
vi.mock('../../hooks/useSession', () => ({ useSession: () => ({ user: { id: 3, first_name: 'Rita' } }) }));
let barProps;
vi.mock('../../components/ResultsBar/ResultsBar', () => ({ default: (props) => { barProps = props; return <nav aria-label="Secciones" />; } }));

const client = {
  user_id: 7, first_name: 'Ana', last_name: 'Pérez', client_code: 'GX-ABCD1234',
  service_status: 'NO_PURCHASED', service_request_status: null, service_samples: [],
};
const paid = {
  ...client, service_status: 'PENDING', service_request_status: 'WAITING_SAMPLE',
  service_samples: [{ sample_code: 'GX-ABCD1234', status: 'pending_collection' }],
};

let container;
let root;

const render = async () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<MemoryRouter><PostloginReception user={{ first_name: 'Rita' }} /></MemoryRouter>));
};

const typeInto = async (input, value) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const searchFor = async (value) => {
  await typeInto(container.querySelector('.rcp-search input'), value);
  await act(async () => container.querySelector('.rcp-search').requestSubmit());
};

const button = (label) => [...container.querySelectorAll('button')].find((node) => node.textContent.trim() === label);
const progress = () => container.querySelector('.rcp-progress').textContent;
const box = (label) => [...container.querySelectorAll('.rcp-check')].find((l) => l.textContent.includes(label)).querySelector('input');

beforeEach(() => { apiRequest.mockReset(); printLabel.mockReset(); barProps = null; });
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('reception', () => {
  it('sits on the module bar next to the received list', async () => {
    await render();
    expect(barProps.modules.map((m) => m.name)).toEqual(['Recepción', 'Recibidas']);
    expect(barProps.back).toBe(false);
    expect(barProps.accountRole).toBe('Recepción GenomIA');
    expect(container.querySelector('.pgx-hero h1')).not.toBeNull();
    expect(container.querySelector('.admin-sidebar')).toBeNull();
  });

  it('searches only by Sample ID, confirms payment and never shows personal contact data', async () => {
    apiRequest
      .mockResolvedValueOnce({ ok: true, data: { results: [client] } })
      .mockResolvedValueOnce({ ok: true, data: { matches: true } })
      .mockResolvedValueOnce({ ok: true, data: { sampleCode: 'GX-ABCD1234', sampleEmailSent: true } })
      .mockResolvedValueOnce({ ok: true, data: { results: [paid] } });
    await render();
    await searchFor(' ana@example.com ');
    expect(apiRequest).toHaveBeenLastCalledWith('/search?sample_code=ana%40example.com', { method: 'GET' });
    expect(container.querySelector('.rcp-code').textContent).toBe('GX-ABCD1234');
    expect(container.textContent).toContain('Sin servicio');
    expect(container.textContent).toContain('Ana Pérez');
    expect(container.textContent).not.toMatch(/Correo|@/);
    expect(container.querySelector('.rcp-checklist')).toBeNull();

    // The server refuses a payment without a matching RUT check, so the button waits for one.
    expect(button('Confirmar pago').disabled).toBe(true);
    await typeInto(container.querySelector('input[aria-label="RUT de la cédula"]'), '7654321-6');
    await act(async () => container.querySelector('.rcp-rut').requestSubmit());
    expect(apiRequest).toHaveBeenNthCalledWith(2, '/verify-rut', {
      method: 'POST', body: JSON.stringify({ userId: 7, rut: '7654321-6' }),
    });
    expect(button('Confirmar pago').disabled).toBe(false);

    await act(async () => button('Confirmar pago').click());
    expect(apiRequest).toHaveBeenNthCalledWith(3, '/payments', { method: 'POST', body: JSON.stringify({ userId: 7 }) });
    expect(apiRequest).toHaveBeenLastCalledWith('/search?sample_code=GX-ABCD1234', { method: 'GET' });
    expect(container.textContent).toContain('Sample ID GX-ABCD1234 enviado al correo del cliente');
    expect(container.textContent).toContain('Esperando muestra');
    expect(button('Confirmar pago')).toBeUndefined();
    // The RUT already matched for this client: the checklist starts with it ticked, not asking again.
    expect(progress()).toBe('1 de 6');
    expect(box('RUT').checked).toBe(true);
  });

  it('keeps the payment locked while the RUT does not match', async () => {
    apiRequest.mockResolvedValueOnce({ ok: true, data: { results: [client] } });
    await render();
    await searchFor('GX-ABCD1234');
    apiRequest.mockResolvedValueOnce({ ok: true, data: { matches: false } });
    await typeInto(container.querySelector('input[aria-label="RUT de la cédula"]'), '12345678-5');
    await act(async () => container.querySelector('.rcp-rut').requestSubmit());
    expect(container.textContent).toContain('El RUT no coincide');
    expect(button('Confirmar pago').disabled).toBe(true);
  });

  it('warns when this Sample ID was already received', async () => {
    apiRequest.mockResolvedValueOnce({ ok: true, data: { results: [{
      ...paid, last_received: { at: '2026-11-26T12:40:00-03:00', received_by: 'Rita Mesón' },
    }] } });
    await render();
    await searchFor('GX-ABCD1234');
    const notice = container.querySelector('.rcp-already').textContent;
    expect(notice).toContain('Ya se recibió');
    expect(notice).toContain('Rita Mesón');
    expect(container.querySelector('.rcp-checklist')).not.toBeNull();
  });

  it('verifies the typed RUT on the server and counts the checklist', async () => {
    apiRequest.mockResolvedValueOnce({ ok: true, data: { results: [paid] } });
    await render();
    await searchFor('GX-ABCD1234');
    const rutInput = container.querySelector('input[aria-label="RUT de la cédula"]');
    const verify = () => container.querySelector('.rcp-rut button[type="submit"]');

    await typeInto(rutInput, 'ab12345678-9');
    expect(rutInput.value).toBe('12.345.678-9');
    expect(verify().disabled).toBe(true);
    expect(container.textContent).toContain('RUT inválido');

    apiRequest.mockResolvedValueOnce({ ok: true, data: { matches: false } });
    await typeInto(rutInput, '123456785');
    expect(verify().disabled).toBe(false);
    await act(async () => container.querySelector('.rcp-rut').requestSubmit());
    expect(apiRequest).toHaveBeenLastCalledWith('/verify-rut', {
      method: 'POST', body: JSON.stringify({ userId: 7, rut: '12345678-5' }),
    });
    expect(container.textContent).toContain('El RUT no coincide');
    expect(box('RUT').checked).toBe(false);
    expect(box('RUT').disabled).toBe(true);

    apiRequest.mockResolvedValueOnce({ ok: true, data: { matches: true } });
    await typeInto(rutInput, '7654321-6');
    await act(async () => container.querySelector('.rcp-rut').requestSubmit());
    expect(box('RUT').checked).toBe(true);
    expect(progress()).toBe('1 de 6');
  });

  it('only prints the label once all six points are done', async () => {
    apiRequest.mockResolvedValueOnce({ ok: true, data: { results: [paid] } });
    await render();
    await searchFor('GX-ABCD1234');
    const print = () => button('Imprimir etiqueta');
    expect(print().disabled).toBe(true);
    expect(container.textContent).toContain('Completa los 6 puntos');

    for (const label of ['Nombre', 'Consentimiento', 'Entiende', 'Muestra biológica', 'Etiqueta']) {
      await act(async () => box(label).click());
    }
    expect(progress()).toBe('5 de 6');
    expect(print().disabled).toBe(true);

    apiRequest.mockResolvedValueOnce({ ok: true, data: { matches: true } });
    await typeInto(container.querySelector('input[aria-label="RUT de la cédula"]'), '7654321-6');
    await act(async () => container.querySelector('.rcp-rut').requestSubmit());
    expect(progress()).toBe('6 de 6');
    expect(print().disabled).toBe(false);
  });

  it('closes the reception after printing and moves on to the next client', async () => {
    apiRequest.mockResolvedValueOnce({ ok: true, data: { results: [paid] } });
    await render();
    await searchFor('GX-ABCD1234');
    for (const label of ['Nombre', 'Consentimiento', 'Entiende', 'Muestra biológica', 'Etiqueta']) {
      await act(async () => box(label).click());
    }
    apiRequest.mockResolvedValueOnce({ ok: true, data: { matches: true } });
    await typeInto(container.querySelector('input[aria-label="RUT de la cédula"]'), '7654321-6');
    await act(async () => container.querySelector('.rcp-rut').requestSubmit());

    expect(button('Finalizar recepción').disabled).toBe(true);
    await act(async () => button('Imprimir etiqueta').click());
    expect(printLabel).toHaveBeenCalledWith('GX-ABCD1234', 'Ana Pérez');

    apiRequest.mockResolvedValueOnce({ ok: false, data: { error: 'Verifica el RUT del cliente antes de finalizar la recepción' } });
    await act(async () => button('Finalizar recepción').click());
    expect(container.textContent).toContain('Verifica el RUT del cliente');

    apiRequest.mockResolvedValueOnce({ ok: true, data: { completed: true } });
    await act(async () => button('Finalizar recepción').click());
    expect(apiRequest).toHaveBeenLastCalledWith('/complete', { method: 'POST', body: JSON.stringify({ userId: 7 }) });
    expect(container.querySelector('.rcp-done').textContent).toContain('Recepción completa');
    expect(container.querySelector('.rcp-done').textContent).toContain('GX-ABCD1234');
    expect(container.querySelector('.rcp-checklist')).toBeNull();

    await act(async () => button('Atender al siguiente').click());
    expect(container.querySelector('.rcp-code')).toBeNull();
    expect(container.querySelector('.rcp-search input').value).toBe('');
    expect(document.activeElement).toBe(container.querySelector('.rcp-search input'));
  });

  it('asks for a Sample ID before searching and says when none matches', async () => {
    await render();
    await searchFor('   ');
    expect(apiRequest).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Ingresa un Sample ID');

    apiRequest.mockResolvedValueOnce({ ok: true, data: { results: [] } });
    await searchFor('NO-EXISTE');
    expect(container.textContent).toContain('No hay ningún cliente con el Sample ID NO-EXISTE');
    expect(container.querySelector('.rcp-code')).toBeNull();
  });

  it('offers a retry when the search fails', async () => {
    apiRequest.mockResolvedValueOnce({ ok: false, data: {} });
    await render();
    await searchFor('GX-ABCD1234');
    expect(container.querySelector('[role="alert"]').textContent).toContain('No se pudo buscar');
    apiRequest.mockResolvedValueOnce({ ok: true, data: { results: [client] } });
    await act(async () => button('Reintentar').click());
    expect(apiRequest).toHaveBeenLastCalledWith('/search?sample_code=GX-ABCD1234', { method: 'GET' });
    expect(container.querySelector('.rcp-code').textContent).toBe('GX-ABCD1234');
  });

  it('shows a placeholder sheet while the lookup is pending', async () => {
    let resolveSearch;
    apiRequest.mockReturnValue(new Promise((resolve) => { resolveSearch = resolve; }));
    await render();
    await typeInto(container.querySelector('.rcp-search input'), 'GX-ABCD1234');
    act(() => container.querySelector('.rcp-search').requestSubmit());
    expect(container.querySelector('.rcp-search button[type="submit"]').disabled).toBe(true);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    await act(async () => resolveSearch({ ok: true, data: { results: [] } }));
  });
});
