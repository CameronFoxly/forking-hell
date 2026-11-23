import { test as base, expect } from '@playwright/test';

export function muteTestAudio(): void {
  const connect = AudioNode.prototype.connect;
  function silentConnect(this: AudioNode, destination: AudioNode, output?: number, input?: number): AudioNode;
  function silentConnect(this: AudioNode, destination: AudioParam, output?: number): void;
  function silentConnect(this: AudioNode, destination: AudioNode | AudioParam, output?: number, input?: number): AudioNode | void {
    if (destination instanceof AudioDestinationNode) return destination;
    return Reflect.apply(connect, this, destination instanceof AudioParam ? [destination, output] : [destination, output, input]);
  }
  AudioNode.prototype.connect = silentConnect;
}

export const test = base.extend<{ silentAudio: void }>({
  silentAudio: [async ({ context }, use) => {
    // Keep the game/audio graph running, but never connect disposable test
    // contexts to speakers. No production settings or saved preferences change.
    await context.addInitScript(muteTestAudio);
    await use();
  }, { auto: true }],
});
export { expect };
