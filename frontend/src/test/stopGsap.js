import { afterAll } from 'vitest';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

// GSAP runs timers of its own (the ticker's next frame, ScrollTrigger's scroll sync). Stop them while the test
// file's window still exists, or one fires after jsdom is torn down and fails the whole run.
afterAll(() => {
  gsap.ticker.sleep();
  try {
    ScrollTrigger.disable(false, true);
  } catch {
    // ScrollTrigger never started in this file: it has no listeners or timer to stop
  }
});
