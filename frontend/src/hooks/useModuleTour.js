import { useCallback, useEffect, useRef } from 'react';
import { driver } from 'driver.js';
import 'driver.js/dist/driver.css';
import { MODULE_TOURS } from '../config/moduleTours';
import { RESULT_MODULES } from '../config/resultNav';
import '../components/ModuleTour/ModuleTour.css';

const seenKey = (moduleKey, userId) => `genomia.tour.${moduleKey}.${userId}`;
const isSeen = (key) => { try { return localStorage.getItem(key) === 'seen'; } catch { return false; } };
const markSeen = (key) => { try { localStorage.setItem(key, 'seen'); } catch { /* private mode */ } };

// With real layout, a mark is hidden when it or a box around it is under 2px: a screen-reader-only
// copy (the dashboard's link on the phone sits full-size inside one). Display: contents boxes measure
// 0 and are skipped. Without layout (tests) every box is 0, so nothing is dropped for it.
const hidden = (element) => {
  if (!document.documentElement.getBoundingClientRect().width) return false;
  for (let box = element; box && box !== document.body; box = box.parentElement) {
    const { width, height } = box.getBoundingClientRect();
    if (width < 2 && height < 2 && getComputedStyle(box).display !== 'contents') return true;
  }
  return false;
};
const onScreen = (target) => {
  const element = document.querySelector(`[data-tour="${target}"]`);
  return element && !hidden(element) ? element : null;
};

// The steps whose mark is on screen now: the phone layout, an open category or an empty result drop some.
// A step with no target is a centred card over the dimmed page (for things as big as the screen); a step
// with `unless` stands in for that mark when it is not on screen (Genomin lives in the menu on the phone).
const presentSteps = (moduleKey) => (MODULE_TOURS[moduleKey] || [])
  .filter((step) => !step.unless || !onScreen(step.unless))
  .map((step) => ({ step, element: step.target ? onScreen(step.target) : undefined }))
  .filter(({ step, element }) => !step.target || element);

/**
 * A short guided tour of one module page (driver.js). It runs by itself the first time this user
 * opens the module, once its results are on screen; `start` reopens it from the "?" in the bar.
 */
export const useModuleTour = (moduleKey, ready, userId) => {
  const active = useRef(null);

  const start = useCallback(() => {
    const found = presentSteps(moduleKey);
    if (!found.length) return;
    // the popover lives in <body>, outside the page, so it gets the module's colours directly
    const colours = RESULT_MODULES.find((m) => m.key === moduleKey) || {};
    const reduce = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    active.current?.destroy();
    const tour = driver({
      showProgress: true,
      progressText: '{{current}} de {{total}}',
      prevBtnText: 'Anterior',
      nextBtnText: 'Siguiente',
      doneBtnText: 'Listo',
      popoverClass: 'module-tour',
      animate: !reduce,
      smoothScroll: !reduce,
      overlayOpacity: 0.45,
      stagePadding: 8,
      stageRadius: 14,
      steps: found.map(({ step, element }) => ({
        element,
        popover: { title: step.title, description: step.text, side: step.side, align: step.align },
      })),
      onPopoverRender: (popover, { state }) => {
        popover.wrapper.style.setProperty('--tour-ink', colours.ink || '#0f2341');
        popover.wrapper.style.setProperty('--tour-tint', colours.tint || '#e3ecfa');
        popover.wrapper.style.setProperty('--tour-rung', colours.rung || '#4f8fd6');
        // a worded way out beside the small ×; the last step's "Listo" already is one
        if (state.activeIndex < found.length - 1) {
          const skip = document.createElement('button');
          skip.type = 'button';
          skip.className = 'module-tour__skip';
          skip.textContent = 'Omitir';
          skip.addEventListener('click', () => tour.destroy());
          popover.footerButtons.prepend(skip);
        }
      },
      // done, skipped or closed: it does not open by itself again
      onDestroyed: () => {
        if (userId) markSeen(seenKey(moduleKey, userId));
        active.current = null;
      },
    });
    active.current = tour;
    tour.drive();
  }, [moduleKey, userId]);

  // Checked after every render, not only when `ready` flips: the marks can show up later
  // (back from an open trait to the list, a map that mounts after the data).
  useEffect(() => {
    if (active.current || !ready || !userId || isSeen(seenKey(moduleKey, userId))) return;
    // only the "?" (or centred cards) on screen means there is nothing of the page to show yet
    if (!presentSteps(moduleKey).some(({ step }) => step.target && step.target !== 'help')) return;
    start();
  });

  useEffect(() => () => active.current?.destroy(), []);

  return { start };
};
