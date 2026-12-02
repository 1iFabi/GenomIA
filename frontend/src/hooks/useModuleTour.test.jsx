import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { driver } from 'driver.js';
import { useModuleTour } from './useModuleTour';

vi.mock('driver.js', () => ({ driver: vi.fn() }));
vi.mock('driver.js/dist/driver.css', () => ({}));
vi.mock('../config/moduleTours', () => ({
  MODULE_TOURS: {
    // a step with no mark: a centred card over the dimmed page
    intro: [
      { target: null, title: 'Hola', text: 'Tu página.' },
      { target: 'bars', title: 'Barras', text: 'Cada barra es un rasgo.', side: 'left', align: 'center' },
    ],
    traits: [
      { target: 'bars', title: 'Barras', text: 'Cada barra es un rasgo.' },
      // stands in for 'chat' when that one is not on screen
      { target: 'bars', unless: 'chat', title: 'En el menú', text: 'Ábrelo.' },
      { target: 'detail', title: 'Detalle', text: 'Ábrelo.' },
      { target: 'help', title: '¿Lo olvidaste?', text: 'Vuelve a verlo.' },
    ],
  },
}));

let container;
let root;
let tour;
let config;
const instance = { drive: vi.fn(), destroy: vi.fn(), isActive: vi.fn(() => true) };

const Probe = ({ ready = true, userId = 7, marks = ['bars', 'detail', 'help'] }) => {
  tour = useModuleTour('traits', ready, userId);
  return <>{marks.map((m) => <div key={m} data-tour={m} />)}</>;
};

const render = async (props) => {
  await act(async () => root.render(<Probe {...props} />));
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  driver.mockReset();
  driver.mockImplementation((options) => { config = options; return instance; });
  instance.drive.mockClear();
  instance.destroy.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('useModuleTour', () => {
  it('starts once by itself when the page is ready, with the steps on screen only', async () => {
    await render({ marks: ['bars', 'help', 'chat'] });
    expect(instance.drive).toHaveBeenCalledOnce();
    expect(config.steps.map((s) => s.popover.title)).toEqual(['Barras', '¿Lo olvidaste?']);
    expect(config.showProgress).toBe(true);
    expect(config.progressText).toBe('{{current}} de {{total}}');
    expect([config.prevBtnText, config.nextBtnText, config.doneBtnText]).toEqual(['Anterior', 'Siguiente', 'Listo']);
    expect(config.popoverClass).toContain('module-tour');

    config.onDestroyed();
    expect(localStorage.getItem('genomia.tour.traits.7')).toBe('seen');
  });

  it('offers "Omitir" on every step but the last, and it ends the tour for good', async () => {
    await render({});
    const popover = () => {
      const wrapper = document.createElement('div');
      const footerButtons = document.createElement('div');
      wrapper.appendChild(footerButtons);
      return { wrapper, footerButtons };
    };
    const first = popover();
    config.onPopoverRender(first, { config, state: { activeIndex: 0 } });
    const skip = first.footerButtons.querySelector('button');
    expect(skip.textContent).toBe('Omitir');
    expect(first.footerButtons.firstChild).toBe(skip); // before Anterior / Siguiente
    skip.click();
    expect(instance.destroy).toHaveBeenCalledOnce();

    const last = popover();
    config.onPopoverRender(last, { config, state: { activeIndex: config.steps.length - 1 } });
    expect(last.footerButtons.querySelector('button')).toBeNull(); // "Listo" already ends it
  });

  it('waits for the data, a user and something to show before starting by itself', async () => {
    await render({ ready: false });
    await render({ userId: null });
    await render({ marks: ['help'] });
    expect(instance.drive).not.toHaveBeenCalled();
    expect(Object.keys(localStorage)).toEqual([]);
    await render({});
    expect(instance.drive).toHaveBeenCalledOnce();
  });

  it('does not start by itself once seen, but the "?" still opens it', async () => {
    localStorage.setItem('genomia.tour.traits.7', 'seen');
    await render({});
    expect(instance.drive).not.toHaveBeenCalled();
    await act(async () => tour.start());
    expect(instance.drive).toHaveBeenCalledOnce();
  });

  it('skips a mark inside a screen-reader-only box, and uses the stand-in for a missing one', async () => {
    const real = Element.prototype.getBoundingClientRect;
    const box = (w, h) => ({ width: w, height: h, top: 0, left: 0, right: w, bottom: h, x: 0, y: 0 });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
      if (this === document.documentElement) return box(390, 844);
      return this.dataset?.srOnly ? box(1, 1) : box(200, 40);
    });
    // 'detail' is a full-size link inside a 1px clipped wrapper (the dashboard's link on the phone)
    const Clipped = () => {
      tour = useModuleTour('traits', true, 7);
      return <><div data-tour="bars" /><div data-sr-only="1"><a data-tour="detail" href="#x">x</a></div><div data-tour="help" /></>;
    };
    await act(async () => root.render(<Clipped />));
    expect(config.steps.map((s) => s.popover.title)).toEqual(['Barras', 'En el menú', '¿Lo olvidaste?']);
    Element.prototype.getBoundingClientRect = real;
    vi.restoreAllMocks();
  });

  it('keeps a step with no mark as a centred card', async () => {
    const Intro = () => { tour = useModuleTour('intro', true, 7); return <div data-tour="bars" />; };
    await act(async () => root.render(<Intro />));
    expect(config.steps.map((s) => [s.popover.title, s.element])).toEqual([['Hola', undefined], ['Barras', expect.any(HTMLElement)]]);
    expect([config.steps[1].popover.side, config.steps[1].popover.align]).toEqual(['left', 'center']);
  });

  it('closes the tour when the page goes away', async () => {
    await render({});
    await act(async () => root.unmount());
    expect(instance.destroy).toHaveBeenCalled();
    root = createRoot(container);
  });
});
