import { describe, expect, it, vi } from 'vitest';
import { containerId, gtmNoscriptUrl, gtmSnippet } from './gtm';

describe('containerId', () => {
  it('accepts a real container id', () => {
    expect(containerId('GTM-MXT8BGKM')).toBe('GTM-MXT8BGKM');
  });

  it.each([undefined, '', 'G-GZZW14B84N', "GTM-X');alert(1)//"])('refuses %s', (raw) => {
    expect(containerId(raw)).toBeNull();
  });
});

describe('gtmSnippet', () => {
  function run() {
    const inserted: { async?: boolean; src?: string }[] = [];
    const firstScript = {
      parentNode: { insertBefore: vi.fn((node: object) => void inserted.push(node)) },
    };
    const doc = { getElementsByTagName: () => [firstScript], createElement: () => ({}) };
    const win: { dataLayer?: Record<string, unknown>[] } = {};
    new Function('window', 'document', gtmSnippet())(win, doc);
    return { inserted, win };
  }

  it('loads the container once, through our own domain', () => {
    const { inserted } = run();
    expect(inserted).toEqual([
      {
        async: true,
        src: 'https://load.data.kidcode.org.il/6uyxmqkxtqa.js?a5g=CBVJPz88QDU5JUw6LDogXhdMRlZaVwkWXBodHAgeCR1PHgYfRRgB',
      },
    ]);
  });

  it('pushes the gtm.js start event to the data layer', () => {
    const { win } = run();
    expect(win.dataLayer).toEqual([{ 'gtm.start': expect.any(Number), event: 'gtm.js' }]);
  });
});

describe('gtmNoscriptUrl', () => {
  it('points the noscript frame at our own domain', () => {
    expect(gtmNoscriptUrl('GTM-MXT8BGKM')).toBe('https://load.data.kidcode.org.il/ns.html?id=GTM-MXT8BGKM');
  });
});
