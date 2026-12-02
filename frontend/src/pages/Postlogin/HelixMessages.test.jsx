import React, { act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HelixMessages from './HelixMessages';

vi.mock('@/components/ui/text-decoder', () => ({ default: ({ text }) => <span className="decoded">{text}</span> }));
vi.mock('@/components/Genomin/GenominMascot', () => ({ default: ({ pose }) => <i className="genomin-mascot" data-pose={pose} /> }));

let root, box;
afterEach(() => {
  act(() => root?.unmount());
  box?.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const mount = () => {
  box = document.createElement('div');
  box.innerHTML = '<img class="dna-helix__frame" src="/dna-dashboard/rest_0.webp">';
  document.body.appendChild(box);
  const stage = createRef();
  stage.current = box;
  const host = document.createElement('div');
  box.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<HelixMessages root={stage} moduleKey="traits" readings={['Tienes 12 rasgos leídos.']} rung="#4f8fd6" />));
};

describe('HelixMessages on the phone', () => {
  it('says the line at once from the Genomin at the foot of the screen, with no second Genomin on the slip', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', (q) => ({ matches: q === '(max-width: 860px)' }));
    vi.stubGlobal('requestAnimationFrame', () => 0);
    mount();
    await act(async () => vi.advanceTimersByTimeAsync(4000));
    const cap = box.querySelector('.hxm__cap');
    expect(cap.querySelector('.decoded')?.textContent).toBe('Tienes 12 rasgos leídos.');
    expect(cap.querySelector('.hxm__typing')).toBeNull();
    expect(cap.querySelector('.genomin-mascot')).toBeNull();
    expect(cap.hasAttribute('data-phone')).toBe(true);
  });
});
