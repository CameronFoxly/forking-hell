import { describe, expect, it } from 'vitest';
import { LESSONS, TutorialDemo } from '../src/tutorial';
import { DEFAULTS } from '../src/tuning';

describe('scripted tutorial using real gameplay', () => {
  it('moves one emitted shot forward, holds it, reverses it, then jumps safely across it', () => {
    const demo = new TutorialDemo();
    const positions = new Map<number, { id: string; x: number; playerX: number }>();
    let crossedAbove = false, previousGap = Infinity;
    for (let n = 0; n < demo.duration; n++) {
      demo.step([demo.target]);
      const shot = [...demo.game.shots.values()][0], pose = shot && demo.game.shotPose(shot);
      if (pose) {
        const gap = pose.x - demo.game.player.x;
        if (previousGap > 0 && gap <= 0) crossedAbove = demo.game.playerWorldY > pose.y + 12;
        previousGap = gap;
        if ([69, 100, 123, 141].includes(demo.frame)) positions.set(demo.frame, { id: shot!.id, x: pose.x, playerX: demo.game.player.x });
      }
      expect(demo.game.player.health).toBe(3);
    }
    expect(positions.size).toBe(4);
    expect(positions.get(69)).toEqual(positions.get(100));
    expect(positions.get(100)).toEqual(positions.get(123));
    expect(positions.get(141)!.id).toBe(positions.get(69)!.id);
    expect(positions.get(141)!.x).toBeGreaterThan(positions.get(123)!.x);
    expect(positions.get(141)!.playerX).toBeLessThan(positions.get(123)!.playerX);
    expect(crossedAbove).toBe(true);
    expect(demo.game.player.grounded).toBe(true);
  });

  it('plays each lesson once, holds its result, and replays with clean real transactions', () => {
    const demo = new TutorialDemo();
    for (let lesson = 0; lesson < LESSONS.length; lesson++) {
      if (lesson) expect(demo.advance()).toBe(true);
      for (let loop = 0; loop < 3; loop++) {
        const start = demo.game;
        for (let n = 0; n < demo.duration + 3; n++) {
          demo.step([demo.target]);
          expect(demo.game.player.health).toBe(3);
          expect(demo.game.branches.length).toBeLessThanOrEqual(2);
          expect(demo.game.shots.size).toBeLessThanOrEqual(1);
        }
        expect(demo.finished).toBe(true);
        if (lesson >= 1 && lesson <= 2) expect(start.top.covered.has(demo.target)).toBe(true);
        if (lesson === 2) expect(start.top.staged.has(demo.target)).toBe(true);
        if (lesson >= 3) { expect(start.awarded.size).toBe(1); expect(start.isConverted(0, demo.target)).toBe(true); }
        if (lesson === 4) expect(start.coinCount).toBe(3);
        const held = [demo.frame, start.time, start.realTime, start.coinCount];
        for (let n = 0; n < 180; n++) demo.step([demo.target]);
        expect([demo.frame, start.time, start.realTime, start.coinCount]).toEqual(held);
        demo.replay();
        expect(demo.lesson).toBe(lesson);
        expect(demo.frame).toBe(0);
        expect(demo.game).not.toBe(start);
      }
    }
    expect(demo.advance()).toBe(false);
    expect(demo.game.config).toEqual(DEFAULTS);
  });

  it('establishes each next lesson from any playback position and suspends both clocks on pause', () => {
    for (const steps of [0, 1, 50, 180]) {
      const demo = new TutorialDemo();
      for (let lesson = 0; lesson < LESSONS.length; lesson++) {
        if (lesson) demo.advance();
        for (let n = 0; n < steps; n++) demo.step([demo.target], true);
        demo.setPaused(true);
        const before = [demo.frame, demo.game.realTime, demo.game.time];
        for (let n = 0; n < 30; n++) demo.step([demo.target]);
        expect([demo.frame, demo.game.realTime, demo.game.time]).toEqual(before);
        demo.setPaused(false);
        expect(demo.game.jumpParticles).toHaveLength(0);
      }
    }
  });

  it('uses active playback time for Replay versus Previous, including pause and the exact one-second boundary', () => {
    const demo = new TutorialDemo();
    demo.replay(); expect(demo.lesson).toBe(0);
    demo.advance(); demo.advance();
    demo.step([demo.target]);
    for (let n = 0; n < 59; n++) demo.step([demo.target]);
    demo.setPaused(true);
    for (let n = 0; n < 120; n++) demo.step([demo.target]);
    demo.setPaused(false);
    expect(demo.elapsed).toBeLessThan(1);
    demo.replay(); expect(demo.lesson).toBe(1);
    for (let n = 0; n < 60; n++) demo.step([demo.target]);
    expect(demo.elapsed).toBe(1);
    demo.replay(); expect(demo.lesson).toBe(1);
    demo.replay(); expect(demo.lesson).toBe(0);
  });
  it('resumes a held scripted jump without creating an extra press or changing its trajectory', () => {
    const paused = new TutorialDemo(), reference = new TutorialDemo();
    for (let frame = 0; frame < reference.duration; frame++) {
      if (frame === 211) {
        expect(paused.input.jump).toBe(true);
        paused.setPaused(true);
        for (let n = 0; n < 60; n++) paused.step([paused.target]);
        paused.setPaused(false);
      }
      paused.step([paused.target]); reference.step([reference.target]);
      expect(paused.game.player).toEqual(reference.game.player);
      expect(paused.game.events).toEqual(reference.game.events);
    }
    expect(paused.game.events.filter(event => event === 'jump')).toHaveLength(1);
  });

  it('never invents visible coverage while preparing a lesson', () => {
    const demo = new TutorialDemo();
    demo.advance(); demo.advance();
    for (let n = 0; n < 10; n++) demo.step([]);
    expect(demo.prepared).toBe(false);
    expect(demo.game.depth).toBe(0);
    demo.step([demo.target]);
    expect(demo.prepared).toBe(true);
    expect([...demo.game.top.covered]).toEqual([demo.target]);
  });
});
