import type Phaser from 'phaser';
import { CharacterAnimation, parseCharacterAtlas } from './character';
import { COIN_ART } from './coin-appearance';
import type { Tuning } from './tuning';

export function preloadGameArt(scene: Phaser.Scene): void {
  const base = `${import.meta.env.BASE_URL}assets/`;
  scene.load.image('octocat', `${base}octocat.png`);
  scene.load.image('octocat-lighting', `${base}octocat-lighting.png`);
  scene.load.json('octocat-atlas', `${base}octocat.json`);
  for (const key of ['hazards', 'shooter', 'jumper', 'copilot'])
    scene.load.atlas(key, `${base}${key}.png`, `${base}${key}.json`);
  scene.load.spritesheet('walker', `${base}walker.png`, { frameWidth: 26, frameHeight: 26 });
  scene.load.spritesheet('coin', `${base}coin.png`, { frameWidth: COIN_ART.width, frameHeight: COIN_ART.height });
  scene.load.image('coin-static', `${base}coin-static.png`);
}

export function createGameCharacter(scene: Phaser.Scene, settings: Tuning['character']): CharacterAnimation {
  const texture = scene.textures.get('octocat'), image = texture.getSourceImage();
  const atlas = parseCharacterAtlas(scene.cache.json.get('octocat-atlas'), image.width, image.height);
  for (const frames of Object.values(atlas))
    for (const frame of frames) texture.add(frame.key, 0, frame.x, frame.y, frame.w, frame.h);
  return new CharacterAnimation(atlas, settings);
}
