import { afterEach, describe, expect, it, vi } from 'vitest';
import { printLabel } from './printLabel';

const frame = () => document.querySelector('iframe.print-label-frame');

describe('printLabel', () => {
  let afterPrint;
  const fakeWindow = {
    focus: vi.fn(),
    print: vi.fn(),
    addEventListener: vi.fn((type, handler) => { if (type === 'afterprint') afterPrint = handler; }),
  };

  afterEach(() => {
    vi.restoreAllMocks();
    frame()?.remove();
    afterPrint = undefined;
  });

  it('prints from a hidden frame in the page, without a pop-up that closes itself', () => {
    const open = vi.spyOn(window, 'open');
    vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue(fakeWindow);

    printLabel('GX-09F3AA69', 'Ana Pérez');

    expect(open).not.toHaveBeenCalled();
    expect(frame().contentDocument.body.textContent).toContain('GX-09F3AA69');
    expect(frame().contentDocument.body.textContent).toContain('Ana Pérez');
    expect(fakeWindow.print).toHaveBeenCalledOnce();

    // the frame stays while the print dialog is open and goes once printing ends
    expect(frame()).not.toBeNull();
    afterPrint();
    expect(frame()).toBeNull();
  });

  it('does nothing without a Sample ID', () => {
    printLabel('', 'Ana');
    expect(frame()).toBeNull();
  });
});
