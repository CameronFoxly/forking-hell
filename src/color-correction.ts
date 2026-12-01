import Phaser from 'phaser';
import { HUE_BLEND, HUE_BOUNDARIES, HUE_FAMILIES, neutralColor, NEUTRAL_COLOR } from './color';
import type { ColorCorrection } from './color';

const hueUniform = (family: typeof HUE_FAMILIES[number]) => `uHue[${HUE_FAMILIES.indexOf(family)}]`;
const shader = `
precision highp float;
uniform sampler2D uMainSampler;
uniform vec4 uHue;
uniform vec2 uTeal;
varying vec2 outTexCoord;
float blendHue(float before, float after, float blend) {
    float delta = after - before;
    if (delta > 180.0) delta -= 360.0; else if (delta < -180.0) delta += 360.0;
    return before + delta * blend;
}
vec2 familyCorrection(float hue) {
    ${HUE_BOUNDARIES.map(({ at, before, after }) => `if (hue < ${(at + HUE_BLEND).toFixed(1)}) {
        float blend = smoothstep(${(at - HUE_BLEND).toFixed(1)}, ${(at + HUE_BLEND).toFixed(1)}, hue);
        return vec2(blendHue(${hueUniform(before)}, ${hueUniform(after)}, blend),
            ${before === 'teal' ? '1.0 - blend' : after === 'teal' ? 'blend' : '0.0'});
    }`).join('\n    ')}
    return vec2(${hueUniform('red')}, 0.0);
}
void main() {
    vec4 source = texture2D(uMainSampler, outTexCoord);
    vec3 rgb = source.rgb;
    float low = min(rgb.r, min(rgb.g, rgb.b));
    float chroma = max(rgb.r, max(rgb.g, rgb.b)) - low;
    if (chroma < 0.000001) { gl_FragColor = source; return; }
    float hue = rgb.r >= rgb.g && rgb.r >= rgb.b ? (rgb.g - rgb.b) / chroma :
        rgb.g >= rgb.b ? (rgb.b - rgb.r) / chroma + 2.0 : (rgb.r - rgb.g) / chroma + 4.0;
    hue = mod(hue * 60.0 + 360.0, 360.0);
    vec2 correction = familyCorrection(hue);
    float value = low + chroma;
    float saturation = clamp(chroma / value * (1.0 + uTeal.y * correction.y / 100.0), 0.0, 1.0);
    float brightness = clamp(value * (1.0 + uTeal.x * correction.y / 100.0), 0.0, 1.0);
    chroma = brightness * saturation; low = brightness - chroma;
    float shifted = mod(hue + correction.x + 360.0, 360.0) / 60.0;
    float x = chroma * (1.0 - abs(mod(shifted, 2.0) - 1.0));
    vec3 corrected = shifted < 1.0 ? vec3(chroma, x, 0.0) : shifted < 2.0 ? vec3(x, chroma, 0.0) :
        shifted < 3.0 ? vec3(0.0, chroma, x) : shifted < 4.0 ? vec3(0.0, x, chroma) :
        shifted < 5.0 ? vec3(x, 0.0, chroma) : vec3(chroma, 0.0, x);
    gl_FragColor = vec4(corrected + low, source.a);
}`;

class HueController extends Phaser.Filters.Controller {
  settings: ColorCorrection = NEUTRAL_COLOR;
}
class HueNode extends Phaser.Renderer.WebGL.RenderNodes.BaseFilterShader {
  constructor(manager: Phaser.Renderer.WebGL.RenderNodes.RenderNodeManager) { super('ForkHue', manager, undefined, shader); }
  setupUniforms(controller: Phaser.Filters.Controller): void {
    if (!(controller instanceof HueController)) throw new Error('Color correction requires its hue controller.');
    this.programManager.setUniform('uHue', HUE_FAMILIES.map(family => controller.settings[family]));
    this.programManager.setUniform('uTeal', [controller.settings.tealBrightness, controller.settings.tealSaturation]);
  }
}
const nodes = new WeakSet<Phaser.Renderer.WebGL.RenderNodes.RenderNodeManager>();

export function attachColorCorrection(scene: Phaser.Scene) {
  const renderer = scene.game.renderer;
  if (!(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer)) throw new Error('Color correction requires the existing WebGL renderer.');
  if (!nodes.has(renderer.renderNodes)) {
    renderer.renderNodes.addNode('ForkHue', new HueNode(renderer.renderNodes)); nodes.add(renderer.renderNodes);
  }
  const controller = new HueController(scene.cameras.main, 'ForkHue');
  controller.active = false; controller.ignoreDestroy = true;
  // External camera filters run after internal CRT, including when CRT is toggled.
  const filters = scene.cameras.main.filters.external;
  const activate = (active: boolean) => {
    if (active === controller.active) return;
    controller.active = active;
    if (active) filters.add(controller); else filters.remove(controller);
  };
  scene.events.once('shutdown', () => { activate(false); controller.destroy(); });
  return {
    update(settings: ColorCorrection): void { controller.settings = settings; activate(!neutralColor(settings)); },
    get active(): boolean { return controller.active; },
  };
}
