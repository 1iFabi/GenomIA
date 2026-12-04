import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import ContinentDeck from './ContinentDeck';

const continents = [
  { key: 'Europe', label: 'Europa', proportion: 0.6, countries: 1, rows: [{ population: 'IBS', places: [{ code: 'ES', name: 'España' }], label: 'Ibérico', group: 'EUR', proportion: 0.6 }] },
  { key: 'South America', label: 'Sudamérica', proportion: 0.4, countries: 2, rows: [{ population: 'AMR_ANDES', places: [{ code: 'CL', name: 'Chile' }, { code: 'AR', name: 'Argentina' }], label: 'Andino', group: 'AMR', proportion: 0.4 }] },
];
let root;
let container;

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const mount = (props) => act(async () => root.render(
  <ContinentDeck continents={continents} groups={[]} active={null} onPick={() => {}} onWorld={() => {}} onOpenCountry={() => {}} {...props} />,
));

it('opens on the continents alone: name and share, no populations or countries yet', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const onPick = vi.fn();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await mount({ onPick });
  const rows = container.querySelectorAll('.cdeck__continent');
  expect([...rows].map((row) => row.textContent)).toEqual(['Europa60.0%', 'Sudamérica40.0%']);
  expect(container.textContent).not.toContain('España');
  expect(container.textContent).not.toContain('Ibérico');
  await act(async () => rows[1].click());
  expect(onPick).toHaveBeenCalledWith('South America');
});

it('inside a continent: its populations and countries, and a way back to the world', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const onWorld = vi.fn();
  const onOpenCountry = vi.fn();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await mount({ active: 'South America', onWorld, onOpenCountry });
  expect(container.querySelector('.cdeck__continent')).toBeNull();
  expect(container.querySelector('.cdeck__title').textContent).toBe('Sudamérica');
  expect(container.textContent).toContain('Andino');
  expect(container.textContent).not.toContain('Europa');
  const countries = container.querySelectorAll('.cdeck__places button');
  expect([...countries].map((b) => b.textContent)).toEqual(['Chile', 'Argentina']);
  await act(async () => countries[1].click());
  expect(onOpenCountry).toHaveBeenCalledWith({ ...continents[1].rows[0], country_code: 'AR' });
  await act(async () => container.querySelector('.cdeck__back').click());
  expect(onWorld).toHaveBeenCalledOnce();
});
