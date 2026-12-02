import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

vi.mock('./components/Navbar/Navbar', () => ({ default: () => <nav /> }));
vi.mock('./pages/Hero/Hero', () => ({ default: () => <section className="hero" /> }));
vi.mock('./components/PurchaseEmailNotice/PurchaseEmailNotice', () => ({ default: () => null }));
for (const page of ['Descubre', 'Conoce', 'GenomaPricing', 'SobreNosotros', 'Preguntas', 'Contacto']) {
  vi.doMock(`./pages/${page}/${page}`, () => ({ default: () => <section data-page={page} /> }));
}

describe('Landing page sections', () => {
  let host;
  let root;
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('holds the place of a section still loading without a spinner', async () => {
    act(() => root.render(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>));
    expect(host.querySelector('.hero')).not.toBeNull();
    expect(host.querySelector('.loader-spinner')).toBeNull();
    expect(host.querySelectorAll('.landing-hold').length).toBeGreaterThan(0);
  });
});
