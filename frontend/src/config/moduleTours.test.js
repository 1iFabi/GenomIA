import { describe, expect, it } from 'vitest';
import { MODULE_TOURS } from './moduleTours';

const MODULES = ['global_ancestry', 'pharmacogenetics', 'traits', 'polygenic_risk', 'monogenic_risk'];

describe('module tours', () => {
  it.each(MODULES)('%s points at Genomin before the "?"', (key) => {
    const steps = MODULE_TOURS[key];
    const at = steps.findIndex((s) => s.target === 'genomin');
    expect(at).toBeGreaterThan(-1);
    expect(steps[at].text).toContain('Genomin');
    expect(steps.at(-1).target).toBe('help');
  });

  it('Ancestría on the phone: the map, then the deck (with what a country holds), not the legend again', () => {
    const steps = MODULE_TOURS.global_ancestry;
    const deck = steps.find((s) => s.target === 'deck');
    expect(deck.text).toMatch(/Comparación/);
    expect(deck.text).toMatch(/Curiosidad/);
    // the phone's legend sits inside the globe the map step already shows
    expect(steps.find((s) => s.target === 'legend')).toMatchObject({ unless: 'deck' });
    expect(steps.findIndex((s) => s.target === 'map')).toBeLessThan(steps.indexOf(deck));
  });

  it('no step sends anyone to the account menu for Genomin: he is always on screen', () => {
    for (const steps of Object.values(MODULE_TOURS)) {
      expect(steps.filter((s) => s.unless === 'genomin')).toEqual([]);
    }
  });

  it('the dashboard on the phone: the centred module way in, and Genomin comments from his own corner', () => {
    const steps = MODULE_TOURS.dashboard;
    expect(steps.find((s) => s.target === 'modules')).toMatchObject({ unless: 'module-go' });
    expect(steps.find((s) => s.target === 'module-go').text).toMatch(/Desliza/);
    const zone = steps.findIndex((s) => s.target === 'genomin-zone');
    // the phone's lines come out of the Genomin at the foot of the screen: the step points at him, as the next one does
    expect(steps[zone + 1]).toMatchObject({ target: 'genomin', unless: 'genomin-zone', title: steps[zone].title });
    expect(steps[zone + 1].text).toMatch(/globo/);
    expect(steps[zone + 2].target).toBe('genomin');
  });
});
