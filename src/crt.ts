import Phaser from 'phaser';
import { MONITOR_FIT, MONITOR_RADIUS, monitorUniforms } from './crt-math';
import type { EffectView } from './crt-math';
import type { Tuning } from './tuning';
import type { StartupFrame } from './startup';

// MainMenuPP formulas adapted under MIT; see public/bug-bash-shader-LICENSE.txt.
const STARTUP_SHADER = `
precision highp float;
uniform sampler2D uMainSampler;
uniform vec2 uResolution;
uniform vec3 uBoot;
uniform vec2 uFlash;
varying vec2 outTexCoord;
float parabola(float x) { return 1.0 - pow(2.0 * x - 1.0, 2.0); }
void main() {
    float cells = floor(mix(2.0, 15.0, uBoot.z));
    cells = (cells > 14.0 ? 100.0 : cells) * 20.0;
    vec2 grid = uResolution / min(uResolution.x, uResolution.y) * cells;
    vec2 uv = floor(outTexCoord * grid) / grid + 0.5 / cells;
    vec2 at = uv * uResolution - 0.5;
    vec2 origin = (floor(at) + 0.5) / uResolution;
    vec2 stepUV = 1.0 / uResolution;
    vec3 a = mix(texture2D(uMainSampler, origin).rgb, texture2D(uMainSampler, origin + vec2(stepUV.x, 0.0)).rgb, fract(at.x));
    vec3 b = mix(texture2D(uMainSampler, origin + vec2(0.0, stepUV.y)).rgb, texture2D(uMainSampler, origin + stepUV).rgb, fract(at.x));
    float hidden = 1.0 - smoothstep(0.0, 0.1, uBoot.x * 1.1 - abs(outTexCoord.y - 0.5) * 2.0);
    vec3 color = mix(a, b, fract(at.y)) * uBoot.y * (1.0 - hidden);
    float y = abs(outTexCoord.y - 0.5);
    float narrow = 1.0 - smoothstep(0.0, 0.01 + 0.4 * uFlash.x * (1.0 - uFlash.y), y);
    float broad = 1.0 - smoothstep(0.0, 0.11, y);
    float spot = 1.0 - smoothstep(0.0, 0.1, length(outTexCoord - 0.5));
    float flash = (mix(broad, narrow, parabola(uFlash.x)) + spot * (1.0 - uFlash.y) + parabola(uFlash.y)) * hidden;
    gl_FragColor = vec4(color + flash * flash, 1.0);
}`;

const LIGHT_SHADER = `
precision highp float;
#pragma phaserTemplate(fragmentDefine)
uniform sampler2D uMainSampler;
uniform vec2 uStep;
varying vec2 outTexCoord;
vec3 lightAt(vec2 uv) {
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec3(0.0);
    return texture2D(uMainSampler, uv).rgb;
}
void main() {
    vec3 color = vec3(0.0);
#if DOWNSAMPLE
    for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++)
        color += lightAt(outTexCoord + (vec2(float(x), float(y)) - 1.5) * uStep * 0.25) / 16.0;
#else
    color = lightAt(outTexCoord) * 0.227027;
    color += (lightAt(outTexCoord + uStep) + lightAt(outTexCoord - uStep)) * 0.1945946;
    color += (lightAt(outTexCoord + uStep * 2.0) + lightAt(outTexCoord - uStep * 2.0)) * 0.1216216;
    color += (lightAt(outTexCoord + uStep * 3.0) + lightAt(outTexCoord - uStep * 3.0)) * 0.054054;
    color += (lightAt(outTexCoord + uStep * 4.0) + lightAt(outTexCoord - uStep * 4.0)) * 0.016216;
#endif
    gl_FragColor = vec4(color, 1.0);
}`;

export const CRT_SHADER = `
precision highp float;
#pragma phaserTemplate(fragmentDefine)
uniform sampler2D uMainSampler;
uniform sampler2D uLightSampler;
uniform vec2 uLightSize;
uniform float uMonitor;
uniform float uReflection;
uniform vec2 uResolution;
uniform vec2 uCssSize;
uniform float uOptical;
uniform float uScanline;
uniform float uScanPeriod;
uniform float uGlow;
uniform float uGlowRadius;
uniform float uThreshold;
uniform float uCurvature;
uniform float uHud;
uniform float uSplash;
varying vec2 outTexCoord;
float screenDistance(vec2 uv) {
    vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
    vec2 q = abs((uv - 0.5) * aspect) - (aspect * 0.5 - ${MONITOR_RADIUS});
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${MONITOR_RADIUS};
}
vec4 source(vec2 uv) {
    if (screenDistance(uv) > 0.0) return vec4(0.0);
    return texture2D(uMainSampler, uv);
}
vec3 reflectedLight(vec2 uv) {
    vec2 at = uv * uLightSize - 0.5, origin = (floor(at) + 0.5) / uLightSize, texel = 1.0 / uLightSize;
    vec3 a = mix(texture2D(uLightSampler, origin).rgb, texture2D(uLightSampler, origin + vec2(texel.x, 0.0)).rgb, fract(at.x));
    vec3 b = mix(texture2D(uLightSampler, origin + vec2(0.0, texel.y)).rgb, texture2D(uLightSampler, origin + texel).rgb, fract(at.x));
    return max(vec3(0.0), mix(a, b, fract(at.y)) - 0.025);
}
vec3 cabinet(vec2 uv, float distance) {
    float t = clamp(distance / 0.035, 0.0, 1.0);
    vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
    vec2 point = (uv - 0.5) * aspect;
    vec2 corner = max(abs(point) - (aspect * 0.5 - ${MONITOR_RADIUS}), 0.00001);
    vec2 normal = normalize(corner) * sign(point);
    vec2 edge = uv - normal * max(distance, 0.0) / aspect;
    vec3 light = reflectedLight(edge - normal * (0.018 + t * 0.055) / aspect);
    float face = smoothstep(0.0, 0.18, t) * (1.0 - smoothstep(0.66, 1.0, t));
    float shade = 0.78 - normal.y * 0.14 - normal.x * 0.08;
    vec3 material = mix(vec3(0.007, 0.007, 0.009), vec3(0.047, 0.046, 0.052), smoothstep(0.08, 0.88, t)) * shade;
    material += vec3(0.015) * (1.0 - smoothstep(0.0, 0.06, abs(t - 0.87)));
    return material + light * face * 2.8 * uReflection;
}
vec3 emission(vec2 uv) {
    if (uThreshold >= 1.0) return vec3(0.0);
    vec3 color = source(uv).rgb;
    return color * smoothstep(uThreshold, min(1.0, uThreshold + 0.15), max(color.r, max(color.g, color.b)));
}
vec3 glowRing(vec2 uv, vec2 offset) {
    return (emission(uv + vec2(offset.x, 0.0)) + emission(uv - vec2(offset.x, 0.0)) +
        emission(uv + vec2(0.0, offset.y)) + emission(uv - vec2(0.0, offset.y))) * 0.25;
}
void main() {
    vec2 uv = outTexCoord;
    if (uMonitor < 0.5) { gl_FragColor = texture2D(uMainSampler, uv); return; }
    float worldBand = smoothstep(0.27, 0.31, uv.y) * (1.0 - smoothstep(0.83, 0.87, uv.y));
    float treatment = mix(uHud, 1.0, worldBand * (1.0 - uSplash));
    vec2 p = (uv * 2.0 - 1.0) / ${MONITOR_FIT};
    float radius2 = dot(p, p) * 0.5;
    vec2 warped = 0.5 + p * 0.5 * (1.0 + uCurvature * radius2 * treatment);
    float distance = screenDistance(warped), aa = 1.2 / uResolution.y;
    if (distance > 0.035 + aa) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    vec3 bevel = vec3(0.0);
    if (distance > -aa) bevel = cabinet(warped, distance) * (1.0 - smoothstep(0.035 - aa, 0.035 + aa, distance));
    if (distance > aa) { gl_FragColor = vec4(bevel, 1.0); return; }
    vec2 radial = p * uCssSize / length(uCssSize);
    vec2 separation = radial * radius2 * uOptical * treatment / uCssSize;
    vec4 center = source(warped);
    vec3 color = center.rgb;
    if (uOptical > 0.0 && treatment > 0.0) {
        vec2 shift = separation * uResolution;
        float distance = max(abs(shift.x), abs(shift.y));
        vec2 stride = separation / max(distance, 0.00001);
        // Wide settings compile separately, keeping the default path at seven samples.
#if WIDE_OPTICAL
        float whole = floor(distance);
        vec3 nearColor = vec3(source(warped + stride * whole).r, center.g, source(warped - stride * whole).b);
        color.r = mix(nearColor.r, source(warped + stride * (whole + 1.0)).r, fract(distance));
        color.b = mix(nearColor.b, source(warped - stride * (whole + 1.0)).b, fract(distance));
#else
        color.r = mix(center.r, source(warped + stride).r, distance);
        color.b = mix(center.b, source(warped - stride).b, distance);
#endif
    }
    if (uGlow > 0.0) {
    vec2 stepUV = vec2(uGlowRadius) / uResolution;
    vec3 glow = glowRing(warped, stepUV);
#if WIDE_GLOW
    vec3 softGlow = glowRing(warped, stepUV / 3.0) * 0.5 +
        glowRing(warped, stepUV * 2.0 / 3.0) / 3.0 + glow / 6.0;
    glow = mix(glow, softGlow, min(1.0, (uGlowRadius - 3.0) / 3.0));
#endif
    color += (1.0 - color) * glow * uGlow * treatment;
    }
    float line = 0.5 + 0.5 * cos(6.28318530718 * (uv.y * uResolution.y - 0.5) / uScanPeriod);
    color *= 1.0 - uScanline * treatment * line;
    gl_FragColor = vec4(mix(color, bevel, smoothstep(-aa, aa, distance)), 1.0);
}`;

class CrtController extends Phaser.Filters.Controller {
  uniforms: ReturnType<typeof monitorUniforms> | null = null;
  startup: StartupFrame | null = null;
  light: Phaser.Renderer.WebGL.Wrappers.WebGLTextureWrapper | null = null;
  lightSize = [1, 1];
  lightStep = [0, 0];
}
class StartupNode extends Phaser.Renderer.WebGL.RenderNodes.BaseFilterShader {
  constructor(manager: Phaser.Renderer.WebGL.RenderNodes.RenderNodeManager) { super('ForkStartup', manager, undefined, STARTUP_SHADER); }
  setupUniforms(controller: Phaser.Filters.Controller): void {
    if (!(controller instanceof CrtController) || !controller.startup || !controller.uniforms) throw new Error('Startup requires a valid frame.');
    const frame = controller.startup;
    this.programManager.setUniform('uResolution', controller.uniforms.resolution);
    this.programManager.setUniform('uBoot', [frame.reveal, frame.brightness, frame.pixels]);
    this.programManager.setUniform('uFlash', [frame.shape, frame.pulse]);
  }
}
class LightNode extends Phaser.Renderer.WebGL.RenderNodes.BaseFilterShader {
  constructor(manager: Phaser.Renderer.WebGL.RenderNodes.RenderNodeManager, downsample: boolean) {
    super(downsample ? 'ForkLightDownsample' : 'ForkLightBlur', manager, undefined, LIGHT_SHADER, [{
      name: `light-${Number(downsample)}`, additions: { fragmentDefine: `#define DOWNSAMPLE ${Number(downsample)}` },
    }]);
  }
  setupUniforms(controller: Phaser.Filters.Controller): void {
    if (!(controller instanceof CrtController)) throw new Error('Cabinet lighting requires a CRT controller.');
    this.programManager.setUniform('uStep', controller.lightStep);
  }
}
class CrtNode extends Phaser.Renderer.WebGL.RenderNodes.BaseFilterShader {
  private readonly startup: StartupNode;
  private readonly downsample: LightNode;
  private readonly blur: LightNode;
  constructor(manager: Phaser.Renderer.WebGL.RenderNodes.RenderNodeManager) {
    super('ForkCrt', manager, undefined, CRT_SHADER, [{
      name: 'crt-range-00', tags: ['crt-range'], additions: { fragmentDefine: '#define WIDE_OPTICAL 0\n#define WIDE_GLOW 0' },
    }]);
    this.startup = new StartupNode(manager); this.downsample = new LightNode(manager, true); this.blur = new LightNode(manager, false);
    manager.addNode('ForkStartup', this.startup); manager.addNode('ForkLightDownsample', this.downsample); manager.addNode('ForkLightBlur', this.blur);
  }
  run(controller: Phaser.Filters.Controller, input: Phaser.Renderer.WebGL.DrawingContext,
    output?: Phaser.Renderer.WebGL.DrawingContext, padding?: Phaser.Geom.Rectangle): Phaser.Renderer.WebGL.DrawingContext {
    if (!(controller instanceof CrtController) || !controller.uniforms) throw new Error('CRT requires a viewport.');
    const source = controller.startup?.active ? this.startup.run(controller, input) : input;
    if (!controller.uniforms.active) return super.run(controller, source, output, padding);
    const pool = this.manager.renderer.drawingContextPool;
    const width = Math.min(320, Math.ceil(source.width / 4)), height = Math.max(1, Math.round(width * source.height / source.width));
    source.lock(this);
    let light: Phaser.Renderer.WebGL.DrawingContext | null = null;
    try {
      controller.lightSize = [width, height]; controller.lightStep = [1 / width, 1 / height];
      light = this.downsample.run(controller, source, pool.get(width, height));
      for (let pass = 0; pass < 2; pass++) {
        controller.lightStep = [1 / width, 0]; light = this.blur.run(controller, light);
        controller.lightStep = [0, 1 / height]; light = this.blur.run(controller, light);
      }
      controller.light = light.texture;
      return super.run(controller, source, output, padding);
    } finally {
      controller.light = null;
      source.unlock(this, true); light?.release();
    }
  }
  setupTextures(controller: Phaser.Filters.Controller, textures: Phaser.Renderer.WebGL.Wrappers.WebGLTextureWrapper[]): void {
    if (!(controller instanceof CrtController)) throw new Error('CRT requires a valid controller.');
    this.programManager.setUniform('uLightSampler', 1);
    textures.push(controller.light ?? textures[0]!);
  }
  updateShaderConfig(controller: Phaser.Filters.Controller): void {
    if (!(controller instanceof CrtController) || !controller.uniforms) throw new Error('CRT controller has not received a viewport.');
    const u = controller.uniforms;
    const optical = Number(u.optical * Math.max(...u.resolution) / Math.hypot(...u.cssSize) > 1);
    const glow = Number(u.glow > 0 && u.glowRadius > 3);
    const variant = this.programManager.getAdditionsByTag('crt-range')[0]!;
    variant.name = `crt-range-${optical}${glow}`;
    variant.additions = { fragmentDefine: `#define WIDE_OPTICAL ${optical}\n#define WIDE_GLOW ${glow}` };
  }
  setupUniforms(controller: Phaser.Filters.Controller): void {
    if (!(controller instanceof CrtController) || !controller.uniforms) throw new Error('CRT controller has not received a viewport.');
    const u = controller.uniforms;
    for (const [key, value] of Object.entries({
      uResolution: u.resolution, uCssSize: u.cssSize, uOptical: u.optical,
      uScanline: u.scanline, uScanPeriod: u.scanPeriod, uGlow: u.glow,
      uGlowRadius: u.glowRadius, uThreshold: u.threshold, uCurvature: u.curvature, uHud: u.hud, uSplash: u.splash,
      uMonitor: Number(u.active), uLightSize: controller.lightSize, uReflection: u.reflection,
    })) this.programManager.setUniform(key, value);
  }
}
const nodes = new WeakMap<Phaser.Renderer.WebGL.RenderNodes.RenderNodeManager, CrtNode>();

export const CRT_BUDGET_NOTICE = 'CRT monitor effects are off at this canvas size to stay within the GPU budget. World pixels and motion effects are unchanged. Reduce the viewport size to restore CRT.';

export function attachCrt(scene: Phaser.Scene, report: (message: string) => void = console.warn, clearReport?: (message: string) => void) {
  const renderer = scene.game.renderer;
  if (!(renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer)) throw new Error('CRT effects require the existing WebGL renderer.');
  if (!nodes.has(renderer.renderNodes)) {
    const node = new CrtNode(renderer.renderNodes); renderer.renderNodes.addNode('ForkCrt', node); nodes.set(renderer.renderNodes, node);
  }
  const controller = new CrtController(scene.cameras.main, 'ForkCrt');
  controller.active = false; controller.ignoreDestroy = true;
  const filters = scene.cameras.main.filters.internal;
  const maxDimension = Math.min(4096, Number(renderer.gl.getParameter(renderer.gl.MAX_TEXTURE_SIZE)));
  let suspended = false, warned = false, budgetBlocked = false;
  const activate = (active: boolean): void => {
    if (controller.active === active) return;
    controller.active = active;
    if (active) filters.add(controller); else filters.remove(controller);
  };
  scene.events.once('shutdown', () => { activate(false); controller.destroy(); });
  return {
    update(config: Tuning['crt'], view: EffectView, startup?: StartupFrame): void {
      controller.uniforms = monitorUniforms(config, view);
      controller.startup = startup ?? null;
      const fits = view.width <= maxDimension && view.height <= maxDimension && view.width * view.height <= 3840 * 2160;
      budgetBlocked = !fits && (!!config.enabled || !!startup?.active);
      if (budgetBlocked && !warned) {
        report(CRT_BUDGET_NOTICE);
        warned = true;
      }
      if (!budgetBlocked && warned) { clearReport?.(CRT_BUDGET_NOTICE); warned = false; }
      activate(!suspended && fits && (controller.uniforms.active || !!startup?.active));
    },
    suspend(): void { suspended = true; activate(false); },
    get active(): boolean { return controller.active && !!controller.uniforms?.active; },
    get lightSize(): number[] { return controller.lightSize; },
    get budgetBlocked(): boolean { return budgetBlocked; },
    get uniforms(): ReturnType<typeof monitorUniforms> | null { return controller.uniforms; },
  };
}
