import assert from 'node:assert/strict';
import test from 'node:test';
import { allowsBrowserSpeechSynthesis, cancelBrowserSpeech, getBrowserSpeechSynthesis } from '../src/services/platform';

test('iOS never reads the Web Speech getter, including when cancelling', (t) => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  t.after(() => {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  });

  let reads = 0;
  let cancelled = false;
  const synth = { cancel() { cancelled = true; } };
  const runtimeWindow = {
    Capacitor: { getPlatform: () => 'ios' },
    get speechSynthesis() {
      reads++;
      return synth;
    },
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: runtimeWindow });

  assert.equal(allowsBrowserSpeechSynthesis(), false);
  assert.equal(getBrowserSpeechSynthesis(), undefined);
  cancelBrowserSpeech();
  assert.equal(reads, 0);

  runtimeWindow.Capacitor.getPlatform = () => 'web';
  assert.equal(getBrowserSpeechSynthesis(), synth);
  cancelBrowserSpeech();
  assert.equal(reads, 2);
  assert.equal(cancelled, true);
});
