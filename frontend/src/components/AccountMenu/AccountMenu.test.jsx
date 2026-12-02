import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import AccountMenu from './AccountMenu';
import { GenominProvider, useGenomin } from '../../context/GenominContext';

let container;
let root;

const Probe = () => <p data-testid="genomin">{useGenomin().open ? 'open' : 'closed'}</p>;

const mount = async (ui) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<MemoryRouter>{ui}</MemoryRouter>));
  await act(async () => container.querySelector('.acct__toggle').click());
  return [...container.querySelectorAll('.acct__item')];
};

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it('no longer carries Genomin: he is on screen on every page, the phone too', async () => {
  const items = await mount(<GenominProvider><AccountMenu /><Probe /></GenominProvider>);
  expect(items.map((el) => el.textContent)).toEqual(['Mi cuenta', 'Ir al sitio de GenomIA']);
});
