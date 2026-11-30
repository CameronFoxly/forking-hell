import { describe, expect, it } from 'vitest';
import { LESSONS, TutorialDemo } from '../src/tutorial';
import { CharacterAnimation, parseCharacterAtlas } from '../src/character';
import atlas from '../public/assets/octocat.json';

const visible = ['0:0', '0:1'];
const finish = (demo: TutorialDemo) => { while (!demo.finished) demo.step(visible); };
const seek = (demo: TutorialDemo, lesson: number) => {
  while (demo.lesson < lesson) { finish(demo); expect(demo.advance()).toBe(true); }
};

describe('continuous tutorial using real gameplay', () => {
  it('uses one short sentence per step while preserving the original curriculum', () => {
    for (const step of LESSONS) {
      expect(step.description.match(/[.!?]/g)).toHaveLength(1);
      expect(step.description.length).toBeLessThanOrEqual(60);
    }
    expect(LESSONS.map(step => step.description).join(' ')).toMatch(/UNSTAGED|ONLY STAGED/);
  });

  it('advances, freezes and reverses the same shot, then jumps safely across it', () => {
    const demo = new TutorialDemo();
    finish(demo);
    const shot = [...demo.game.shots.values()][0]!;
    const before = demo.game.shotPose(shot);
    demo.advance(); finish(demo);
    expect(demo.game.shotPose(shot)).toEqual(before);
    demo.advance(); finish(demo);
    expect(demo.game.shotPose(shot)!.x).toBeGreaterThan(before!.x);
    demo.advance();
    let gap = Infinity, above = false;
    while (!demo.finished) {
      demo.step(visible);
      const pose = demo.game.shotPose(shot)!;
      const next = pose.x - demo.game.player.x;
      if (gap > 0 && next <= 0) above = demo.game.playerWorldY > pose.y + 12;
      gap = next;
    }
    expect(above).toBe(true);
    demo.advance(); finish(demo);
    expect(demo.game.player.grounded).toBe(true);
    expect(demo.game.player.health).toBe(3);
  });

  it('preserves every full boundary and restores independent complete replay snapshots', () => {
    const animation = new CharacterAnimation(parseCharacterAtlas(atlas, 130, 135));
    const demo = new TutorialDemo(animation);
    for (let lesson = 0; lesson < LESSONS.length; lesson++) {
      const incoming = demo.game.clone(), incomingFrame = animation.snapshot();
      finish(demo);
      const outgoing = demo.game.clone(), outgoingFrame = animation.snapshot(), sameGame = demo.game;
      for (let n = 0; n < 180; n++) demo.step(visible);
      expect(demo.game).toEqual(outgoing); expect(animation.snapshot()).toEqual(outgoingFrame);
      demo.replay();
      expect(demo.lesson).toBe(lesson); expect(demo.game).not.toBe(sameGame);
      expect(demo.game).toEqual(incoming); expect(animation.snapshot()).toEqual(incomingFrame);
      finish(demo);
      expect(demo.game).toEqual(outgoing); expect(animation.snapshot()).toEqual(outgoingFrame);
      const nextGame = demo.game;
      expect(demo.advance()).toBe(lesson < LESSONS.length - 1);
      expect(demo.game).toBe(nextGame);
      expect(demo.game).toEqual(outgoing); expect(animation.snapshot()).toEqual(outgoingFrame);
    }
    expect(demo.game.coinCount).toBe(3);
    expect(demo.game.awarded.size).toBe(1);
    expect(demo.game.isConverted(0, demo.target)).toBe(true);
    expect(demo.game.isConverted(0, '0:0')).toBe(false);
    expect(demo.game.player.health).toBe(3);
  });

  it('does not skip unfinished steps and restores Previous from its true incoming state', () => {
    const demo = new TutorialDemo();
    expect(demo.advance()).toBe(false);
    finish(demo); demo.advance();
    const second = demo.game.clone();
    finish(demo); demo.advance(); demo.step(visible);
    demo.replay();
    expect(demo.lesson).toBe(1); expect(demo.game).toEqual(second);
    finish(demo); demo.replay(); expect(demo.lesson).toBe(1);
    demo.replay(); expect(demo.lesson).toBe(0);
    demo.replay(); expect(demo.lesson).toBe(0);
  });

  it('freezes both clocks and resumes held jumps without synthesizing another press', () => {
    const paused = new TutorialDemo(), reference = new TutorialDemo();
    seek(paused, 3); seek(reference, 3);
    for (let frame = 0; frame < reference.duration; frame++) {
      if (frame === 30) {
        expect(paused.input.jump).toBe(true);
        paused.setPaused(true);
        const clocks = [paused.game.time, paused.game.realTime, paused.frame];
        for (let n = 0; n < 120; n++) paused.step(visible);
        expect([paused.game.time, paused.game.realTime, paused.frame]).toEqual(clocks);
        paused.setPaused(false);
      }
      paused.step(visible); reference.step(visible);
      expect(paused.game.player).toEqual(reference.game.player);
      expect(paused.game.events).toEqual(reference.game.events);
    }
    expect(paused.game.events.filter(event => event === 'jump')).toHaveLength(1);
  });

  it('uses displayed fork coverage rather than inventing prerequisites', () => {
    const demo = new TutorialDemo();
    seek(demo, 5);
    while (!demo.finished) demo.step([], true);
    expect(demo.game.depth).toBe(1);
    expect([...demo.game.top.covered]).toEqual([]);
    expect(demo.game.jumpParticles).toHaveLength(0);
  });
});
