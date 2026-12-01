import assert from 'node:assert/strict';
import test from 'node:test';

class TestMedia extends EventTarget {
  currentTime = 0;
  seeking = false;
  paused = true;
  src = '';
  play(): Promise<void> {
    this.paused = false;
    this.dispatchEvent(new Event('play'));
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }
}

test('paragraphs use media without Web Audio and stop at the authored end', async (t) => {
  const media = new TestMedia();
  let tick: (() => void) | undefined;
  const stubs = {
    window: {
      setInterval(callback: () => void) { tick = callback; return 1; },
      clearInterval() { tick = undefined; },
    },
    Audio: class { constructor() { return media; } },
    localStorage: { getItem: () => null, removeItem: () => {} },
  };
  for (const [key, value] of Object.entries(stubs)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }

  const { audioEngine } = await import('../src/services/audioEngine');
  const [first, last] = audioEngine.getCues();
  const end = last.endMs! / 1000;
  audioEngine.playParagraphRange(first.sentenceId, last.sentenceId);
  assert.equal(media.currentTime, first.startMs! / 1000);
  assert.equal(media.paused, false);
  media.dispatchEvent(new Event('seeked'));
  media.currentTime = end - 0.001;
  tick!();
  assert.equal(media.paused, false);
  media.currentTime = end;
  tick!();
  assert.equal(media.paused, true);
  assert.equal(audioEngine.getState().paragraphStartSentenceId, null);
  assert.equal(audioEngine.getState().status, 'paused');
  assert.equal(tick, undefined);

  audioEngine.playParagraphRange(first.sentenceId, last.sentenceId);
  audioEngine.seekToMs(last.endMs! + 1000);
  media.dispatchEvent(new Event('seeked'));
  media.dispatchEvent(new Event('timeupdate'));
  assert.equal(media.paused, false);
  assert.equal(tick, undefined);

  audioEngine.playParagraphRange(first.sentenceId, last.sentenceId);
  audioEngine.pause();
  assert.equal(media.paused, true);
  assert.equal(tick, undefined);
});
