import Phaser from 'phaser';
import { COLORS } from './pixel';
import { BARREL, barrelContains, TURRET } from './turret';
import type { Vector } from './turret';

const rgb = (color: number): string => `vec3(${color >> 16 & 255}.0, ${color >> 8 & 255}.0, ${color & 255}.0) / 255.0`;
const FRAGMENT = `
precision highp float;
uniform sampler2D uAtlas;
uniform vec2 uAim;
uniform float uCharge;
uniform float uActivated;
varying vec2 outTexCoord;
bool barrel(vec2 p) {
  float along = abs(dot(p, uAim) - ${BARREL.center}.0);
  float across = abs(dot(p, vec2(-uAim.y, uAim.x)));
  return along < ${BARREL.halfLength} && across < ${BARREL.halfWidth} && along + across < ${BARREL.corner};
}
vec3 activated(vec3 color) {
  if (uActivated < 0.5) return color;
  if (distance(color, ${rgb(0x9b7ddd)}) < .001) return ${rgb(COLORS.cyan)};
  if (distance(color, ${rgb(0xb2a6e8)}) < .001) return ${rgb(COLORS.white)};
  if (distance(color, ${rgb(0x8d61d6)}) < .001) return ${rgb(COLORS.muted)};
  if (distance(color, ${rgb(0x7a38cb)}) < .001) return ${rgb(COLORS.shadow)};
  if (distance(color, ${rgb(0x2c1551)}) < .001) return ${rgb(COLORS.shadow)};
  return color;
}
void main() {
  vec2 pixel = floor(vec2(outTexCoord.x, 1.0 - outTexCoord.y) * ${TURRET.texture}.0);
  vec2 p = vec2(pixel.x - 16.0, 16.0 - pixel.y);
  vec4 color = vec4(0.0);
  if (barrel(p)) {
    float along = dot(p, uAim), across = dot(p, vec2(-uAim.y, uAim.x));
    vec3 fill = activated(${rgb(0x8d61d6)});
    if (along < -2.5) fill = activated(${rgb(0x7a38cb)});
    if (abs(along - 12.0) < .5 && abs(across) < 1.5)
      fill = mix(activated(${rgb(0x2c1551)}), ${rgb(0xff8182)}, uCharge);
    if (!barrel(p + vec2(0.0, 1.0))) fill = activated(${rgb(0x9b7ddd)});
    else if (!barrel(p - vec2(0.0, 1.0))) fill = activated(${rgb(0x7a38cb)});
    color = vec4(fill, 1.0);
  }
  vec2 local = pixel - 3.0;
  if (all(greaterThanEqual(local, vec2(0.0))) && all(lessThan(local, vec2(26.0)))) {
    vec2 uv = (local + .5) / vec2(104.0, 26.0);
    uv.y = 1.0 - uv.y;
    vec4 neutral = texture2D(uAtlas, uv);
    vec4 charged = texture2D(uAtlas, uv + vec2(.25, 0.0));
    if (neutral.a > .5) color = vec4(mix(activated(neutral.rgb), activated(charged.rgb), uCharge), 1.0);
  }
  gl_FragColor = color;
}`;

type Surface = { target: Phaser.GameObjects.RenderTexture; image: Phaser.GameObjects.Image; key: string };

export class TurretRenderer {
  private readonly shader: Phaser.GameObjects.Shader;
  private readonly surfaces: Surface[] = [];
  private aim: Vector = { x: -1, y: 0 };
  private charge = 0;
  private activated = false;
  constructor(scene: Phaser.Scene, private readonly pixels: ImageData) {
    const texture = scene.textures.get('shooter');
    if (pixels.width !== 104 || pixels.height !== 26) throw new Error('Turret artwork must be the supplied 104 x 26 sheet.');
    for (let n = 0; n < 4; n++) {
      const name = `shooter_01 ${n}.aseprite`, frame = texture.get(name);
      if (frame.name !== name || frame.cutX !== n * 26 || frame.cutY !== 0 || frame.width !== 26 || frame.height !== 26)
        throw new Error(`Turret atlas frame ${n} must be an untrimmed 26 x 26 rectangle.`);
    }
    for (let y = 0; y < 26; y++) for (let x = 0; x < 26; x++) {
      const alpha = (offset: number): number => pixels.data[(y * 104 + x + offset) * 4 + 3]!;
      if (![0, 255].includes(alpha(0)) || alpha(0) !== alpha(26) || alpha(52) !== alpha(78) ||
        (alpha(52) > 0) !== barrelContains(x - 13, 13 - y, { x: -1, y: 0 }))
        throw new Error('Turret art does not match the paired base silhouettes and procedural barrel.');
    }
    this.shader = new Phaser.GameObjects.Shader(scene, {
      name: 'ForkTurret', fragmentSource: FRAGMENT,
      setupUniforms: (setUniform: (name: string, value: number | number[]) => void) => {
        setUniform('uAtlas', 0); setUniform('uAim', [this.aim.x, this.aim.y]);
        setUniform('uCharge', this.charge); setUniform('uActivated', Number(this.activated));
      },
    }, 16, 16, TURRET.texture, TURRET.texture, ['shooter']);
  }
  draw(index: number, aim: Vector, charge: number, activated: boolean): Phaser.GameObjects.Image {
    let surface = this.surfaces[index];
    if (!surface) {
      const target = new Phaser.GameObjects.RenderTexture(this.shader.scene, 0, 0, TURRET.texture, TURRET.texture).setOrigin(0);
      target.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
      surface = { target, image: new Phaser.GameObjects.Image(this.shader.scene, 0, 0, target.texture), key: '' };
      this.surfaces.push(surface);
    }
    const key = `${aim.x}/${aim.y}/${charge}/${activated}`;
    if (key !== surface.key) {
      this.aim = aim; this.charge = charge; this.activated = activated;
      surface.target.clear().draw(this.shader).render();
      surface.key = key;
    }
    return surface.image;
  }
  opaque(x: number, y: number, aim: Vector): boolean {
    const bx = x - 3, by = y - 3;
    return (bx >= 0 && bx < 26 && by >= 0 && by < 26 && this.pixels.data[(by * 104 + bx) * 4 + 3]! > 0) ||
      barrelContains(x - 16, 16 - y, aim);
  }
  destroy(): void {
    this.shader.destroy();
    for (const { target, image } of this.surfaces) { image.destroy(); target.destroy(); }
  }
}
