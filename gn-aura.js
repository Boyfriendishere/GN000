// Aura Clash UI <aura-button> <aura-toast> <aura-meter> <aura-input> <aura-tabs> · MIT · Copyright (c) 2026 Justin Finkelman · https://github.com/finktheartist/aura-clash-ui
// Custom GN000 build from aura-clash-ui@5097316 src: entry imports those five controls only (src/controls/<name>.js).
// Patch: in twos motion, aura-gl.js render() and vfx-engine.js render() skip the redraw until the 12 fps frame changes.
// Patch: aura-tabs markup has a fourth tab button (upstream ships three).
var Xe=`#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`,Ct=`#version 300 es
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform float uDpr;
uniform float uDark;     // 0.0 = warm paper light, 1.0 = midnight dojo dark
uniform int uMode;       // 0=flameBar, 1=spectralRing, 2=kiAura, 3=beamClash, 4=sealVortex, 5=burstFlare
uniform vec4 uBox;       // cx, cy, hw, hh (CSS px, y-down)
uniform float uRad;      // corner radius (CSS px)
uniform float uLit;      // global visibility 0..1
uniform float uLevel;    // intensity / progress 0..3
uniform float uHeight;   // flame/aura reach (CSS px)
uniform float uSpeed;    // animation speed multiplier
uniform float uParam1;   // mode-specific
uniform float uParam2;   // mode-specific
uniform float uParam3;   // mode-specific
uniform vec3 uOuter;
uniform vec3 uMid;
uniform vec3 uCore;
uniform vec3 uRim;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outBloom;

// --- Clean isotropic 2D Simplex Noise ---
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                     -0.577350269189626, 0.024390243902439);
  vec2 i  = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

const mat2 ROT = mat2(0.80, 0.60, -0.60, 0.80);

// Smooth 2-octave painterly noise (sculptural anime silhouettes, ZERO pixel grit!)
float fbm2(vec2 p) {
  float f = 0.64 * (snoise(p) * 0.5 + 0.5);
  p = ROT * p * 2.02 + vec2(11.3, 7.1);
  f += 0.36 * (snoise(p) * 0.5 + 0.5);
  return f;
}

// 3-octave fluid noise for internal flow & beam plasma
float fbm3(vec2 p) {
  float f = 0.56 * (snoise(p) * 0.5 + 0.5);
  p = ROT * p * 2.04 + vec2(17.3, 9.2);
  f += 0.29 * (snoise(p) * 0.5 + 0.5);
  p = ROT * p * 2.08 + vec2(5.7, 13.4);
  f += 0.15 * (snoise(p) * 0.5 + 0.5);
  return f;
}

float ridged2(vec2 p) {
  float n1 = 1.0 - abs(snoise(p));
  p = ROT * p * 2.05 + vec2(6.1, 14.3);
  float n2 = 1.0 - abs(snoise(p));
  return 0.68 * n1 * n1 + 0.32 * n2 * n2;
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Fast 2D Voronoi cellular F1 distance (drives Stylized-Sword-Aura & Godot-style cel flame erosion)
float voronoiF1(vec2 x) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  float md = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      vec2 r = g + o - f;
      md = min(md, dot(r, r));
    }
  }
  return sqrt(md);
}

float sdRR(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// Unified cel-fire compositing shader language across ALL 12 controls!):
// Razor-sharp 3-band stepped cel tiers + deep shadow-tip curl + bold dark-ink calligraphic outline
// on BOTH Warm Paper and Midnight Dojo + selective optical outer halo strictly outside the ink contour.
vec4 shadeSakuga(float field, float temp, float distFromCore, float glowReach) {
  float aa = 0.032;
  float body = smoothstep(-aa, aa, field);

  // Crisp calligraphic anime dark-ink contour tracing every flame tongue on BOTH Paper & Dark!
  float inkW = mix(0.115, 0.095, uDark);
  float innerBody = smoothstep(inkW - aa, inkW + aa, field);
  vec3 cInk   = mix(uRim * 0.72, uRim * 0.34, uDark);
  vec3 cDeep  = mix(uOuter * 0.62, mix(uRim * 0.85, uOuter * 0.72, 0.5), uDark);
  vec3 cOuter = mix(uOuter * 0.94, uOuter * 1.12, uDark);
  vec3 cHot   = mix(uCore, vec3(1.0, 0.996, 0.98), 0.86);

  // Razor-sharp stepped anime luminance ladder (shadow curl -> primary -> neon mid -> white-hot heart!)
  float bandPri  = smoothstep(0.14, 0.19, temp);
  float bandMid  = smoothstep(0.38, 0.43, temp);
  float bandCore = smoothstep(0.66, 0.71, temp);
  float bandHot  = smoothstep(0.84, 0.88, temp);

  vec3 col = mix(cDeep, cOuter, bandPri);
  col = mix(col, uMid, bandMid);
  col = mix(col, uCore, bandCore);
  col = mix(col, cHot, bandHot);
  col = mix(cInk, col, innerBody);

  // Selective luminous optical bloom strictly behind the crisp dark-ink silhouette
  float outside = max(0.0, -field);
  float haloFall = exp(-outside * mix(6.8, 3.6, uDark)) * (1.0 - smoothstep(0.0, glowReach, distFromCore));
  float haloA = (1.0 - body) * haloFall * mix(0.16, 0.48, uDark);
  vec3 haloCol = mix(uOuter, uMid, 0.52);

  float a = clamp(body + haloA * (1.0 - body), 0.0, 1.0);
  vec3 rgb = (col * body + haloCol * haloA * (1.0 - body)) / max(a, 0.0001);
  return vec4(rgb, a);
}

// =========================================================================
// MODE 0: SCULPTED CALLIGRAPHIC SAKUGA FIRE ON SUPER METER & TOAST
// Escalates dramatically from calm LV.1 edge lick -> LV.2 billowing plumes
// -> LV.3 MAX OVERDRIVE (double-layer overdrive aura shroud, side plasma
// jets, vertical ki wind-streaks, incandescent reactor core, detached wisps).
// =========================================================================
vec4 modeFlameBar(vec2 px, vec2 sizeCss) {
  vec2 rel = px - uBox.xy;
  float d = sdRR(rel, uBox.zw, uRad);
  float dOut = max(0.0, d);

  // Smooth boundary safety margin so flames NEVER crop at the canvas edge
  float mFade = smoothstep(0.0, 38.0, px.x) * smoothstep(sizeCss.x, sizeCss.x - 38.0, px.x)
              * smoothstep(0.0, 48.0, px.y) * smoothstep(sizeCss.y, sizeCss.y - 28.0, px.y);

  // Escalation kicks into overdrive EARLY \u2014 starting right at the 2nd notch (LV.2)!
  float od2 = smoothstep(1.35, 2.05, uLevel); // 0 at LV.1, 1.0 at LV.2+
  float od3 = smoothstep(2.25, 3.00, uLevel); // ramps into ULTRA GOD MODE at LV.3!
  float od  = clamp(od2 * 0.52 + od3 * 0.68, 0.0, 1.2);

  float xLeft = uBox.x - uBox.z;
  float xHot = uParam1;
  float sideReachPad = 24.0 + od2 * 44.0 + od3 * 64.0;
  float xMask = smoothstep(xLeft - sideReachPad, xLeft + 2.0, px.x)
              * smoothstep(xHot + sideReachPad, xHot - 4.0, px.x);
  if (xMask < 0.002) return vec4(0.0);

  float above = max(0.0, -rel.y - uBox.w);
  float below = max(0.0, rel.y - uBox.w);
  float topFace = smoothstep(uBox.w * 0.45, -uBox.w * 0.55, rel.y);
  float t = uTime * uSpeed;

  // Fluid S-curve curl warp: strictly capped so flames stay razor-graphic \u2014 ZERO woodgrain marbling!
  float hotDist = abs(px.x - xHot);
  float hotBoost = exp(-(hotDist * hotDist) / (1050.0 + uLevel * 380.0)) * (0.45 + 0.25 * uParam3);
  float wind = uParam2 * (0.26 + 0.24 * hotBoost);

  float xNorm = clamp(rel.x / max(uBox.z, 1.0), -1.6, 1.6);
  float fanOut = (od2 * 0.10 + od3 * 0.14) * xNorm * above;

  float curlAmp = min(22.0 + 4.0 * od3, 9.0 + above * 0.16);
  float curlX = snoise(vec2(px.x * 0.016, px.y * 0.011 + t * 1.75)) * curlAmp;
  float curlY = snoise(vec2(px.x * 0.017 + 13.7, px.y * 0.012 + t * 1.55)) * min(9.0, 4.5 + above * 0.05);
  vec2 q = vec2(px.x + curlX - above * wind - fanOut, px.y + curlY);

  // Sculptural rolling flame billows (2-octave smooth noise -> sweeping anime tongues!)
  float macroBillow = fbm2(vec2(q.x * 0.013 - t * 0.48, t * 0.85));
  float lickShape   = fbm2(vec2(q.x * 0.031, q.y * 0.014 + t * 2.35));
  float sharpTip    = pow(clamp(fbm2(vec2(q.x * 0.045 + 4.2, q.y * 0.019 + t * 3.0)), 0.0, 1.0), 1.45);

  float fullBarMix = smoothstep(0.85, 1.55, uLevel);
  float leadFocus = mix(exp(-pow(max(0.0, xHot - px.x) / 105.0, 1.5)), 1.0, fullBarMix);
  float edgeTaper = smoothstep(xLeft - (16.0 * od2 + 34.0 * od3), xLeft + 18.0, px.x)
                  * smoothstep(xHot + 16.0 + (22.0 * od2 + 44.0 * od3), xHot - 12.0, px.x);
  float arch = 1.0 - (0.14 * od2 + 0.16 * od3) * clamp(xNorm * xNorm, 0.0, 1.3);

  // Furious reactor throb at LV.2 -> LV.3 ULTRA!
  float pulse = 1.0 + od2 * (0.08 * sin(t * 14.0)) + od3 * (0.15 * sin(t * 19.0) + 0.09 * sin(t * 31.0));

  float localH = uHeight * arch * (0.40 + 0.74 * macroBillow) * (0.50 + 0.90 * lickShape)
               * (1.0 + hotBoost) * pulse * (0.36 + 0.64 * edgeTaper) * (0.30 + 0.70 * leadFocus);

  // MASSIVE blazing wing-jets blasting horizontally & diagonally outward off BOTH rounded caps!
  float capSide = smoothstep(uBox.z - 16.0, uBox.z + 10.0, abs(rel.x));
  float capBand = exp(-pow((rel.y + 4.0 * od3) / (26.0 + 18.0 * od3), 2.0));
  float jetStream = fbm2(vec2(abs(rel.x) * 0.030 - t * (3.6 + 2.2 * od3), rel.y * 0.055 + sign(rel.x) * 4.3));
  float jetTip    = fbm2(vec2(abs(rel.x) * 0.052 - t * 5.2, rel.y * 0.085));
  float capJet = capSide * capBand * ((28.0 + 26.0 * jetStream) * od2 + (46.0 + 44.0 * jetStream * (0.6 + 0.6 * jetTip)) * od3) * pulse;

  // Under-bar blazing flames hugging & licking violently around the underside at LV.2 -> LV.3!
  float underNoise = fbm2(vec2(q.x * 0.044, q.y * 0.035 - t * 3.2));
  float rimBot = (2.6 + uLevel * 1.4 + od2 * 8.0 * underNoise + od3 * 16.0 * underNoise)
               * smoothstep(uBox.w + 8.0 + od2 * 14.0 + od3 * 22.0, -uBox.w * 0.2, rel.y);
  float flameReach = max(rimBot, max(capJet, localH * topFace));

  float rawField = (flameReach - dOut) / max(flameReach, 1.0);
  float tipCarve = smoothstep(0.16, 0.92, above / max(uHeight, 1.0));
  // Voronoi crescent anime flame erosion (matches fire!)
  float vorBar = voronoiF1(vec2(q.x * 0.025, (q.y + t * (82.0 + 48.0 * od)) * 0.021));
  float vorCarve = ((1.0 - vorBar) - 0.52) * (0.42 + 0.38 * tipCarve);
  float field = rawField + ((sharpTip - 0.38) * 0.32 + vorCarve) * max(topFace, capSide * od2);

  // Detached calligraphic teardrop flame droplets flying high out of the inferno
  vec2 dq = vec2(q.x * 0.040, (q.y + t * (62.0 + 45.0 * od)) * 0.025);
  float dropN = snoise(dq);
  float dropZone = (1.0 - smoothstep(uHeight * 0.44, uHeight * 1.65, above))
                 * smoothstep(10.0, 26.0, above) * edgeTaper * topFace;
  if (dropZone > 0.02) {
    float dropField = (dropN - (0.65 - 0.08 * od)) * 3.9;
    field = max(field, mix(-2.0, dropField, dropZone));
  }

  // Internal temperature: white-hot ionized reactor core -> electric neon mid -> saturated primary -> shadow curl tips!
  float contact = exp(-dOut / (8.0 + uLevel * 3.0 + od3 * 8.0)) * (0.44 + 0.56 * topFace + 0.30 * od);
  float innerFlow = fbm2(vec2(q.x * 0.036, q.y * 0.017 + t * 2.9));
  float temp = clamp(field * 0.52 + contact * (0.58 + 0.22 * od) + (innerFlow - 0.46) * 0.28, 0.0, 1.0);

  vec4 res = shadeSakuga(field, temp, dOut, uHeight * (1.35 + 0.45 * od));

  // --- OVERDRIVE VERTICAL KI SPIRES (STARTS AT LV.2, GOES NUCLEAR AT LV.3 ULTRA!) ---
  if (od > 0.02) {
    float sx = (rel.x - fanOut * 0.55) * 0.035 + sin(above * 0.028 + t * 5.8) * 0.24;
    float s1 = pow(clamp(1.0 - abs(snoise(vec2(sx, (px.y + t * (145.0 + 75.0 * od3)) * 0.0042))), 0.0, 1.0), 2.2);
    float s2 = pow(clamp(1.0 - abs(snoise(vec2(sx * 1.95 + 8.7, (px.y + t * (215.0 + 95.0 * od3)) * 0.0062))), 0.0, 1.0), 2.5);
    float spires = max(s1, s2 * 0.88);

    float spireMaxH = uHeight * (1.30 + 0.42 * od3) * arch * (0.52 + 0.68 * s1) * pulse;
    float hMask = smoothstep(spireMaxH, 6.0, above) * smoothstep(2.0, 16.0, above)
                * smoothstep(uBox.z + 32.0 + 36.0 * od3, uBox.z * 0.45, abs(rel.x)) * topFace;

    float spireBody = smoothstep(0.24, 0.50, spires * (0.50 + 0.98 * hMask)) * hMask;
    float spireCore = smoothstep(0.52, 0.76, spires * (0.58 + 0.98 * hMask)) * hMask;
    // Element-reactive overdrive spires (Arcane violet / Thunder cyan-gold / Solar crimson-gold!)
    vec3 spireLow = mix(uOuter, uOuter * 1.18, uDark);
    vec3 spireMid = mix(uMid, mix(uMid, uCore, 0.35), uDark);
    vec3 spireCol = mix(spireLow, spireMid, smoothstep(0.20, 0.56, spires));
    vec3 hotTip   = mix(uCore, vec3(1.0, 0.99, 0.96), 0.55 + od3 * 0.30);
    spireCol = mix(spireCol, hotTip, spireCore * mix(0.75, 1.0, uDark));

    float backGlow = exp(-dOut / (38.0 + 22.0 * od3 + 18.0 * uDark)) * smoothstep(uBox.w + 20.0, -uBox.w, rel.y)
                   * edgeTaper * od * mix(0.28, 0.52, uDark);
    float spireA = clamp(spireBody * mix(0.84, 0.92, uDark) * clamp(od * 1.1, 0.0, 1.0) + backGlow, 0.0, 1.0);
    vec3 backCol = mix(uMid, spireCol, clamp(spireBody * 1.5, 0.0, 1.0));

    float outA = clamp(res.a + spireA * (1.0 - res.a), 0.0, 1.0);
    res.rgb = (res.rgb * res.a + backCol * spireA * (1.0 - res.a)) / max(outA, 0.0001);
    res.a = outA;
  }

  // Rising glowing ember streaks (dense blazing storm from LV.2 -> LV.3!)
  vec2 spGrid = vec2(px.x / (22.0 - 7.0 * clamp(od, 0.0, 1.0)), (px.y + t * (58.0 + 62.0 * od)) / 26.0);
  vec2 si = floor(spGrid), sf = fract(spGrid) - 0.5;
  float sh = hash21(si + vec2(3.1, 7.7));
  if (sh > (0.85 - 0.14 * clamp(od, 0.0, 1.0))) {
    vec2 dp = sf - (vec2(hash21(si + 1.3), hash21(si + 9.1)) - 0.5) * 0.45;
    dp.x += dp.y * (0.20 - 0.14 * clamp(od, 0.0, 1.0));
    float sd = length(vec2(dp.x * 3.2, dp.y * 0.9));
    float sLife = smoothstep(uHeight * (2.0 + 0.6 * od), 8.0, above) * smoothstep(3.0, 14.0, above) * edgeTaper;
    float sp = (1.0 - smoothstep(0.05, 0.15, sd)) * sLife;
    res.rgb = mix(res.rgb, mix(uCore, vec3(1.0), 0.85), sp);
    res.a = max(res.a, sp * 0.98);
  }

  float outsidePill = smoothstep(-1.5, 1.0, d);
  res.a *= outsidePill * xMask * mFade;
  return res;
}

// =========================================================================
// MODE 1: SLEEK SPECTRAL GHOST-FLAME PERIMETER (CHECKBOX OVERDRIVE)
// =========================================================================
vec4 modeSpectralRing(vec2 px, vec2 sizeCss) {
  vec2 rel = px - uBox.xy;
  float d = sdRR(rel, uBox.zw, uRad);
  float dOut = max(0.0, d);
  float mFade = smoothstep(0.0, 12.0, px.x) * smoothstep(sizeCss.x, sizeCss.x - 12.0, px.x)
              * smoothstep(0.0, 14.0, px.y) * smoothstep(sizeCss.y, sizeCss.y - 10.0, px.y);

  float t = uTime * uSpeed;
  float above = max(0.0, -rel.y - uBox.w);
  float topBias = smoothstep(uBox.w * 0.45, -uBox.w * 0.85, rel.y);

  // Smooth calligraphic sway for ghost-flame crest (zero speckled noise!)
  float swayX = snoise(vec2(rel.x * 0.032, rel.y * 0.025 + t * 1.7)) * (7.0 + above * 0.32);
  vec2 q = vec2(rel.x + swayX, rel.y);

  float crestWave = fbm2(vec2(q.x * 0.052, q.y * 0.030 + t * 2.1));
  float centerTaper = exp(-(rel.x * rel.x) / (uBox.z * uBox.z * 1.35));
  float topReach = uHeight * (0.42 + 0.82 * centerTaper) * (0.55 + 0.75 * crestWave);

  // Crisp glowing aura rim hugging all 4 sides, licking slightly upward on sides, clean bottom!
  float rimWob = fbm2(vec2(q.x * 0.06 + q.y * 0.05, t * 2.3));
  float rimWidth = (3.8 + 3.4 * rimWob) * (0.62 + 0.48 * topBias);

  float onSide = smoothstep(uBox.z - 4.0, uBox.z + 2.0, abs(rel.x)) * smoothstep(uBox.w * 0.55, -uBox.w * 0.4, rel.y);
  float sideLick = fbm2(vec2(sign(rel.x) * 2.5, (rel.y + t * 40.0) * 0.055));
  float sideReach = onSide * (4.5 + 8.5 * sideLick);

  float topZone = smoothstep(uBox.z + 10.0, uBox.z * 0.3, abs(rel.x)) * smoothstep(4.0, -uBox.w * 0.5, rel.y);
  float reach = max(rimWidth, max(sideReach, topReach * topZone));

  float field = (reach - dOut) / max(reach, 1.0);
  // Smooth sharp tip pinch on top ghost tongue
  float tipPinch = fbm2(vec2(q.x * 0.068 + 3.1, q.y * 0.036 + t * 2.6));
  field += (tipPinch - 0.46) * (0.24 + 0.28 * smoothstep(4.0, uHeight, above));

  // Clean detached soul teardrop rising cleanly off the crest
  float wispZone = smoothstep(uHeight * 1.75, uHeight * 0.55, above)
                 * smoothstep(10.0, 22.0, above)
                 * smoothstep(uBox.z + 8.0, 0.0, abs(rel.x));
  float wn = snoise(vec2(q.x * 0.068, (q.y + t * 48.0) * 0.048));
  field = max(field, (wn - 0.68) * 3.8 * wispZone - (1.0 - wispZone) * 2.0);

  float contact = exp(-dOut / 5.5);
  float temp = clamp(field * 0.72 + contact * 0.56 + (crestWave - 0.45) * 0.24, 0.0, 1.0);

  vec4 res = shadeSakuga(field, temp, dOut, uHeight * 1.4);
  res.a *= smoothstep(-1.4, 1.0, d) * mFade;
  return res;
}

// =========================================================================
// MODE 2: VERTICAL KI POWER-CHARGE SHROUD (TEXT INPUT & ACTIVE TAB)
// =========================================================================
vec4 modeKiAura(vec2 px, vec2 sizeCss) {
  vec2 rel = px - uBox.xy;
  float d = sdRR(rel, uBox.zw, uRad);
  float dOut = max(0.0, d);
  float mFade = smoothstep(0.0, 14.0, px.x) * smoothstep(sizeCss.x, sizeCss.x - 14.0, px.x)
              * smoothstep(0.0, 18.0, px.y) * smoothstep(sizeCss.y, sizeCss.y - 10.0, px.y);

  float t = uTime * uSpeed;
  float above = max(0.0, -rel.y - uBox.w);
  float topBias = smoothstep(uBox.w * 0.45, -uBox.w * 0.85, rel.y);

  // Smooth calligraphic upward-sweeping ki curtains (arched naturally, ZERO flat top ceiling!)
  float sway = snoise(vec2(rel.x * 0.022, rel.y * 0.014 + t * 1.8)) * (8.0 + above * 0.24);
  vec2 q = vec2(rel.x + sway, rel.y);

  // Natural hero arch: taller irregular pillars across the width, gracefully tapering toward corners
  float xNorm = clamp(rel.x / max(uBox.z + 8.0, 1.0), -1.0, 1.0);
  float arch = 0.52 + 0.48 * (1.0 - xNorm * xNorm * 0.68);
  float pillars = fbm2(vec2(q.x * 0.036, q.y * 0.013 + t * 2.2));
  float streaks = fbm2(vec2(q.x * 0.062 + 7.1, q.y * 0.016 + t * 2.9));

  float topReach = uHeight * arch * (0.42 + 0.88 * pillars) * (0.65 + 0.55 * streaks) * topBias;
  float rimReach = (3.4 + 3.0 * pillars) * (1.0 - smoothstep(-uBox.w * 0.4, uBox.w + 8.0, rel.y));
  float reach = max(rimReach, topReach);

  // Voronoi crescent cel flame carving (matches Tabs & Command Input!)
  float vorKi = voronoiF1(vec2(q.x * 0.032, (q.y + t * 78.0) * 0.024));
  float field = (reach - dOut) / max(reach, 1.0)
              + ((streaks - 0.48) * 0.26 + ((1.0 - vorKi) - 0.52) * 0.44) * topBias;
  float contact = exp(-dOut / 6.0);
  float temp = clamp(field * 0.54 + contact * 0.62 + (streaks - 0.48) * 0.24, 0.0, 1.0);

  vec4 res = shadeSakuga(field, temp, dOut, uHeight * 1.4);

  // Floating ink-rimmed 4-point anime diamond mana sparks rising off the cel ki shroud!
  vec2 spK = vec2(q.x / 26.0, (-rel.y - t * 48.0) / 28.0);
  vec2 ki = floor(spK), kf = fract(spK) - 0.5;
  if (hash21(ki + vec2(5.1, 8.7)) > 0.78) {
    vec2 dp = kf - (hash22(ki + 2.7) - 0.5) * 0.44;
    float dDia = abs(dp.x) * 2.1 + abs(dp.y) * 1.15;
    float sZone = smoothstep(6.0, 22.0, above) * (1.0 - smoothstep(uHeight * 1.0, uHeight * 1.65, above))
                * (1.0 - smoothstep(uBox.z * 0.82, uBox.z * 1.18, abs(rel.x)));
    if (sZone > 0.02) {
      float diaOut = (1.0 - smoothstep(0.14, 0.19, dDia)) * sZone;
      float diaIn  = (1.0 - smoothstep(0.07, 0.11, dDia)) * sZone;
      vec3 cInkK = mix(uRim * 0.72, uRim * 0.34, uDark);
      vec3 dCol = mix(cInkK, mix(uMid, vec3(1.0), 0.72), diaIn);
      res.rgb = mix(res.rgb, dCol, diaOut);
      res.a = clamp(res.a + diaOut * (1.0 - res.a), 0.0, 1.0);
    }
  }

  res.a *= smoothstep(-1.2, 1.1, d) * mFade;
  return res;
}

// =========================================================================
// MODE 3: REAL-TIME DUAL ENERGY BEAM CLASH (SLIDER)
// =========================================================================
// =========================================================================
// MODE 3: REAL-TIME DUAL ENERGY BEAM CLASH (CONCEPT A \xB7 SLIDER)
// Left = Electric Cyan-Blue beam flowing RIGHTWARD
// Right = Blazing Solar Crimson-Gold beam flowing LEFTWARD
// uLevel: 0.0 (Deadlock) -> 1.0 (Overpowering) -> 2.0 (Beam Break Finish!)
// uParam1: clash X (CSS px), uParam2: push (-1..1), uParam3: surge (0..1.6)
// =========================================================================
vec4 modeBeamClash(vec2 px, vec2 sizeCss) {
  float cx = uParam1;
  float cy = uBox.y;
  float x0 = uBox.x - uBox.z;
  float x1 = uBox.x + uBox.z;
  float push = clamp(uParam2, -1.0, 1.0);
  float surge = clamp(uParam3, 0.0, 1.6);
  float ovp = smoothstep(0.18, 0.95, uLevel); // 0->1 overpowering
  float brk = smoothstep(1.15, 2.00, uLevel); // 0->1 BEAM BREAK FINISH!
  float t = uTime * uSpeed;

  // Generous self-contained feather so beams & explosions NEVER crop on canvas edges
  float mFade = smoothstep(0.0, 44.0, px.x) * smoothstep(sizeCss.x, sizeCss.x - 44.0, px.x)
              * smoothstep(0.0, 38.0, px.y) * smoothstep(sizeCss.y, sizeCss.y - 38.0, px.y);

  float dy = px.y - cy;
  float ady = abs(dy);
  float dx = px.x - cx;

  // Parabolic bow-shock curve bending violently away from the overpowering beam
  float bowOffset = (dy * dy) * (-0.011 * push * (1.0 + 0.5 * ovp) + 0.002 * sin(t * 16.0));
  float seamDx = dx - bowOffset;
  float nearCore = exp(-(seamDx * seamDx) / (1550.0 + 900.0 * ovp));
  float pulse = 1.0 + ovp * 0.07 * sin(t * 18.0) + brk * (0.14 * sin(t * 25.0) + 0.08 * sin(t * 39.0));

  float cyanWin = smoothstep(0.05, 0.45, push);
  float redWin  = smoothstep(-0.05, -0.45, push);

  // When BEAM BREAK hits at right cap (cyanWin) or left cap (redWin), super-beam blasts PAST the rail!
  float blastReachR = 118.0 * brk * cyanWin;
  float blastReachL = 118.0 * brk * redWin;

  // --- LEFT BEAM: Electric Cyan-Blue flowing RIGHTWARD (tapered aerodynamic anime spear tips!) ---
  float tipLx = x0 - 44.0;
  float uTipL = clamp((px.x - tipLx) / 92.0, 0.0, 1.0);
  float pointL = pow(uTipL, 0.72); // smooth pointed spear cone from 0px tip to full beam body!
  float uBlastR = clamp((x1 + blastReachR - px.x) / max(42.0, blastReachR * 0.92), 0.0, 1.0);
  float pointBlastR = mix(1.0, pow(uBlastR, 0.72), brk * cyanWin);
  float endTaperL = pointL * pointBlastR;

  float leftActive = smoothstep(tipLx - 2.0, tipLx + 4.0, px.x)
                   * mix(1.0 - smoothstep(-5.0, 10.0, seamDx), 1.0 - smoothstep(x1 + blastReachR - 4.0, x1 + blastReachR + 4.0, px.x), brk * cyanWin);
  float nL1 = fbm2(vec2(px.x * 0.022 - t * (6.2 + 3.8 * ovp + 2.8 * brk), dy * 0.055));
  float nL2 = fbm2(vec2(px.x * 0.042 - t * (9.5 + 4.5 * brk), dy * 0.088 + (nL1 - 0.5) * 0.85));
  float baseL = (11.5 + 3.5 * surge + 6.8 * ovp * cyanWin + 12.0 * brk * cyanWin + 6.5 * nearCore * (1.0 - brk * 0.5)) * pulse;
  float halfHL = baseL * (0.76 + 0.44 * nL1) * endTaperL;
  halfHL += exp(-pow(max(0.0, -seamDx) / 34.0, 1.5)) * (8.0 + 8.0 * surge + 6.0 * ovp) * nL2 * (1.0 - brk * 0.5) * endTaperL;
  // Crisp contained cap flare where the beam blows out the endcap!
  float capFlareR = exp(-pow((px.x - x1) / 36.0, 2.0)) * exp(-ady / 44.0) * brk * cyanWin * (18.0 + 12.0 * nL2) * pointBlastR;
  halfHL += capFlareR;
  float safeHL = max(halfHL, 0.35);
  float fieldL = (halfHL - ady) / safeHL + (nL2 - 0.48) * (0.22 + 0.10 * ovp) * smoothstep(0.08, 0.45, endTaperL);
  // Keep pointed spear tips razor-clean with crisp outline
  float tipCleanL = smoothstep(0.02, 0.12, endTaperL);
  float maskL = smoothstep(-0.05, 0.05, fieldL) * leftActive * tipCleanL;
  float coreL = smoothstep(0.30, 0.70, fieldL + (1.0 - ady / max(safeHL * 0.58, 0.35)) * 0.48) * leftActive * tipCleanL;
  float hotL  = smoothstep(0.66, 0.90, fieldL + exp(-ady / (4.4 + 3.6 * brk * cyanWin)) * 0.62) * leftActive * tipCleanL;

  vec3 colL = mix(vec3(0.08, 0.34, 0.98), vec3(0.14, 0.88, 1.0), smoothstep(0.16, 0.52, fieldL + nL1 * 0.22));
  // At BEAM BREAK, add incandescent golden-white energy edge inside the cyan energy blast!
  colL = mix(colL, vec3(1.0, 0.86, 0.32), brk * cyanWin * smoothstep(x1 - 22.0, x1 + 48.0, px.x) * (1.0 - coreL) * 0.55);
  colL = mix(colL, vec3(0.78, 0.98, 1.0), coreL);
  colL = mix(colL, vec3(1.0, 1.0, 1.0), hotL);
  colL = mix(colL, vec3(0.05, 0.10, 0.34), maskL * (1.0 - smoothstep(0.03, 0.13, fieldL)) * mix(0.62, 0.34, uDark));
  float haloL = (1.0 - maskL) * exp(-max(0.0, -fieldL) * mix(5.4, 3.2, uDark)) * exp(-ady / 54.0) * leftActive * endTaperL * mix(0.24 + 0.12 * brk, 0.64, uDark);

  // --- RIGHT BEAM: Blazing Solar Crimson-Gold flowing LEFTWARD (tapered aerodynamic anime spear tips!) ---
  float tipRx = x1 + 44.0;
  float uTipR = clamp((tipRx - px.x) / 92.0, 0.0, 1.0);
  float pointR = pow(uTipR, 0.72);
  float uBlastL = clamp((px.x - (x0 - blastReachL)) / max(42.0, blastReachL * 0.92), 0.0, 1.0);
  float pointBlastL = mix(1.0, pow(uBlastL, 0.72), brk * redWin);
  float endTaperR = pointR * pointBlastL;

  float rightActive = (1.0 - smoothstep(tipRx - 4.0, tipRx + 2.0, px.x))
                    * mix(smoothstep(-10.0, 5.0, seamDx), smoothstep(x0 - blastReachL - 4.0, x0 - blastReachL + 4.0, px.x), brk * redWin);
  // Suppress losing beam completely during opponent's BEAM BREAK
  leftActive  *= (1.0 - brk * redWin);
  rightActive *= (1.0 - brk * cyanWin);

  float nR1 = fbm2(vec2(px.x * 0.022 + t * (6.2 + 3.8 * ovp + 2.8 * brk), dy * 0.055 + 7.3));
  float nR2 = fbm2(vec2(px.x * 0.042 + t * (9.5 + 4.5 * brk), dy * 0.088 + (nR1 - 0.5) * 0.85));
  float baseR = (11.5 + 3.5 * surge + 6.8 * ovp * redWin + 12.0 * brk * redWin + 6.5 * nearCore * (1.0 - brk * 0.5)) * pulse;
  float halfHR = baseR * (0.76 + 0.44 * nR1) * endTaperR;
  halfHR += exp(-pow(max(0.0, seamDx) / 34.0, 1.5)) * (8.0 + 8.0 * surge + 6.0 * ovp) * nR2 * (1.0 - brk * 0.5) * endTaperR;
  float capFlareL = exp(-pow((px.x - x0) / 36.0, 2.0)) * exp(-ady / 44.0) * brk * redWin * (18.0 + 12.0 * nR2) * pointBlastL;
  halfHR += capFlareL;
  float safeHR = max(halfHR, 0.35);
  float fieldR = (halfHR - ady) / safeHR + (nR2 - 0.48) * (0.22 + 0.10 * ovp) * smoothstep(0.08, 0.45, endTaperR);
  float tipCleanR = smoothstep(0.02, 0.12, endTaperR);
  float maskR = smoothstep(-0.05, 0.05, fieldR) * rightActive * tipCleanR;
  float coreR = smoothstep(0.30, 0.70, fieldR + (1.0 - ady / max(safeHR * 0.58, 0.35)) * 0.48) * rightActive * tipCleanR;
  float hotR  = smoothstep(0.66, 0.90, fieldR + exp(-ady / (4.4 + 3.6 * brk * redWin)) * 0.62) * rightActive * tipCleanR;

  vec3 colR = mix(vec3(0.92, 0.09, 0.32), vec3(1.0, 0.70, 0.12), smoothstep(0.16, 0.52, fieldR + nR1 * 0.22));
  colR = mix(colR, vec3(1.0, 0.95, 0.58), coreR);
  colR = mix(colR, vec3(1.0, 0.995, 0.96), hotR);
  colR = mix(colR, vec3(0.30, 0.04, 0.12), maskR * (1.0 - smoothstep(0.03, 0.13, fieldR)) * mix(0.62, 0.34, uDark));
  float haloR = (1.0 - maskR) * exp(-max(0.0, -fieldR) * mix(5.4, 3.2, uDark)) * exp(-ady / 54.0) * rightActive * endTaperR * mix(0.24 + 0.12 * brk, 0.64, uDark);

  // --- CLASH CORE REACTOR ORB / SHATTERED CAP EXPLOSION CORE ---
  float orbX = mix(cx, cyanWin > 0.5 ? x1 + 2.0 : x0 - 2.0, brk);
  vec2 cRel = px - vec2(orbX, cy);
  float r = length(cRel);
  float ang = atan(cRel.y, cRel.x);
  float spikes = ridged2(vec2(cos(ang) * 2.2 + t * 2.6, sin(ang) * 2.2 - t * 2.2));
  float clashR = (18.0 + 5.5 * surge + 7.5 * ovp + 18.0 * brk) * (0.78 + 0.46 * spikes) * pulse;
  float coreField = (clashR - r) / max(clashR, 1.0);
  float coreBody = smoothstep(-0.05, 0.05, coreField);
  float coreWhite = smoothstep(0.24, 0.60, coreField);
  float sideMix = smoothstep(-6.0, 6.0, seamDx);
  vec3 clashCyan = vec3(0.18, 0.86, 1.0);
  vec3 clashGold = vec3(1.0, 0.62, 0.14);
  vec3 sphereEdge = mix(mix(clashCyan, clashGold, sideMix), cyanWin > 0.5 ? vec3(1.0, 0.78, 0.22) : vec3(1.0, 0.34, 0.18), brk);
  vec3 sphereCol = mix(sphereEdge, vec3(1.0, 0.995, 0.95), coreWhite);
  sphereCol = mix(sphereCol, mix(vec3(0.07, 0.16, 0.45), vec3(0.36, 0.05, 0.18), sideMix),
                  coreBody * (1.0 - smoothstep(0.04, 0.14, coreField)) * mix(0.44, 0.08, uDark));
  float sphereHalo = (1.0 - coreBody) * exp(-max(0.0, -coreField) * mix(4.8, 2.8, uDark)) * exp(-r / 68.0) * mix(0.32 + 0.16 * brk, 0.74, uDark);

  float aL = clamp(maskL + haloL, 0.0, 1.0);
  vec3 rgbL = (colL * maskL + vec3(0.16, 0.72, 1.0) * haloL) / max(aL, 0.0001);
  float aR = clamp(maskR + haloR, 0.0, 1.0);
  vec3 rgbR = (colR * maskR + vec3(1.0, 0.48, 0.16) * haloR) / max(aR, 0.0001);

  float wL = aL * (1.0 - sideMix * 0.5 * (1.0 - brk));
  float wR = aR * (0.5 + sideMix * 0.5);
  float beamA = clamp(aL + aR * (1.0 - aL * 0.6), 0.0, 1.0);
  vec3 beamRgb = (rgbL * wL + rgbR * wR) / max(wL + wR, 0.0001);

  float aS = clamp(coreBody + sphereHalo, 0.0, 1.0);
  vec3 rgbS = (sphereCol * coreBody + sphereEdge * sphereHalo) / max(aS, 0.0001);

  float outA = clamp(aS + beamA * (1.0 - coreBody), 0.0, 1.0);
  vec3 outRgb = mix(beamRgb, rgbS, clamp(coreBody + sphereHalo * (1.0 - beamA * 0.5), 0.0, 1.0));
  return vec4(outRgb, outA * mFade);
}

// =========================================================================
// MODE 4: CONCEPT B \xB7 SINGULARITY HOLD (SELF-CONTAINED ZERO-CROP VORTEX & FLAME RING)
// uLevel: hold progress 0..1 (0..0.36 Awakening golden-crimson flames -> 0.36..1.0 Gravity Implosion)
// uParam1: blast 0..1 (Domain Detonation starburst & dome)
// =========================================================================
vec4 modeSealVortex(vec2 px, vec2 sizeCss) {
  vec2 rel = px - uBox.xy;
  float r = length(rel);
  float maxR = min(sizeCss.x, sizeCss.y) * 0.45;
  float ringR = uBox.z; // ~66px golden arcane ring radius
  float prog = clamp(uLevel, 0.0, 1.0);
  float blast = clamp(uParam1, 0.0, 1.0);
  float t = uTime * uSpeed;

  // Strict radial safety feather so ZERO glow or flame ever touches the canvas edge
  float env = smoothstep(maxR, maxR * 0.62, r);
  if (env < 0.002) return vec4(0.0);

  vec4 res = vec4(0.0);

  if (prog > 0.005 && blast < 0.85) {
    float chargeVis = smoothstep(0.0, 0.08, prog) * (1.0 - blast);
    float imp = smoothstep(0.32, 0.56, prog); // 0 = Awakening flame ring, 1 = Gravity Implosion
    float pinch = smoothstep(0.88, 1.0, prog);
    float ang = atan(rel.y, rel.x);

    // --- STAGE 1: ELEMENT-SYNCED VORONOI CEL CURLING FLAMES AROUND THE RUNES ---
    float flameFade = (1.0 - imp * 0.72) * chargeVis;
    if (flameFade > 0.01) {
      float swirlDist = r - ringR;
      float curlA = ang - t * 1.35 - max(0.0, swirlDist) * 0.026;
      float lick1 = fbm2(vec2(cos(curlA) * 1.85 + t * 0.65, sin(curlA) * 1.85 - t * 0.72));
      float lick2 = fbm2(vec2(cos(curlA * 2.0 + 2.4) * 2.1 - t * 1.05, sin(curlA * 2.0) * 2.1 + t * 0.85));
      float vorS = voronoiF1(vec2(cos(curlA) * 3.1 + t * 0.9, sin(curlA) * 3.1 - t * 0.9));
      float flameReach = (28.0 + 20.0 * smoothstep(0.0, 0.35, prog)) * (0.44 + 0.96 * lick1 * lick2);
      float outerBand = (flameReach - max(0.0, swirlDist)) / max(flameReach, 1.0);
      float innerCut = smoothstep(ringR - 12.0, ringR - 2.0, r);
      float fField = (outerBand + (lick2 - 0.44) * 0.36 + ((1.0 - vorS) - 0.52) * 0.44) * innerCut - (1.0 - innerCut) * 1.8;
      float fTemp = clamp(fField * 0.56 + exp(-abs(swirlDist) / 10.0) * 0.68, 0.0, 1.0);
      vec4 fRes = shadeSakuga(fField, fTemp, max(0.0, swirlDist), 56.0);
      fRes.a *= flameFade * env;
      res = fRes;
    }

    // --- STAGE 2: SELF-CONTAINED INWARD GRAVITY SINGULARITY VORTEX (Element-Synced!) ---
    if (imp > 0.01) {
      vec2 pillRel = rel / vec2(1.56, 0.84);
      float pr = length(pillRel);
      float swirlAng = atan(pillRel.y, pillRel.x) + log(max(pr, 16.0)) * (2.6 + imp * 1.6) + t * (4.4 + imp * 3.8);
      vec2 sp = vec2(cos(swirlAng), sin(swirlAng)) * (2.2 + (pr / maxR) * 3.0);
      float wisp = fbm2(sp + vec2(t * 1.2, -t * 0.9));
      float reach = mix(ringR * 1.56, ringR * 0.98, pinch);
      float band = smoothstep(ringR * 0.44, ringR * 0.84, pr) * (1.0 - smoothstep(ringR * 0.78, reach, pr));
      float vField = (band * (0.58 + 0.88 * wisp) - 0.32) * 2.5;
      float vBody = smoothstep(-0.06, 0.06, vField);
      float armPhase = sin(swirlAng * 2.0);
      vec3 vCol = mix(uOuter, uMid, smoothstep(-0.25, 0.25, armPhase));
      vCol = mix(uRim * 1.25, vCol, smoothstep(0.18, 0.72, vField));
      vCol = mix(vCol, mix(uCore, vec3(1.0), 0.75), smoothstep(0.68, 0.96, vField) * 0.60 + pinch * 0.45);
      float vHalo = exp(-abs(pr - ringR * 0.86) / (14.0 + 8.0 * imp)) * (0.24 + 0.30 * imp) * mix(0.30, 0.72, uDark);
      float va = clamp((vBody * mix(0.46, 0.62, uDark) + vHalo) * imp * chargeVis * env, 0.0, 0.90);
      vec3 vrgb = mix(uOuter, vCol, clamp(vBody + 0.35, 0.0, 1.0));
      res.rgb = mix(res.rgb, vrgb, va);
      res.a = clamp(res.a + va * (1.0 - res.a * 0.50), 0.0, 1.0);
    }
  }

  // --- STAGE 3: SELF-CONTAINED DOMAIN DETONATION STARBURST & ENERGY DOME (Element-Synced!) ---
  if (blast > 0.001) {
    float ease = 1.0 - pow(1.0 - blast, 3.0);
    float domeR = mix(ringR * 0.72, maxR * 0.86, ease);
    float fade = 1.0 - smoothstep(0.38, 1.0, blast);
    float ang = atan(rel.y, rel.x);
    float edgeNoise = snoise(vec2(cos(ang) * 3.6, sin(ang) * 3.6 + t * 5.0)) * 3.5 * (1.0 - blast * 0.5);
    float rd = r + edgeNoise;

    float shell = exp(-abs(rd - domeR) / (7.0 + 9.0 * (1.0 - blast)));
    float innerGlow = exp(-r / (52.0 * (1.0 - blast * 0.45))) * (1.0 - blast * 0.7);
    vec3 domeCol = mix(uOuter, uMid, smoothstep(0.25, 0.75, shell + innerGlow));
    domeCol = mix(domeCol, mix(uCore, vec3(1.0), 0.85), smoothstep(0.45, 0.88, shell + innerGlow));
    float domeA = clamp((shell * 0.92 + innerGlow * 0.78) * fade * env, 0.0, 1.0);

    res.rgb = mix(res.rgb, domeCol, domeA);
    res.a = clamp(res.a + domeA * (1.0 - res.a * 0.35), 0.0, 1.0);
  }
  return res;
}

// =========================================================================
// MODE 5: RADIAL FINISHING-BLOW KI FLARE BURST (UNLEASH PRIMARY BUTTON)
// =========================================================================
vec4 modeBurstFlare(vec2 px, vec2 sizeCss) {
  vec2 rel = px - uBox.xy;
  float r = length(rel);
  float maxR = min(sizeCss.x, sizeCss.y) * 0.48;
  float k = clamp(uParam1, 0.0, 1.0);
  float t = uTime * uSpeed;

  float env = smoothstep(maxR, maxR * 0.65, r);
  if (env < 0.002 || k <= 0.001 || k >= 0.999) return vec4(0.0);

  float ang = atan(rel.y, rel.x);
  float easeOut = 1.0 - pow(1.0 - k, 3.0);
  float fade = 1.0 - smoothstep(0.48, 1.0, k);

  float petals = ridged2(vec2(cos(ang) * 3.4, sin(ang) * 3.4) + vec2(r * 0.014 - k * 3.2, t * 0.4));
  float sub    = fbm2(vec2(cos(ang) * 5.2 + 4.1, sin(ang) * 5.2) - vec2(k * 3.6));

  float outerR = mix(26.0, maxR * 0.96, easeOut) * (0.64 + 0.62 * petals);
  float innerHole = mix(0.0, maxR * 0.56, smoothstep(0.18, 0.95, k)) * (0.80 + 0.32 * sub);

  float field = min((outerR - r) / max(outerR, 1.0), (r - innerHole) / max(outerR * 0.4, 1.0));
  field += (petals - 0.5) * 0.38;

  float temp = clamp(field * 0.72 + (1.0 - k) * 0.52 + (sub - 0.45) * 0.28, 0.0, 1.0);
  vec4 res = shadeSakuga(field, temp, max(0.0, r - outerR * 0.5), maxR * 0.5);
  res.a *= fade * env;
  return res;
}

// =========================================================================
// MODE 6: UPGRADE 01 \xB7 RISING 3-BAND STEPPED CEL-ERODED KI AURA (CONTROL 01)
// Inspired by IRCSS/Stylized-Sword-Aura & GDQuest/godot-shaders:
// Voronoi-eroded organic rising anime flame tongues with crisp 3-band stepped
// cel shading, bold dark-ink calligraphic outline, and detached diamond sparks.
// =========================================================================
vec4 modeCelKiFlame(vec2 px, vec2 sizeCss) {
  vec2 rel = px - uBox.xy;
  float dPill = sdRR(rel, uBox.zw, uRad);
  float t = uTime * uSpeed;
  float lvl = clamp(uLevel, 0.25, 1.65);

  // Soft canvas margin fade so curling tips never clip cleanly
  float mFade = smoothstep(0.0, 18.0, px.x) * (1.0 - smoothstep(sizeCss.x - 18.0, sizeCss.x, px.x))
              * smoothstep(0.0, 22.0, px.y) * (1.0 - smoothstep(sizeCss.y - 12.0, sizeCss.y, px.y));
  if (mFade < 0.002) return vec4(0.0);

  // Coordinate measured upward from the pill top lip (yUp = 0 at pill center, > hh above pill)
  float yUp = -rel.y;
  float above = max(0.0, yUp - uBox.w * 0.45);
  float flameH = uHeight * (0.72 + 0.46 * lvl);
  float hNorm = above / max(flameH, 1.0);

  // Sculptural multi-fingered S-curve flame sway + curling tips (closer to
  float sway = snoise(vec2(rel.x * 0.017, yUp * 0.015 - t * 2.2)) * (13.0 + above * 0.28)
             + sin(yUp * 0.055 - t * 4.9) * (4.5 + above * 0.10);
  float xTaper = 1.0 + hNorm * 0.68;
  vec2 q = vec2((rel.x + sway) * xTaper, yUp);

  // Hero multi-tongue flame crown: tall curling central spire + twin flanking curling hook tongues!
  float xHalf = uBox.z * (0.96 + 0.08 * lvl);
  float xEnv = 1.0 - pow(abs(q.x) / max(xHalf, 1.0), 1.85);
  float centralArch = exp(-pow(q.x / (xHalf * 0.42), 2.0)) * 0.56;
  float sideTongues = exp(-pow((abs(q.x) - xHalf * 0.58) / (xHalf * 0.22), 2.0)) * 0.40;

  // Dual-scale Voronoi + scrolling FBM cel erosion (carves dramatic concave anime flame bites & curling fingers!)
  float vor1 = voronoiF1(vec2(q.x * 0.026, (yUp - t * 82.0) * 0.020));
  float vor2 = voronoiF1(vec2(q.x * 0.044 + 4.3, (yUp - t * 116.0) * 0.032));
  float fbm  = fbm2(vec2(q.x * 0.030 + 3.1, (yUp - t * 94.0) * 0.023));
  float erode = (1.0 - vor1) * 0.52 + (1.0 - vor2) * 0.24 + fbm * 0.42;

  // Smooth vertical reach profile (ZERO hard box cutoff, ZERO side horizontal smudge!)
  float horizEnv = 1.0 - smoothstep(xHalf * 0.78, xHalf * 1.08, abs(rel.x));
  float maxReach = flameH * clamp(xEnv * 0.58 + centralArch + sideTongues, 0.0, 1.36) * horizEnv;
  float baseField = (maxReach - above) / max(flameH * 0.44, 1.0);
  float erodeMask = smoothstep(0.05, 0.30, hNorm);
  float field = baseField + (erode - 0.55) * (0.58 + 0.56 * erodeMask) * horizEnv;
  // Pull far-side pixels cleanly negative so no horizontal ink smudge ever appears off-shoulder!
  field = mix(-2.2, field, smoothstep(0.02, 0.22, horizEnv));

  // Crisp bottom hug so flame wraps around pill shoulders without spilling below bottom edge
  float belowCut = smoothstep(-uBox.w * 0.25, uBox.w * 0.62, yUp);
  field = mix(-2.2, field, belowCut);

  // Detached curling upper flame wisp tongue floating cleanly above the peak!
  float wispMask = (1.0 - smoothstep(flameH * 0.72, flameH * 1.55, above)) * horizEnv * belowCut;
  if (wispMask > 0.01) {
    float wispY = yUp - (uBox.w + flameH * 0.98);
    float wispX = rel.x + sin(t * 2.8) * 9.0 + sway * 0.55;
    float wispR = length(vec2(wispX * 1.55, wispY * 0.66));
    float wispN = snoise(vec2(wispX * 0.05, (wispY - t * 55.0) * 0.04));
    float wispField = (16.0 * lvl - wispR) / 14.0 + wispN * 0.45;
    field = max(field, mix(-2.2, wispField, wispMask));
  }

  // --- RAZOR-SHARP 4-TIER STEPPED CEL SHADING + DEEP SHADOW CURL + BOLD DARK-INK OUTLINE ---
  float aa = 0.028;
  float outerMask = smoothstep(-aa, aa, field);
  // Crisp anime sumi/deep-indigo ink outline around the outer silhouette!
  float inkWidth = mix(0.115, 0.10, uDark);
  float innerBody = smoothstep(inkWidth - aa, inkWidth + aa, field);

  // Stepped internal temperature (deep shadow outer curl tips -> royal primary -> vivid neon mid -> jagged white mini-flame!)
  float lipHeat = exp(-above / max(flameH * 0.26, 1.0)) * (1.0 - smoothstep(xHalf * 0.10, xHalf * 0.84, abs(rel.x)));
  float coreCurl = fbm2(vec2(q.x * 0.040 + 7.4, (yUp - t * 124.0) * 0.032));
  float temp = clamp(field * 0.36 + lipHeat * 0.78 + (coreCurl - 0.48) * 0.28, 0.0, 1.0);

  float bandPri = smoothstep(0.16, 0.21, temp);
  float bandMid = smoothstep(0.42, 0.47, temp);
  float bandHot = smoothstep(0.76, 0.81, temp);

  vec3 cDeep  = mix(uOuter * 0.58, mix(uRim * 0.90, uOuter * 0.62, 0.55), uDark);
  vec3 cOuter = mix(uOuter * 0.94, uOuter * 1.12, uDark);
  vec3 cMid   = uMid;
  vec3 cHot   = mix(uCore, vec3(1.0, 0.996, 0.99), 0.90);
  vec3 cInk   = mix(uRim * 0.72, uRim * 0.32, uDark);

  vec3 bodyCol = mix(cDeep, cOuter, bandPri);
  bodyCol = mix(bodyCol, cMid, bandMid);
  bodyCol = mix(bodyCol, cHot, bandHot);
  vec3 fillCol = mix(cInk, bodyCol, innerBody);

  // Subtle luminous optical outer aura ONLY behind the dark-ink contour (strictly bounded horizontally!)
  float outside = max(0.0, -field);
  float glowFall = exp(-outside * mix(6.2, 3.4, uDark)) * (1.0 - smoothstep(0.0, flameH * 1.45, above)) * belowCut * horizEnv;
  float glowA = (1.0 - outerMask) * glowFall * mix(0.18, 0.56, uDark);
  vec3 glowCol = mix(uOuter, uMid, 0.55);

  float a = clamp(outerMask + glowA * (1.0 - outerMask), 0.0, 1.0);
  vec3 rgb = (fillCol * outerMask + glowCol * glowA * (1.0 - outerMask)) / max(a, 0.0001);

  // --- DETACHED 4-POINT ANIME DIAMOND MANA SPARKS FLOATING AROUND THE FLAME! ---
  vec2 spGrid = vec2((rel.x + sway * 0.35) / 28.0, (yUp - t * 52.0) / 30.0);
  vec2 si = floor(spGrid), sf = fract(spGrid) - 0.5;
  float sh = hash21(si + vec2(4.7, 9.3));
  if (sh > 0.76) {
    vec2 jitter = (hash22(si + vec2(1.9, 6.1)) - 0.5) * 0.46;
    vec2 dp = sf - jitter;
    float dDia = abs(dp.x) * 2.15 + abs(dp.y) * 1.12;
    float sR = 0.14 + 0.10 * hash21(si + vec2(2.3, 5.1));
    float sZone = smoothstep(8.0, 28.0, above) * (1.0 - smoothstep(flameH * 1.15, flameH * 1.65, above))
                * (1.0 - smoothstep(xHalf * 0.85, xHalf * 1.42, abs(rel.x)));
    if (sZone > 0.02) {
      float diaOut = (1.0 - smoothstep(sR - 0.025, sR + 0.025, dDia)) * sZone;
      float diaIn  = (1.0 - smoothstep(sR * 0.58 - 0.02, sR * 0.58 + 0.02, dDia)) * sZone;
      vec3 diaCol  = mix(cInk, mix(uMid, vec3(1.0), 0.65), diaIn);
      float outA = clamp(a + diaOut * (1.0 - a), 0.0, 1.0);
      rgb = mix(rgb, diaCol, diaOut);
      a = outA;
    }
  }

  // Cleanly mask out the pill interior so the flame emerges seamlessly from behind the Obsidian rim
  float outPill = smoothstep(-2.0, 1.2, dPill);
  a *= outPill * mFade;
  return vec4(rgb, a);
}

// =========================================================================
// MODE 8: UPGRADE 03 \xB7 TAPERED UV-SCROLLED ELEMENTAL BRUSH RIBBONS
// Inspired by AvatarCastingAbilitiesThreeJS & stylized-components:
// Sweeping tilted elliptical calligraphic brushstroke wrapping around Obsidian UI
// pills (02 Slider, 05 Toggle, 06 Tabs) with Arcane Void Swirl (0), Thunder
// Zigzag Lightning Vein (1), or Solar Fire Tongues (2) + sumi ink rim.
// uParam1 = sweep phase/intensity (0..1), uParam2 = style (0=arcane,1=thunder,2=solar),
// uParam3 = depth pass (0=full with pill-front cut, -1=back, +1=front)
// =========================================================================
vec4 modeBrushRibbon(vec2 px, vec2 sizeCss) {
  vec2 rel = px - uBox.xy;
  float dPill = sdRR(rel, uBox.zw, uRad);
  float t = uTime * uSpeed;
  float lvl = clamp(uLevel, 0.0, 1.5);
  float style = uParam2;

  float mFade = smoothstep(0.0, 16.0, px.x) * (1.0 - smoothstep(sizeCss.x - 16.0, sizeCss.x, px.x))
              * smoothstep(0.0, 16.0, px.y) * (1.0 - smoothstep(sizeCss.y - 16.0, sizeCss.y, px.y));
  if (mFade < 0.002 || lvl < 0.01) return vec4(0.0);

  // Tilted 3D elliptical brushstroke orbit wrapping organically around the Obsidian Glass pill
  float tilt = -0.26;
  float ct = cos(tilt), st = sin(tilt);
  vec2 rp = vec2(rel.x * ct - rel.y * st, rel.x * st + rel.y * ct);

  float rx = max(uBox.z + 24.0, 48.0);
  float ry = max(uBox.w + 26.0, 34.0);
  vec2 ep = vec2(rp.x / rx, rp.y / ry);
  float eRad = length(ep);
  float ang = atan(ep.y, ep.x); // -PI..PI

  // Quick reject far from orbital band
  if (eRad < 0.35 || eRad > 1.72) return vec4(0.0);

  // Continuous sweeping arc head rotating smoothly (or surging faster on interaction uParam1!)
  float sweepHead = -t * (1.55 + uParam1 * 2.2);
  // Arc coordinate uArc in [0..1] along the 285-degree calligraphic stroke
  float dAng = mod(ang - sweepHead + 6.2831853, 6.2831853);
  float arcSpan = 4.95; // ~284 deg open calligraphic C-sweep (leaving a dramatic breathing gap!)
  float uArc = dAng / arcSpan;
  float inArc = smoothstep(0.0, 0.05, uArc) * (1.0 - smoothstep(0.95, 1.0, uArc));

  // Tapered calligraphic brush width: needle tail -> sweeping crest -> razor-whip leading tip!
  float taper = pow(sin(clamp(uArc, 0.0, 1.0) * 3.14159265), 0.70) * inArc;

  // Approximate Euclidean distance to ellipse curve (strictly bounded by eRad!)
  vec2 grad = vec2(ep.x / rx, ep.y / ry);
  float distToArc = (eRad - 1.0) / max(length(grad), 1e-4);

  // Organic calligraphic edge modulation per element style!
  float scrollU = uArc * 5.2 - t * 2.6;
  float edgeNoise = fbm2(vec2(scrollU * 1.4, distToArc * 0.05 + 2.3));
  float lick = 0.0;
  if (style > 1.5) {
    // Solar: curling stepped fire tongues licking off outer edge!
    float flameLick = fbm2(vec2(scrollU * 2.2, (distToArc - t * 22.0) * 0.055));
    lick = smoothstep(0.42, 0.85, flameLick) * 9.5 * smoothstep(-2.0, 8.0, distToArc);
  } else if (style > 0.5) {
    // Thunder: sharp angular electric notch spurs!
    float jag = abs(snoise(vec2(scrollU * 3.6, 1.7)));
    lick = smoothstep(0.55, 0.92, jag) * 5.2;
  } else {
    // Arcane Void: silky trailing speed-whip split strands!
    float silk = fbm2(vec2(scrollU * 1.9, distToArc * 0.08));
    lick = (silk - 0.45) * 6.5;
  }

  float halfW = (11.5 * lvl) * taper + lick * taper;
  float ribField = (halfW - abs(distToArc)) / max(halfW + 3.0, 1.0);

  // Secondary delicate trailing whip filament offset cleanly outside the main brush sweep!
  float distWhip = distToArc - (7.5 + 3.5 * sin(scrollU * 2.2));
  float whipW = (2.8 * lvl) * pow(sin(clamp(uArc * 1.08 - 0.04, 0.0, 1.0) * 3.14159265), 0.9) * inArc;
  float whipField = (whipW - abs(distWhip)) / max(whipW + 2.0, 1.0);
  float field = max(ribField, whipField * 0.85);

  float aa = 0.05;
  float outerMask = smoothstep(-aa, aa, field);
  // Bold Japanese calligraphy sumi-ink outline on EVERY ribbon edge (crisp on Paper & Dark!)
  float inkT = mix(0.20, 0.14, uDark);
  float innerBody = smoothstep(inkT - aa, inkT + aa, field);
  vec3 cInk = mix(vec3(0.08, 0.06, 0.12), uRim * 0.45, uDark);

  // Normalized cross-ribbon coordinate vRib in [-1..1]
  float vRib = clamp(distToArc / max(halfW, 1.0), -1.0, 1.0);
  vec3 ribCol = uOuter;

  if (style > 1.5) {
    // SOLAR: vermilion outer -> blazing gold mid -> incandescent core + black sumi inner swirl!
    float fireBand = fbm2(vec2(scrollU * 2.6, vRib * 1.8));
    float midStep = smoothstep(0.35, 0.45, (1.0 - abs(vRib)) * 0.72 + fireBand * 0.45);
    float hotStep = smoothstep(0.72, 0.80, (1.0 - abs(vRib)) * 0.88 + fireBand * 0.25);
    ribCol = mix(uOuter, uMid, midStep);
    ribCol = mix(ribCol, mix(uCore, vec3(1.0), 0.70), hotStep);
    // Crisp dark sumi calligraphic swirl line weaving inside the fire ribbon
    float sumiLine = (1.0 - smoothstep(0.04, 0.14, abs(vRib - 0.34 * sin(scrollU * 2.4)))) * smoothstep(0.25, 0.75, taper);
    ribCol = mix(ribCol, cInk, sumiLine * mix(0.82, 0.55, uDark));
  } else if (style > 0.5) {
    // THUNDER BREATHING: turquoise cyan body + RAZOR-SHARP GOLDEN-WHITE ZIGZAG LIGHTNING VEIN!
    float zig = sin(scrollU * 5.5) * 0.38 + (fract(scrollU * 2.1) - 0.5) * 0.42;
    float dVein = abs(vRib - zig * 0.65);
    float veinMask = 1.0 - smoothstep(0.12, 0.24, dVein);
    float veinCore = 1.0 - smoothstep(0.03, 0.10, dVein);
    float cyanBand = smoothstep(-0.3, 0.45, 0.55 - abs(vRib) + edgeNoise * 0.25);
    ribCol = mix(uOuter, mix(uMid, vec3(0.20, 0.94, 1.0), 0.5), cyanBand);
    ribCol = mix(ribCol, vec3(1.0, 0.84, 0.22), veinMask);
    ribCol = mix(ribCol, vec3(1.0, 1.0, 0.94), veinCore);
  } else {
    // ARCANE VOID: stepped royal violet -> orchid magenta -> razor white silk speed-streaks!
    float streak1 = 1.0 - smoothstep(0.10, 0.22, abs(vRib + 0.16 * sin(scrollU * 2.0)));
    float streak2 = 1.0 - smoothstep(0.05, 0.14, abs(vRib - 0.42));
    float midBand = smoothstep(0.26, 0.36, (1.0 - abs(vRib)) * 0.72 + edgeNoise * 0.34);
    ribCol = mix(uOuter, uMid, midBand);
    ribCol = mix(ribCol, mix(uCore, vec3(1.0), 0.88), max(streak1 * 0.85, streak2 * 0.55));
  }

  vec3 fillCol = mix(cInk, ribCol, innerBody);

  // Subtle luminous glow behind the ribbon on Midnight Dojo
  float outside = max(0.0, -field);
  float haloFall = exp(-outside * mix(7.0, 3.4, uDark)) * inArc;
  float haloA = (1.0 - outerMask) * haloFall * mix(0.14, 0.52, uDark);
  vec3 haloCol = mix(uOuter, uMid, 0.5);

  float a = clamp(outerMask + haloA * (1.0 - outerMask), 0.0, 1.0);
  vec3 rgb = (fillCol * outerMask + haloCol * haloA * (1.0 - outerMask)) / max(a, 0.0001);

  // Floating 4-point diamond sparks / embers orbiting just outside the brush ribbon!
  vec2 spP = vec2(uArc * 10.0 - t * 1.4, (distToArc + 14.0) / 14.0);
  vec2 si = floor(spP), sf = fract(spP) - 0.5;
  if (hash21(si + vec2(3.7, 8.1)) > 0.74 && inArc > 0.2) {
    vec2 dp = sf - (hash22(si + 2.1) - 0.5) * 0.45;
    float dDia = abs(dp.x) * 1.8 + abs(dp.y) * 1.8;
    float sM = (1.0 - smoothstep(0.12, 0.20, dDia)) * inArc;
    vec3 sCol = style > 0.5 ? vec3(1.0, 0.86, 0.28) : mix(uMid, vec3(1.0), 0.75);
    rgb = mix(rgb, sCol, sM);
    a = max(a, sM * 0.95);
  }

  // True 3D wrap illusion: keep pill interior text crisp while front lower sweep hugs outer rim cleanly!
  // (When uParam3 == -1 back half; when +1 front half; when 0 duck behind pill interior!)
  float isFrontHalf = smoothstep(-0.08, 0.14, rp.y);
  if (uParam3 < -0.5) {
    a *= (1.0 - isFrontHalf) * smoothstep(-2.0, 1.5, dPill);
  } else if (uParam3 > 0.5) {
    a *= isFrontHalf;
  } else {
    float insidePill = 1.0 - smoothstep(-1.5, 1.5, dPill);
    float hideBehind = mix(insidePill, insidePill * 0.82, isFrontHalf);
    a *= (1.0 - hideBehind);
  }

  a *= clamp(lvl, 0.0, 1.0) * mFade;
  return vec4(rgb, a);
}

void main() {
  vec2 sizeCss = uRes / uDpr;
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;

  vec4 c = vec4(0.0);
  if (uMode == 0)      c = modeFlameBar(px, sizeCss);
  else if (uMode == 1) c = modeSpectralRing(px, sizeCss);
  else if (uMode == 2) c = modeKiAura(px, sizeCss);
  else if (uMode == 3) c = modeBeamClash(px, sizeCss);
  else if (uMode == 4) c = modeSealVortex(px, sizeCss);
  else if (uMode == 5) c = modeBurstFlare(px, sizeCss);
  else if (uMode == 6) c = modeCelKiFlame(px, sizeCss);
  else if (uMode == 8) c = modeBrushRibbon(px, sizeCss);

  float alpha = clamp(c.a * uLit, 0.0, 1.0);
  outColor = vec4(c.rgb * alpha, alpha);

  // Selective HDR bloom extraction: incandescent cores & neon inner energy ONLY (never dark ink outlines!)
  float peak = max(c.r, max(c.g, c.b));
  float bMask = smoothstep(0.54, 0.94, peak) * alpha;
  float boost = 0.90 + 0.95 * smoothstep(0.84, 1.0, peak);
  outBloom = vec4(c.rgb * bMask * boost, bMask);
}`,Mt=`#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform vec2 uUvMax;
uniform float uOff;
out vec4 fragColor;
vec2 cl(vec2 uv) {
  return clamp(uv, uTexel * 0.5, max(uTexel * 0.5, uUvMax - uTexel * 0.5));
}
void main() {
  vec2 uv = vUv * uUvMax;
  vec2 d = uTexel * uOff;
  vec4 c = texture(uTex, cl(uv)) * 0.25;
  c += texture(uTex, cl(uv + vec2( d.x,  d.y))) * 0.1875;
  c += texture(uTex, cl(uv + vec2(-d.x,  d.y))) * 0.1875;
  c += texture(uTex, cl(uv + vec2( d.x, -d.y))) * 0.1875;
  c += texture(uTex, cl(uv + vec2(-d.x, -d.y))) * 0.1875;
  fragColor = c;
}`,Lt=`#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uB1;
uniform sampler2D uB2;
uniform vec2 uScMax;
uniform vec2 uB1Max;
uniform vec2 uB2Max;
uniform vec2 uScTexel;
uniform vec2 uB1Texel;
uniform vec2 uB2Texel;
uniform float uDark;
out vec4 fragColor;

vec3 aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 uvSc = clamp(vUv * uScMax, uScTexel * 0.5, max(uScTexel * 0.5, uScMax - uScTexel * 0.5));
  vec2 uvB1 = clamp(vUv * uB1Max, uB1Texel * 0.5, max(uB1Texel * 0.5, uB1Max - uB1Texel * 0.5));
  vec2 uvB2 = clamp(vUv * uB2Max, uB2Texel * 0.5, max(uB2Texel * 0.5, uB2Max - uB2Texel * 0.5));

  vec4 sc = texture(uScene, uvSc);
  vec3 b1 = texture(uB1, uvB1).rgb;
  vec3 b2 = texture(uB2, uvB2).rgb;
  vec3 bloom = b1 * 0.44 + b2 * 0.62;

  if (uDark > 0.5) {
    // Theatrical selective Dual-Kawase HDR bloom + ACES tone-mapping while preserving razor-sharp dark-ink strokes!
    vec3 straight = sc.a > 0.002 ? (sc.rgb / sc.a) : vec3(0.0);
    float darkInk = (1.0 - smoothstep(0.08, 0.24, max(straight.r, max(straight.g, straight.b)))) * sc.a;
    vec3 bloomAdd = bloom * 0.72 * (1.0 - darkInk * 0.85);
    vec3 hdrPremul = sc.rgb + bloomAdd;
    float bLum = max(bloomAdd.r, max(bloomAdd.g, bloomAdd.b));
    float outA = clamp(max(sc.a, bLum * 0.86), 0.0, 1.0);
    vec3 unpremul = outA > 0.002 ? (hdrPremul / outA) : vec3(0.0);
    vec3 mapped = mix(aces(unpremul * 1.12), straight, darkInk);
    fragColor = vec4(mapped * outA, outA);
  } else {
    // Warm Paper: ultra-crisp cel art + subtle incandescent core gleam (zero muddy bloom halo!)
    vec3 gleam = bloom * 0.20 * sc.a;
    vec3 rgb = clamp(sc.rgb + gleam, 0.0, sc.a);
    fragColor = vec4(rgb, sc.a);
  }
}`,Ge=I=>[parseInt(I.slice(1,3),16)/255,parseInt(I.slice(3,5),16)/255,parseInt(I.slice(5,7),16)/255],Pt={solar:{outer:"#e8194a",mid:"#ff9e18",core:"#fff5b8",rim:"#2a0610"},overdrive:{outer:"#ff2442",mid:"#ffb420",core:"#fff5a8",rim:"#2e0812"},spectral:{outer:"#7b4dff",mid:"#14e09e",core:"#e6fff6",rim:"#160d34"},volt:{outer:"#0ea5e9",mid:"#28f2ff",core:"#fffad0",rim:"#07182c"},arcane:{outer:"#6e24f4",mid:"#e84aff",core:"#fff2ff",rim:"#16072c"},gale:{outer:"#0fa880",mid:"#48f2b8",core:"#ecfff8",rim:"#092a22"},plasma:{outer:"#7e3aff",mid:"#1ad8ff",core:"#ecfeff",rim:"#140b34"},parryGold:{outer:"#14bfff",mid:"#ffcb30",core:"#fffbe0",rim:"#140e28"}},Bt={flameBar:0,spectralRing:1,kiAura:2,beamClash:3,sealVortex:4,burstFlare:5,celKiFlame:6,brushRibbon:8},Ke=class{constructor(){if(this.cv=document.createElement("canvas"),this.gl=this.cv.getContext("webgl2",{alpha:!0,premultipliedAlpha:!0,antialias:!1,depth:!1,stencil:!1,powerPreference:"high-performance"}),!this.gl)return;let e=this.gl;this.halfFloat=!!e.getExtension("EXT_color_buffer_float"),this.internalFmt=this.halfFloat?e.RGBA16F:e.RGBA8,this.texType=this.halfFloat?e.HALF_FLOAT:e.UNSIGNED_BYTE;let t=(a,p)=>{let l=e.createShader(a);if(e.shaderSource(l,p),e.compileShader(l),!e.getShaderParameter(l,e.COMPILE_STATUS))throw new Error("AuraGL shader error: "+e.getShaderInfoLog(l));return l},o=(a,p)=>{let l=e.createProgram();if(e.attachShader(l,t(e.VERTEX_SHADER,a)),e.attachShader(l,t(e.FRAGMENT_SHADER,p)),e.linkProgram(l),!e.getProgramParameter(l,e.LINK_STATUS))throw new Error("AuraGL link error: "+e.getProgramInfoLog(l));return l};this.pr=o(Xe,Ct),this.prKawase=o(Xe,Mt),this.prComp=o(Xe,Lt);let s=e.createBuffer();e.bindBuffer(e.ARRAY_BUFFER,s),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),e.STATIC_DRAW),e.enableVertexAttribArray(0),e.vertexAttribPointer(0,2,e.FLOAT,!1,0,0);let i=(a,p)=>{let l={};for(let c of p)l[c]=e.getUniformLocation(a,c);return l};this.u=i(this.pr,["uRes","uTime","uDpr","uDark","uMode","uBox","uRad","uLit","uLevel","uHeight","uSpeed","uParam1","uParam2","uParam3","uOuter","uMid","uCore","uRim"]),this.uKawase=i(this.prKawase,["uTex","uTexel","uUvMax","uOff"]),this.uComp=i(this.prComp,["uScene","uB1","uB2","uScMax","uB1Max","uB2Max","uScTexel","uB1Texel","uB2Texel","uDark"]),this.w=0,this.h=0,this.targets=null}_makeTex(e,t){let o=this.gl,s=o.createTexture();return o.bindTexture(o.TEXTURE_2D,s),o.texImage2D(o.TEXTURE_2D,0,this.internalFmt,e,t,0,o.RGBA,this.texType,null),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_MIN_FILTER,o.LINEAR),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_MAG_FILTER,o.LINEAR),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_S,o.CLAMP_TO_EDGE),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_T,o.CLAMP_TO_EDGE),s}_makeFbo(e){let t=this.gl,o=t.createFramebuffer();t.bindFramebuffer(t.FRAMEBUFFER,o);let s=[];return e.forEach((i,a)=>{t.framebufferTexture2D(t.FRAMEBUFFER,t.COLOR_ATTACHMENT0+a,t.TEXTURE_2D,i,0),s.push(t.COLOR_ATTACHMENT0+a)}),t.drawBuffers(s),t.bindFramebuffer(t.FRAMEBUFFER,null),o}_ensureTargets(e,t){if(this.w>=e&&this.h>=t&&this.targets)return;let o=this.gl;if(this.targets)for(let r of Object.keys(this.targets)){let A=this.targets[r];A.fbo&&o.deleteFramebuffer(A.fbo),A.tex&&o.deleteTexture(A.tex),A.tex2&&o.deleteTexture(A.tex2)}this.w=Math.max(this.w,e),this.h=Math.max(this.h,t),this.cv.width=this.w,this.cv.height=this.h;let s=this._makeTex(this.w,this.h),i=this._makeTex(this.w,this.h),a=Math.max(4,this.w>>1),p=Math.max(4,this.h>>1),l=Math.max(4,this.w>>2),c=Math.max(4,this.h>>2),S=this._makeTex(a,p),R=this._makeTex(l,c);this.targets={scene:{fbo:this._makeFbo([s,i]),tex:s,tex2:i,w:this.w,h:this.h},b1:{fbo:this._makeFbo([S]),tex:S,w:a,h:p},b2:{fbo:this._makeFbo([R]),tex:R,w:l,h:c}}}renderTo(e,t,o,s,i){let a=this.gl;if(!a)return;this._ensureTargets(t,o);let p=this.targets,l=Math.max(2,t>>1),c=Math.max(2,o>>1),S=Math.max(2,t>>2),R=Math.max(2,o>>2);a.disable(a.BLEND),a.enable(a.SCISSOR_TEST),a.bindFramebuffer(a.FRAMEBUFFER,p.scene.fbo),a.viewport(0,0,t,o),a.scissor(0,0,t,o),a.clearColor(0,0,0,0),a.clear(a.COLOR_BUFFER_BIT),a.useProgram(this.pr);let r=this.u;a.uniform2f(r.uRes,t,o),a.uniform1f(r.uTime,i.time),a.uniform1f(r.uDpr,s),a.uniform1f(r.uDark,i.dark?1:0),a.uniform1i(r.uMode,i.mode),a.uniform4f(r.uBox,i.box.cx,i.box.cy,i.box.hw,i.box.hh),a.uniform1f(r.uRad,i.box.r??12),a.uniform1f(r.uLit,i.lit),a.uniform1f(r.uLevel,i.level),a.uniform1f(r.uHeight,i.height),a.uniform1f(r.uSpeed,i.speed),a.uniform1f(r.uParam1,i.p1??0),a.uniform1f(r.uParam2,i.p2??0),a.uniform1f(r.uParam3,i.p3??0),a.uniform3fv(r.uOuter,i.pal.outer),a.uniform3fv(r.uMid,i.pal.mid),a.uniform3fv(r.uCore,i.pal.core),a.uniform3fv(r.uRim,i.pal.rim),a.drawArrays(a.TRIANGLES,0,3),a.bindFramebuffer(a.FRAMEBUFFER,p.b1.fbo),a.viewport(0,0,l,c),a.scissor(0,0,l,c),a.useProgram(this.prKawase),a.activeTexture(a.TEXTURE0),a.bindTexture(a.TEXTURE_2D,p.scene.tex2),a.uniform1i(this.uKawase.uTex,0),a.uniform2f(this.uKawase.uTexel,1/p.scene.w,1/p.scene.h),a.uniform2f(this.uKawase.uUvMax,t/p.scene.w,o/p.scene.h),a.uniform1f(this.uKawase.uOff,1.35),a.drawArrays(a.TRIANGLES,0,3),a.bindFramebuffer(a.FRAMEBUFFER,p.b2.fbo),a.viewport(0,0,S,R),a.scissor(0,0,S,R),a.activeTexture(a.TEXTURE0),a.bindTexture(a.TEXTURE_2D,p.b1.tex),a.uniform2f(this.uKawase.uTexel,1/p.b1.w,1/p.b1.h),a.uniform2f(this.uKawase.uUvMax,l/p.b1.w,c/p.b1.h),a.uniform1f(this.uKawase.uOff,1.95),a.drawArrays(a.TRIANGLES,0,3),a.bindFramebuffer(a.FRAMEBUFFER,null),a.viewport(0,0,t,o),a.scissor(0,0,t,o),a.clearColor(0,0,0,0),a.clear(a.COLOR_BUFFER_BIT),a.useProgram(this.prComp),a.activeTexture(a.TEXTURE0),a.bindTexture(a.TEXTURE_2D,p.scene.tex),a.uniform1i(this.uComp.uScene,0),a.activeTexture(a.TEXTURE1),a.bindTexture(a.TEXTURE_2D,p.b1.tex),a.uniform1i(this.uComp.uB1,1),a.activeTexture(a.TEXTURE2),a.bindTexture(a.TEXTURE_2D,p.b2.tex),a.uniform1i(this.uComp.uB2,2),a.uniform2f(this.uComp.uScMax,t/p.scene.w,o/p.scene.h),a.uniform2f(this.uComp.uB1Max,l/p.b1.w,c/p.b1.h),a.uniform2f(this.uComp.uB2Max,S/p.b2.w,R/p.b2.h),a.uniform2f(this.uComp.uScTexel,1/p.scene.w,1/p.scene.h),a.uniform2f(this.uComp.uB1Texel,1/p.b1.w,1/p.b1.h),a.uniform2f(this.uComp.uB2Texel,1/p.b2.w,1/p.b2.h),a.uniform1f(this.uComp.uDark,i.dark?1:0),a.drawArrays(a.TRIANGLES,0,3),a.disable(a.SCISSOR_TEST),e.clearRect(0,0,t,o),e.drawImage(this.cv,0,this.h-o,t,o,0,0,t,o)}},Dt=null,zt=()=>Dt||=new Ke,Ve=class{constructor(e,{mode:t="flameBar",palette:o="solar",height:s=34,speed:i=1.15,z:a=1,quality:p=1}={}){this.cv=document.createElement("canvas"),Object.assign(this.cv.style,{position:"absolute",pointerEvents:"none",zIndex:String(a),opacity:"0"}),e.appendChild(this.cv),this.ctx=this.cv.getContext("2d"),this.mode=typeof t=="number"?t:Bt[t],this.height=s,this.speed=i,this.quality=p,this.setPalette(o),this.x=0,this.y=0,this.w=0,this.h=0,this.box=null,this.lit=0,this.target=0,this.level=1,this.p1=0,this.p2=0,this.p3=0,this.visible=!0,this.dirty=!1,this.t0=performance.now(),this.stepped=!1,this.dark=!1,typeof IntersectionObserver<"u"&&new IntersectionObserver(l=>{this.visible=l[0]?.isIntersecting??!0},{rootMargin:"80px"}).observe(this.cv)}setPalette(e){let t=typeof e=="string"?Pt[e]:e;this.pal={outer:Ge(t.outer),mid:Ge(t.mid),core:Ge(t.core),rim:Ge(t.rim)}}place(e,t,o,s,i){this.x=e,this.y=t,this.w=o,this.h=s,this.box=i,Object.assign(this.cv.style,{left:e+"px",top:t+"px",width:o+"px",height:s+"px"})}set on(e){this.target=e?1:0}snap(e){this.lit=this.target=e}render(e,t){if(!this.box||this.w<2||this.h<2)return;let o=Math.min(1,t*10.5);if(this.lit+=(this.target-this.lit)*o,this.lit<.008&&this.target===0){this.lit=0,this.dirty&&(this.cv.style.opacity="0",this.ctx.clearRect(0,0,this.cv.width,this.cv.height),this.dirty=!1);return}if(!this.visible)return;this.cv.style.opacity="1",this.dirty=!0;let s=zt(),i=Math.min(2,(window.devicePixelRatio||1)*this.quality),a=Math.max(2,Math.round(this.w*i)),p=Math.max(2,Math.round(this.h*i));(this.cv.width!==a||this.cv.height!==p)&&(this.cv.width=a,this.cv.height=p);let l=(e-this.t0)/1e3;this.stepped&&(l=Math.floor(l*12)/12),!(this.stepped&&l===this._st&&this.cv.width===a)&&(this._st=l,s.renderTo(this.ctx,a,p,i,{time:l,dark:this.dark,mode:this.mode,box:this.box,lit:Math.min(1,this.lit),level:this.level,height:this.height,speed:this.speed,p1:this.p1,p2:this.p2,p3:this.p3,pal:this.pal}))}},ut=new Set,Ye=performance.now(),ht=!1;function mt(I){let e=Math.min(.05,Math.max(.001,(I-Ye)/1e3));Ye=I;for(let t of ut)t.render(I,e);requestAnimationFrame(mt)}function xt(I){return ut.add(I),ht||(ht=!0,Ye=performance.now(),requestAnimationFrame(mt)),I}var Y=(I,e)=>I+Math.random()*(e-I),ge=(I,e,t)=>Math.max(e,Math.min(t,I));function He(I,e,t,o,s,i=0){I.save(),I.translate(e,t),I.rotate(i),I.beginPath(),I.moveTo(0,-o),I.quadraticCurveTo(0,0,s,0),I.quadraticCurveTo(0,0,0,o),I.quadraticCurveTo(0,0,-s,0),I.quadraticCurveTo(0,0,0,-o),I.closePath(),I.restore()}function bt(I,e,t,o,s=.24,i=5){let a=Math.hypot(t-I,o-e)||1,p=[],l=0;function c(R,r,A,b,h,E,y,u){if(E<=0){y.push([A,b]);return}let d=A-R,P=b-r,n=Math.hypot(d,P)||1,f=-P/n,B=d/n,v=(Math.random()-.5)*h,m=.42+Math.random()*.16,x=R+d*m+f*v,C=r+P*m+B*v;if(c(R,r,x,C,h*.54,E-1,y,u),u<2&&E>=2&&l<i&&Math.random()<(u===0?.34:.22)){l++;let F=Math.atan2(b-r,A-R)+(Math.random()<.5?-1:1)*Y(.32,.88),_=n*Y(.55,1.05)*(u===0?.85:.65),H=x+Math.cos(F)*_,M=C+Math.sin(F)*_,Z=[[x,C]];c(x,C,H,M,h*.58,Math.max(2,E-1),Z,u+1),p.push({pts:Z,level:u+1})}c(x,C,A,b,h*.54,E-1,y,u)}let S=[[I,e]];return c(I,e,t,o,a*s*1.15,5,S,0),[{pts:S,level:0},...p]}var vt=new Set,gt=!1;function wt(I){for(let e of vt)e.frame(I);requestAnimationFrame(wt)}var We=class{constructor(e,{z:t=6,bleed:o=0}={}){this.host=e,this.bleed=o,this.cv=document.createElement("canvas"),Object.assign(this.cv.style,{position:"absolute",left:-o+"px",top:-o+"px",pointerEvents:"none",zIndex:String(t)}),e.appendChild(this.cv),this.ctx=this.cv.getContext("2d"),this.items=[],this.persistent=[],this.stepped=!1,this.dark=!1,this.dirty=!1,this.visible=!0,typeof IntersectionObserver<"u"&&new IntersectionObserver(s=>{this.visible=s[0]?.isIntersecting??!0},{rootMargin:"120px"}).observe(this.cv),vt.add(this),gt||(gt=!0,requestAnimationFrame(wt))}size(){let e=this.host.clientWidth+this.bleed*2,t=this.host.clientHeight+this.bleed*2,o=Math.min(2,window.devicePixelRatio||1),s=Math.max(2,Math.round(e*o)),i=Math.max(2,Math.round(t*o));(this.cv.width!==s||this.cv.height!==i)&&(this.cv.width=s,this.cv.height=i,this.cv.style.width=e+"px",this.cv.style.height=t+"px"),this.ctx.setTransform(o,0,0,o,this.bleed*o,this.bleed*o)}add(e){return e.t0=performance.now()+(e.delay||0),this.items.push(e),e}addPersistent(e){return this.persistent.push(e),()=>{let t=this.persistent.indexOf(e);t>=0&&this.persistent.splice(t,1)}}clear(){this.items.length=0,this.dirty=!0}frame(e){if(!(this.items.length>0||this.persistent.length>0)){this.dirty&&(this.size(),this.ctx.clearRect(-this.bleed,-this.bleed,this.host.clientWidth+this.bleed*2,this.host.clientHeight+this.bleed*2),this.dirty=!1);return}if(!this.visible&&this.items.length===0)return;let o=this.stepped?Math.floor(e/83.33)*83.33:e;if(this.stepped&&o===this._lastT)return;this._lastT=o,this.size(),this.dirty=!0;let s=this.ctx;s.clearRect(-this.bleed,-this.bleed,this.host.clientWidth+this.bleed*2,this.host.clientHeight+this.bleed*2);for(let i of this.persistent)i(s,o,this.dark);this.items=this.items.filter(i=>{let a=(o-i.t0)/i.dur;return a>=1?(i.onDone&&!i._done&&(i._done=!0,i.onDone()),!1):(a>=0&&(s.save(),i.draw(s,ge(a,0,1),o,this.dark),s.restore()),!0)})}bolt(e,t,o,s,{dur:i=270,width:a=2.6,jag:p=.22,coreColor:l="#ffffff",midColor:c="#66e4ff",outerColor:S="#2542e8",outerColorDark:R="#3a86ff",anchorFlare:r=!0,taper:A="both",delay:b=0}={}){let h=bt(e,t,o,s,p,5),E=0,y=u=>u<.14?1:u<.25?.28:u<.4?.96:u<.56?.42:u<.66?.78:Math.max(0,(1-(u-.66)/.34)*.72);return this.add({dur:i,delay:b,draw(u,d,P,n){P-E>72&&d>.22&&d<.72&&Math.random()<.65&&(h=bt(e,t,o,s,p*1.08,4),E=P);let f=y(d);if(f<=.01)return;u.lineCap="round",u.lineJoin="round";let B=(v,m,x,C="source-over")=>{u.save(),u.globalCompositeOperation=C,u.strokeStyle=v;for(let{pts:T,level:F}of h){let _=T.length-1,H=F===0?1:F===1?.52:.3;for(let M=0;M<_;M++){let Z=(M+.5)/_,N=1;F>0||A==="tip"?N=Math.max(.18,1-Z*.85):A==="both"&&(N=.58+.52*Math.sin(Z*Math.PI));let O=Math.max(.45,a*H*N*m);u.globalAlpha=ge(f*x*(F===0?1:.82),0,1),u.lineWidth=O,u.beginPath(),u.moveTo(T[M][0],T[M][1]),u.lineTo(T[M+1][0],T[M+1][1]),u.stroke()}}u.restore()};if(n?(B(R,4.6,.17,"lighter"),B(c,2,.56,"lighter"),B(l,.72,1,"lighter")):(B(S,3.6,.11,"source-over"),B(S,1.65,.72,"source-over"),B(c,1.05,.94,"source-over"),B(l,.48,1,"source-over")),r&&d<.65){let v=(1-d/.65)*f,m=[[e,t],[o,s]];for(let[x,C]of m)u.save(),u.globalCompositeOperation=n?"lighter":"source-over",u.globalAlpha=v*.65,u.fillStyle=n?c:S,He(u,x,C,9*v+3,2.2*v+.8,.2),u.fill(),u.globalAlpha=v,u.fillStyle="#ffffff",He(u,x,C,5.5*v+2,1.3*v+.5,.2),u.fill(),u.restore()}}})}slash(e,t,o,s,{dur:i=280,bend:a=-28,width:p=16,color:l="#e8194a",midColor:c="#ffbe2e",coreColor:S="#ffffff",inkColor:R="#2a0918",delay:r=0}={}){let A=(e+o)/2,b=(t+s)/2,h=o-e,E=s-t,y=Math.hypot(h,E)||1,u=-E/y,d=h/y,P=A+u*a,n=b+d*a,f=m=>{let x=1-m;return[x*x*e+2*x*m*P+m*m*o,x*x*t+2*x*m*n+m*m*s]},B=m=>{let x=2*(1-m)*(P-e)+2*m*(o-P),C=2*(1-m)*(n-t)+2*m*(s-n),T=Math.hypot(x,C)||1;return[-C/T,x/T]},v=(m,x,C,T,F)=>{let H=[],M=[];for(let Z=0;Z<=18;Z++){let N=Z/18,O=x+(C-x)*N,[pe,g]=f(O),[k,L]=B(O),D=Math.pow(Math.sin(N*Math.PI),.72)*(.65+.55*N),z=T*D*.5;H.push([pe+k*z,g+L*z]),M.push([pe-k*z,g-L*z])}m.beginPath(),m.moveTo(H[0][0],H[0][1]);for(let Z=1;Z<H.length;Z++)m.lineTo(H[Z][0],H[Z][1]);for(let Z=M.length-1;Z>=0;Z--)m.lineTo(M[Z][0],M[Z][1]);m.closePath(),m.fillStyle=F,m.fill()};return this.add({dur:i,delay:r,draw(m,x,C,T){let F=ge(Math.pow(x*1.45,.55),0,1),_=ge((x-.16)/.84,0,1),H=x<.6?1:1-(x-.6)/.4;if(F-_<.02)return;let M=p*(1-x*.45);m.save(),T?(m.globalCompositeOperation="lighter",m.globalAlpha=H*.35,v(m,_,F,M*2.1,l)):(m.globalAlpha=H*.25,v(m,_,F,M*1.75,l),m.globalAlpha=H*.75,v(m,_,F,M*1.15,R)),m.globalAlpha=H*.96,v(m,_,F,M,l),m.globalAlpha=H,v(m,_,F,M*.62,c),v(m,_,F,M*.32,S),m.restore()}})}hexShatter(e,t,o=34,{dur:s=580,delay:i=0}={}){let a=[];for(let c=0;c<14;c++){let S=c/14*Math.PI*2+Y(-.1,.1),R=S+Y(.28,.56),r=Y(.15,.48)*o,A=Y(.75,1.12)*o,b=(S+R)/2,h=(r+A)*.5,E=Math.cos(b)*h,y=Math.sin(b)*h,u=[[Math.cos(S)*r-E,Math.sin(S)*r-y],[Math.cos(S)*A-E,Math.sin(S)*A-y],[Math.cos(R)*A-E,Math.sin(R)*A-y],[Math.cos(R)*r-E,Math.sin(R)*r-y]];a.push({px0:E,py0:y,poly:u,vx:Math.cos(b)*Y(110,235),vy:Math.sin(b)*Y(110,235)-Y(20,65),rotSpd:Y(-11,11),flipSpd:Y(5,13),tint:c%3===0?"#a8f8ff":c%3===1?"#3ee0ff":"#c4a8ff"})}let l=[...Array(7)].map((c,S)=>{let R=S/7*Math.PI*2+Y(-.2,.2),r=[[0,0]],A=0;for(let b=1;b<=3;b++){A=b/3*o;let h=R+Y(-.22,.22);r.push([Math.cos(h)*A,Math.sin(h)*A])}return r});return this.add({dur:s,delay:i,draw(c,S,R,r){if(S<.24){let y=S/.24;c.save(),c.translate(e,t),c.beginPath();for(let u=0;u<6;u++){let d=u/6*Math.PI*2-Math.PI/6,P=Math.cos(d)*o*(.94+.1*y),n=Math.sin(d)*o*(.94+.1*y);u===0?c.moveTo(P,n):c.lineTo(P,n)}c.closePath(),c.fillStyle=r?"rgba(56, 224, 255, 0.24)":"rgba(32, 190, 240, 0.22)",c.fill(),c.strokeStyle=r?"#7ef4ff":"#1680c8",c.lineWidth=2.6,c.stroke(),c.strokeStyle="#ffffff",c.lineWidth=2.2;for(let u of l){c.beginPath(),c.moveTo(u[0][0],u[0][1]);for(let d=1;d<u.length;d++)c.lineTo(u[d][0]*(.4+.65*y),u[d][1]*(.4+.65*y));c.stroke()}c.restore();return}let A=(S-.24)/.76,b=A*(s*.76)/1e3,h=A<.55?1:1-(A-.55)/.45,E=(1-Math.exp(-b*3.8))/3.8;for(let y of a){let u=e+y.px0+y.vx*E,d=t+y.py0+y.vy*E+220*b*b,P=y.rotSpd*b,n=.28+.72*Math.abs(Math.cos(y.flipSpd*b));c.save(),c.translate(u,d),c.rotate(P),c.scale(1,n),c.globalAlpha=h*.92,c.beginPath(),c.moveTo(y.poly[0][0],y.poly[0][1]);for(let f=1;f<y.poly.length;f++)c.lineTo(y.poly[f][0],y.poly[f][1]);c.closePath(),c.fillStyle=y.tint,c.fill(),c.strokeStyle=r?"#ffffff":"#1b3b72",c.lineWidth=1.4,c.stroke(),c.restore()}}})}impactFrame(e,t,{rMax:o=136,spikes:s=28,dur:i=480,colors:a=["#24f0ff","#a84dff","#ffca2c","#ffffff"],delay:p=0}={}){let l=[...Array(s)].map((r,A)=>({a:A/s*Math.PI*2+Y(-.08,.08),len:Y(.56,1.06),w:Y(.028,.074),col:a[A%a.length]})),c=[...Array(56)].map((r,A)=>({a:A/56*Math.PI*2+Y(-.025,.025),inR:Y(.32,.62),w:Y(.01,.036)})),S=[...Array(4)].map((r,A)=>{let b=A*(Math.PI*.5)+Y(-.35,.35),h=[];for(let E=0;E<=6;E++){let y=E/6,u=b+(E>0&&E<6?Y(-.22,.22):0);h.push({a:u,r:y*.96})}return h}),R=[...Array(14)].map(()=>({a:Y(0,Math.PI*2),dist0:Y(.28,.62),dist1:Y(.88,1.28),sz:Y(2.2,5.2),col:a[Math.floor(Y(0,a.length))]}));return this.add({dur:i,delay:p,draw(r,A,b,h){let E=a[0]||"#24f0ff",y=a[1]||"#a84dff",u=a[2]||"#ffca2c";if(A<.24){let v=A<.12,m=.84+.2*(A/.24),x=o*m;r.save(),r.translate(e,t),r.beginPath(),r.arc(0,0,x,0,Math.PI*2),r.clip(),r.fillStyle=v?"#ffffff":"#0b0a14",r.fillRect(-x,-x,x*2,x*2),r.fillStyle=v?"#090812":"#ffffff";for(let C of c){let T=x*C.inR;r.beginPath(),r.moveTo(Math.cos(C.a-C.w)*(x*1.05),Math.sin(C.a-C.w)*(x*1.05)),r.lineTo(Math.cos(C.a)*T,Math.sin(C.a)*T),r.lineTo(Math.cos(C.a+C.w)*(x*1.05),Math.sin(C.a+C.w)*(x*1.05)),r.closePath(),r.fill()}r.beginPath();for(let C=0;C<s;C++){let T=l[C],F=x*T.len*.88,_=x*(C%2===0?.24:.34),H=T.a+Math.PI/s,M=Math.cos(T.a)*F,Z=Math.sin(T.a)*F,N=Math.cos(H)*_,O=Math.sin(H)*_;C===0?r.moveTo(M,Z):r.lineTo(M,Z),r.lineTo(N,O)}r.closePath(),r.fillStyle=v?"#090812":"#ffffff",r.fill(),r.beginPath(),r.arc(0,0,x*(v?.28:.22),0,Math.PI*2),r.fillStyle=v?"#ffffff":"#090812",r.fill(),r.save(),r.strokeStyle=E,r.lineWidth=6.5,r.shadowColor=E,r.shadowBlur=22,r.beginPath(),r.arc(0,0,x*.62,0,Math.PI*2),r.stroke(),r.strokeStyle="#ffffff",r.lineWidth=2,r.stroke(),r.restore(),r.save(),r.strokeStyle="#ffffff",r.shadowColor=E,r.shadowBlur=12,r.lineWidth=2.6,r.lineJoin="miter";for(let C of S){r.beginPath();for(let T=0;T<C.length;T++){let F=Math.cos(C[T].a)*x*C[T].r,_=Math.sin(C[T].a)*x*C[T].r;T===0?r.moveTo(F,_):r.lineTo(F,_)}r.stroke()}r.restore(),r.restore();return}let d=(A-.24)/.76,P=1-Math.pow(1-d,3),n=Math.pow(1-d,1.25),f=o*(.44+.72*P);if(r.save(),r.translate(e,t),n>.08){r.save(),r.beginPath(),r.arc(0,0,f,0,Math.PI*2),r.clip();let v=r.createRadialGradient(0,0,f*.52,0,0,f);v.addColorStop(0,"rgba(255,255,255,0)"),v.addColorStop(.76,h?"rgba(255,255,255,0.03)":"rgba(20,16,38,0.02)"),v.addColorStop(.94,E),v.addColorStop(1,"rgba(255,255,255,0)"),r.globalAlpha=n*(h?.24:.14),r.fillStyle=v,r.fillRect(-f,-f,f*2,f*2),r.strokeStyle=h?"rgba(180, 232, 255, 0.22)":"rgba(40, 32, 68, 0.12)",r.lineWidth=1,r.globalAlpha=n*(1-d*.5);let m=Math.max(18,f*.26);for(let C=-f;C<=f;C+=m){let T=C/f*f*.22*(1-d*.4);r.beginPath(),r.moveTo(-f,C),r.quadraticCurveTo(0,C+T,f,C),r.stroke(),r.beginPath(),r.moveTo(C,-f),r.quadraticCurveTo(C+T,0,C,f),r.stroke()}r.save(),r.rotate(-.62);let x=r.createLinearGradient(-f,0,f,0);x.addColorStop(0,"rgba(255,255,255,0)"),x.addColorStop(.5,h?"rgba(220,235,255,0.28)":"rgba(60,55,88,0.14)"),x.addColorStop(1,"rgba(255,255,255,0)"),r.globalAlpha=n*.65,r.fillStyle=x,r.beginPath(),r.ellipse(f*.15*d,-f*.08,f*.85,11*(1-d*.4),0,0,Math.PI*2),r.fill(),r.restore(),r.restore()}h&&(r.globalCompositeOperation="lighter");let B=Math.max(1.2,7.5-5.5*d);if(r.globalAlpha=n*(h?.72:.48),r.strokeStyle=y,r.lineWidth=B*.85,r.beginPath(),r.arc(2.4*(1-d*.5),1.6*(1-d*.5),Math.max(2,f-2.2),0,Math.PI*2),r.stroke(),r.globalAlpha=n*(h?.92:.72),r.strokeStyle=E,r.lineWidth=B,h&&(r.shadowColor=E,r.shadowBlur=14),r.beginPath(),r.arc(0,0,f,0,Math.PI*2),r.stroke(),r.shadowBlur=0,r.globalAlpha=n*.88,r.strokeStyle="#ffffff",r.lineWidth=Math.max(1,B*.36),r.beginPath(),r.arc(0,0,f-.5,-Math.PI*.82,-Math.PI*.24),r.stroke(),r.beginPath(),r.arc(0,0,f-.5,Math.PI*.16,Math.PI*.64),r.stroke(),d<.55){let v=d/.55;for(let m=0;m<l.length;m+=2){let x=l[m],C=o*(.22+.48*v),T=o*x.len*(.68+.38*v),F=x.w*(1-v*.75);r.globalAlpha=(1-v)*.68,r.beginPath(),r.moveTo(Math.cos(x.a-F)*C,Math.sin(x.a-F)*C),r.lineTo(Math.cos(x.a)*T,Math.sin(x.a)*T),r.lineTo(Math.cos(x.a+F)*C,Math.sin(x.a+F)*C),r.closePath(),r.fillStyle=x.col,r.fill()}}for(let v of R){let m=o*(v.dist0+(v.dist1-v.dist0)*P),x=Math.cos(v.a)*m,C=Math.sin(v.a)*m-d*14;r.save(),r.translate(x,C),r.rotate(v.a),r.globalAlpha=n*.92,r.fillStyle=v.col,r.beginPath(),r.ellipse(0,0,v.sz*1.45,v.sz*.58,0,0,Math.PI*2),r.fill(),r.fillStyle="#ffffff",r.beginPath(),r.ellipse(0,0,v.sz*.65,v.sz*.25,0,0,Math.PI*2),r.fill(),r.restore()}r.restore()}})}compressRings(e,t,{hw:o=74,hh:s=26,dur:i=360,pri:a="#24f0ff",sec:p="#a84dff",delay:l=0}={}){return this.add({dur:i,delay:l,draw(c,S,R,r){let A=1-Math.pow(S,1.5),b=Math.sin(S*Math.PI)*(r?.82:.62);if(!(b<=.01)){c.save(),c.translate(e,t),r&&(c.globalCompositeOperation="lighter");for(let h=0;h<3;h++){let E=(12+h*16)*(.28+.72*A),y=o+E,u=s+E*.85;c.globalAlpha=b*(1-h*.25),c.strokeStyle=h%2===0?a:p,c.lineWidth=Math.max(1.1,2.4-h*.5),c.beginPath(),c.ellipse(0,0,y,u,0,Math.PI*.64,Math.PI*1.36),c.stroke(),c.beginPath(),c.ellipse(0,0,y,u,0,-Math.PI*.36,Math.PI*.36),c.stroke()}c.restore()}}})}ring(e,t,{r0:o=12,r1:s=96,dur:i=380,color:a="#ffbe2e",outerColor:p="#e8194a",width:l=8,aspect:c=1,tilt:S=0,delay:R=0}={}){return this.add({dur:i,delay:R,draw(r,A,b,h){let E=1-Math.pow(1-A,3),y=o+(s-o)*E,u=Math.max(.8,l*(1-A*.88)),d=1-A*A;r.save(),r.translate(e,t),r.rotate(S),r.scale(1,c),h&&(r.globalCompositeOperation="lighter"),r.beginPath(),r.arc(0,0,y,0,Math.PI*2);let P=h?1:.68;r.strokeStyle=p,r.globalAlpha=d*(h?.34:.2),r.lineWidth=u*2.4*P,r.stroke(),r.strokeStyle=a,r.globalAlpha=d*(h?.94:.85),r.lineWidth=u*1.05*P,r.stroke(),r.strokeStyle="#ffffff",r.globalAlpha=d,r.lineWidth=Math.max(.8,u*.36*P),r.stroke(),r.restore()}})}sparks(e,t,{n:o=16,speed:s=240,dur:i=520,colors:a=["#ffbe2e","#ff2855","#34d8ff","#ffffff"],dir:p=0,spread:l=Math.PI*2,size:c=4.5,gravity:S=190,debris:R=!1,delay:r=0}={}){let A=[...Array(o)].map((b,h)=>{let E=p+Y(-l/2,l/2),y=s*Y(.38,1.15);return{vx:Math.cos(E)*y,vy:Math.sin(E)*y,col:a[h%a.length],sz:c*Y(.65,1.35),rot:Y(0,Math.PI*2),rotV:Y(-10,10),isCube:R&&h%3===0}});return this.add({dur:i,delay:r,draw(b,h,E,y){let u=h*i/1e3,d=3.4,P=(1-Math.exp(-u*d))/d,n=Math.exp(-u*d),f=h<.55?1:1-(h-.55)/.45;b.save();for(let B of A){let v=e+B.vx*P,m=t+B.vy*P+.5*S*u*u;if(B.isCube){let H=B.sz*1.45*(1-h*.55);b.save(),b.translate(v,m),b.rotate(B.rot+B.rotV*u),b.globalAlpha=f,b.fillStyle=y?"#2a3048":"#262033",b.fillRect(-H*.5,-H*.5,H,H*.72),b.fillStyle=B.col,b.fillRect(-H*.5,-H*.5,H,H*.26),b.restore();continue}let x=B.vx*n,C=B.vy*n+S*u,T=.042,F=v-x*T,_=m-C*T;b.save(),y&&(b.globalCompositeOperation="lighter"),b.lineCap="round",b.strokeStyle=B.col,b.globalAlpha=f*(y?.5:.4),b.lineWidth=B.sz*1.65*(1-h*.5),b.beginPath(),b.moveTo(F,_),b.lineTo(v,m),b.stroke(),b.globalAlpha=f*.95,b.lineWidth=B.sz*.85*(1-h*.5),b.stroke(),b.strokeStyle="#ffffff",b.globalAlpha=f,b.lineWidth=Math.max(.8,B.sz*.38*(1-h*.5)),b.beginPath(),b.moveTo((F+v)*.5,(_+m)*.5),b.lineTo(v,m),b.stroke(),b.restore()}b.restore()}})}smoke(e,t,{n:o=8,dur:s=760,r:i=14,spread:a=24,rise:p=44,tint:l="cool",delay:c=0}={}){let S=[...Array(o)].map((R,r)=>{let A=r/o*Math.PI*2+Y(-.35,.35);return{ox:Math.cos(A)*Y(.25,1)*a,oy:Math.sin(A)*Y(.2,.8)*a*.6,vx:Math.cos(A)*Y(18,52),vy:-Y(p*.55,p*1.25),r:i*Y(.75,1.38),phase:Y(0,6.28)}});return this.add({dur:s,delay:c,draw(R,r,A,b){let h=r*s/1e3,E=r<.28?.45+r/.28*.72:1.17+(r-.28)*.32,y=r<.32?r/.32:Math.pow(1-(r-.32)/.68,1.35);for(let u of S){let d=e+u.ox+u.vx*h*.75+Math.sin(h*4+u.phase)*3,P=t+u.oy+u.vy*h,n=u.r*E,f=R.createRadialGradient(d-n*.25,P-n*.28,n*.08,d,P,n);if(b){let B=l==="spectral"?`rgba(180, 245, 225, ${.55*y})`:`rgba(210, 206, 232, ${.52*y})`,v=l==="spectral"?`rgba(92, 74, 155, ${.28*y})`:`rgba(108, 102, 134, ${.26*y})`;f.addColorStop(0,B),f.addColorStop(.62,v),f.addColorStop(1,"rgba(80, 76, 110, 0)")}else{let B=l==="spectral"?`rgba(145, 210, 194, ${.65*y})`:`rgba(220, 214, 228, ${.72*y})`,v=l==="spectral"?`rgba(96, 84, 136, ${.42*y})`:`rgba(132, 124, 148, ${.42*y})`;f.addColorStop(0,B),f.addColorStop(.65,v),f.addColorStop(1,"rgba(120, 112, 138, 0)")}R.fillStyle=f,R.beginPath(),R.arc(d,P,n,0,Math.PI*2),R.fill()}}})}homingBolt(e,t,o,s,{dur:i=300,bend:a=55,color:p="#ff2454",midColor:l="#ffbe2e",onHit:c=null,delay:S=0}={}){let R=o-e,r=s-t,A=Math.hypot(R,r)||1,b=-r/A,h=R/A,E=e+R*.28+b*a,y=t+r*.28+h*a,u=e+R*.72+b*(a*.55),d=t+r*.72+h*(a*.55),P=n=>{let f=1-n;return[f*f*f*e+3*f*f*n*E+3*f*n*n*u+n*n*n*o,f*f*f*t+3*f*f*n*y+3*f*n*n*d+n*n*n*s]};return this.add({dur:i,delay:S,onDone:c,draw(n,f,B,v){let m=ge(Math.pow(f,.78),0,1),x=ge(m-.44,0,1),C=16;n.save(),v&&(n.globalCompositeOperation="lighter"),n.lineCap="round";for(let _=0;_<C;_++){let H=x+(m-x)*_/C,M=x+(m-x)*(_+1)/C,Z=P(H),N=P(M),O=(_+1)/C;n.strokeStyle=p,n.globalAlpha=O*(v?.55:.42),n.lineWidth=O*12,n.beginPath(),n.moveTo(Z[0],Z[1]),n.lineTo(N[0],N[1]),n.stroke(),n.strokeStyle=l,n.globalAlpha=O*.95,n.lineWidth=O*5.5,n.stroke(),n.strokeStyle="#ffffff",n.globalAlpha=O,n.lineWidth=Math.max(1,O*2.4),n.stroke()}let[T,F]=P(m);n.fillStyle="#ffffff",n.globalAlpha=1,He(n,T,F,11,3.4,m*4),n.fill(),n.restore()}})}speedLines(e,t,o,s,{n:i=9,spreadY:a=22,dur:p=240,color:l="#24d8ff",delay:c=0}={}){let S=[...Array(i)].map(()=>({oy:Y(-a,a),s0:Y(0,.25),s1:Y(.75,1.08),w:Y(1.2,2.8)}));return this.add({dur:p,delay:c,draw(R,r,A,b){let h=1-r;R.save(),b&&(R.globalCompositeOperation="lighter");for(let E of S){let y=E.s0+(E.s1-E.s0)*ge(r*.9,0,1),u=ge(E.s1+r*.15,0,1.15),d=e+(o-e)*y,P=t+(s-t)*y+E.oy,n=e+(o-e)*u,f=t+(s-t)*u+E.oy,B=R.createLinearGradient(d,P,n,f);B.addColorStop(0,"rgba(36, 216, 255, 0)"),B.addColorStop(.6,l),B.addColorStop(1,"#ffffff"),R.strokeStyle=B,R.globalAlpha=h*(b?.95:.85),R.lineWidth=E.w*(1-r*.4),R.beginPath(),R.moveTo(d,P),R.lineTo(n,f),R.stroke()}R.restore()}})}glint(e,t,{r:o=24,dur:s=240,color:i="#ffbe2e",rot:a=.25,delay:p=0}={}){return this.add({dur:s,delay:p,draw(l,c,S,R){let r=c<.35?c/.35:1-(c-.35)/.65;l.save(),R&&(l.globalCompositeOperation="lighter"),l.globalAlpha=r*.85,l.fillStyle=i,He(l,e,t,o*r*1.25,o*.22*r,a+c*.35),l.fill(),l.globalAlpha=r,l.fillStyle="#ffffff",He(l,e,t,o*r*.85,o*.12*r,a+c*.35),l.fill(),l.restore()}})}drawPentagram(e,t,o,s,i,a,p){if(i<=.01)return;let l=ge(i,0,1);e.save(),e.translate(t,o),p&&(e.globalCompositeOperation="lighter");let c=p?"#7c3aed":"#4a26d4",S=p?"#c084fc":"#8b3dff",R="#eefaff",r=(E,y)=>{e.lineCap="round",e.lineJoin="round",e.strokeStyle=c,e.globalAlpha=(p?.32:.24)*Math.min(1,l*2.2),e.lineWidth=y*4.2,e.beginPath(),E(),e.stroke(),e.strokeStyle=S,e.globalAlpha=.88*Math.min(1,l*2),e.lineWidth=y*1.7,e.beginPath(),E(),e.stroke(),e.strokeStyle=R,e.globalAlpha=.96*Math.min(1,l*2),e.lineWidth=Math.max(1,y*.68),e.beginPath(),E(),e.stroke()},A=Math.PI*2*ge(l*1.25,0,1),b=a*(.45+l*.9);if(r(()=>{e.arc(0,0,s,-Math.PI/2+b*.35,-Math.PI/2+b*.35+A)},2.4),l>.12){let E=Math.PI*2*ge((l-.12)*1.3,0,1);r(()=>{e.arc(0,0,s*.86,Math.PI/2-b*.5,Math.PI/2-b*.5+E)},1.5)}if(l>.22){let y=Math.floor(24*ge((l-.22)/.68,0,1));e.save(),e.rotate(b*.25),r(()=>{for(let u=0;u<y;u++){let d=u/24*Math.PI*2,P=s*(u%4===0?.82:.87),n=s*(u%4===0?1.03:.98);e.moveTo(Math.cos(d)*P,Math.sin(d)*P),e.lineTo(Math.cos(d)*n,Math.sin(d)*n)}},1.2),e.restore()}let h=ge((l-.15)/.8,0,1);if(h>0){let E=[0,2,4,1,3,0],y=[...Array(5)].map((P,n)=>{let f=-Math.PI/2+n*Math.PI*2/5+b*.15;return[Math.cos(f)*s*.84,Math.sin(f)*s*.84]}),u=5,d=h*u;r(()=>{for(let P=0;P<u;P++){let n=ge(d-P,0,1);if(n<=0)break;let f=y[E[P]],B=y[E[P+1]];e.moveTo(f[0],f[1]),e.lineTo(f[0]+(B[0]-f[0])*n,f[1]+(B[1]-f[1])*n)}},2.6);for(let P=0;P<5;P++)if(d>=P+.25){let[n,f]=y[E[P]];e.save(),e.globalAlpha=.95,e.fillStyle="#ffffff",He(e,n,f,9+l*6,2.5+l*1.5,a*2),e.fill(),e.restore()}}e.restore()}drawCrater(e,t,o,s,i,a){if(i<=.01)return;e.save(),e.translate(t,o),e.globalAlpha=i;let p=e.createRadialGradient(0,0,s*.35,0,0,s*1.12);a?(p.addColorStop(0,"rgba(6, 5, 14, 0.8)"),p.addColorStop(.58,"rgba(34, 26, 62, 0.42)"),p.addColorStop(1,"rgba(18, 14, 34, 0)")):(p.addColorStop(0,"rgba(36, 28, 48, 0.32)"),p.addColorStop(.55,"rgba(72, 62, 86, 0.16)"),p.addColorStop(1,"rgba(72, 62, 86, 0)")),e.fillStyle=p,e.beginPath(),e.arc(0,0,s*1.12,0,Math.PI*2),e.fill();let l=[{a:.18,len:1.02,w:5,kinks:[.06,-.09,.07,-.04],fork:.42},{a:.92,len:.88,w:4.2,kinks:[-.08,.11,-.05,.03],fork:-.48},{a:1.62,len:1.08,w:5.4,kinks:[.09,-.07,.08,-.06],fork:.38},{a:2.38,len:.82,w:3.8,kinks:[-.07,-.05,.1,-.03],fork:0},{a:3.04,len:1.04,w:4.8,kinks:[.05,.09,-.1,.05],fork:-.4},{a:3.82,len:.9,w:4.2,kinks:[-.09,.06,-.08,.04],fork:.46},{a:4.62,len:1,w:5,kinks:[.08,-.1,.06,-.05],fork:-.44},{a:5.42,len:.86,w:3.6,kinks:[-.06,.08,-.04,.03],fork:0}],c=a?"#7e76a8":"#241c30",S=a?"rgba(180,170,230,0.35)":"rgba(255,250,242,0.55)";for(let r of l){let A=s*.46,b=s*r.len*.68,h=[[Math.cos(r.a)*A,Math.sin(r.a)*A]],E=r.a;for(let d=0;d<r.kinks.length;d++){E+=r.kinks[d];let P=A+b*(d+1)/r.kinks.length;h.push([Math.cos(E)*P,Math.sin(E)*P])}let y=[],u=[];for(let d=0;d<h.length;d++){let P=d/(h.length-1),n=r.w*Math.pow(1-P,1.35)*.5,f=h[d],B=h[Math.min(h.length-1,d+1)],v=h[Math.max(0,d-1)],m=B[0]-v[0],x=B[1]-v[1],C=Math.hypot(m,x)||1,T=-x/C,F=m/C;y.push([f[0]+T*n,f[1]+F*n]),u.push([f[0]-T*n,f[1]-F*n])}e.strokeStyle=S,e.lineWidth=1.1,e.beginPath(),e.moveTo(y[0][0]+.8,y[0][1]+.8);for(let d=1;d<y.length;d++)e.lineTo(y[d][0]+.8,y[d][1]+.8);e.stroke(),e.fillStyle=c,e.beginPath(),e.moveTo(y[0][0],y[0][1]);for(let d=1;d<y.length;d++)e.lineTo(y[d][0],y[d][1]);for(let d=u.length-1;d>=0;d--)e.lineTo(u[d][0],u[d][1]);if(e.closePath(),e.fill(),r.fork){let d=h[2],P=r.a+r.fork,n=s*.24,f=d[0]+Math.cos(P+.08)*n*.5,B=d[1]+Math.sin(P+.08)*n*.5,v=d[0]+Math.cos(P-.06)*n,m=d[1]+Math.sin(P-.06)*n,x=-Math.sin(P),C=Math.cos(P);e.beginPath(),e.moveTo(d[0]+x*1.4,d[1]+C*1.4),e.lineTo(f+x*.7,B+C*.7),e.lineTo(v,m),e.lineTo(f-x*.7,B-C*.7),e.lineTo(d[0]-x*1.4,d[1]-C*1.4),e.closePath(),e.fill()}}e.strokeStyle=a?"rgba(130, 118, 172, 0.45)":"rgba(32, 24, 44, 0.5)",e.lineWidth=2;for(let r=0;r<5;r++){let A=r*1.26+.15;e.beginPath(),e.arc(0,0,s*.68,A,A+.65),e.stroke()}let R=[[.78,-.32,11,7,.4],[-.76,.36,12,8,-.5],[.4,.8,10,7,1.1],[-.52,-.72,11,7,.8],[.68,.58,8,5,-.2],[-.82,-.2,8,5,.5],[.14,-.82,9,6,-.9],[-.22,.82,8,5,.3]];for(let[r,A,b,h,E]of R)e.save(),e.translate(r*s*.9,A*s*.9),e.rotate(E),e.fillStyle=a?"#383254":"#554c66",e.strokeStyle=a?"#110e1c":"#1b1526",e.lineWidth=1.5,e.beginPath(),e.moveTo(-b*.55,h*.32),e.lineTo(-b*.22,-h*.58),e.lineTo(b*.52,-h*.22),e.lineTo(b*.36,h*.52),e.closePath(),e.fill(),e.fillStyle=a?"#5b5282":"#857b98",e.beginPath(),e.moveTo(-b*.52,h*.1),e.lineTo(-b*.22,-h*.56),e.lineTo(b*.48,-h*.22),e.lineTo(0,-h*.05),e.closePath(),e.fill(),e.stroke(),e.restore();e.restore()}};var $e=`#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`,It=`#version 300 es
precision highp float;

in vec2 vUv;
uniform vec2 uRes;
uniform float uTime;
uniform float uDark;
uniform float uSolo;
uniform vec3 uElPri;
uniform vec3 uElSec;
uniform vec3 uElDeep;
uniform vec3 uElHot;
uniform float uWaveU;
uniform vec3 uPrevPri;
uniform vec3 uPrevSec;
uniform vec3 uPrevDeep;
uniform int uPillCount;
uniform vec4 uPills[16];     // cx, cy, hw, hh (CSS px, y-down)
uniform vec4 uPillMeta[16];  // radius, energy, active, pad

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outBloom;

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                     -0.577350269189626, 0.024390243902439);
  vec2 i  = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

const mat2 ROT = mat2(0.80, 0.60, -0.60, 0.80);

float fbm2(vec2 p) {
  float f = 0.64 * (snoise(p) * 0.5 + 0.5);
  p = ROT * p * 2.02 + vec2(13.1, 7.7);
  f += 0.36 * (snoise(p) * 0.5 + 0.5);
  return f;
}

float sdRR(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// Flowing multi-ribbon anime ki energy currents sweeping diagonally across the viewport
vec4 evalKiStreams(vec2 uv, float t, vec3 pri, vec3 sec, vec3 deep) {
  // Diagonal flow coordinate (bottom-left -> top-right, sweeping gently behind controls)
  vec2 p = vec2(uv.x * 1.45 - 0.22, uv.y * 1.15 - 0.08);
  float warpA = snoise(vec2(p.x * 1.35 - t * 0.16, p.y * 1.55 + t * 0.11));
  float warpB = fbm2(vec2(p.x * 2.4 - t * 0.28 + warpA * 0.45, p.y * 2.1 + t * 0.19));

  // Stream 1: Broad hero primary silk ribbon sweeping lower-left to upper-right
  float y1 = 0.72 - p.x * 0.46 + 0.13 * sin(p.x * 3.6 - t * 0.45) + (warpA * 0.09);
  float d1 = abs(p.y - y1);
  float w1 = 0.055 + 0.045 * warpB;
  float s1Body = exp(-pow(d1 / max(0.015, w1), 1.65));
  float s1Silk = pow(clamp(1.0 - abs(sin((p.y - y1) * 44.0 + warpB * 4.5 - t * 1.6)), 0.0, 1.0), 3.2) * s1Body;

  // Stream 2: Secondary accent ribbon weaving gracefully across mid-screen
  float y2 = 0.34 + p.x * 0.26 + 0.11 * cos(p.x * 4.2 + t * 0.38) - (warpA * 0.08);
  float d2 = abs(p.y - y2);
  float w2 = 0.044 + 0.036 * (1.0 - warpB);
  float s2Body = exp(-pow(d2 / max(0.015, w2), 1.75));
  float s2Silk = pow(clamp(1.0 - abs(sin((p.y - y2) * 52.0 - warpB * 3.8 + t * 1.9)), 0.0, 1.0), 3.5) * s2Body;

  // Stream 3: Lower sweeping luminous counter-ribbon near bottom cards
  float y3 = 0.88 - p.x * 0.20 + 0.08 * sin(p.x * 5.0 - t * 0.52 + 1.4) + (warpB - 0.5) * 0.09;
  float d3 = abs(p.y - y3);
  float w3 = 0.038 + 0.028 * warpB;
  float s3Body = exp(-pow(d3 / max(0.014, w3), 1.8));
  float s3Silk = pow(clamp(1.0 - abs(sin((p.y - y3) * 58.0 + warpA * 4.2 - t * 2.1)), 0.0, 1.0), 3.6) * s3Body;

  // Rich elemental silk color ramp (never flat noise, pure luminous silk)
  vec3 c1 = mix(deep, pri, smoothstep(0.10, 0.72, s1Body)) + sec * (s1Silk * 0.72) + uElHot * (s1Silk * s1Silk * 0.85);
  vec3 c2 = mix(pri, sec, smoothstep(0.15, 0.80, s2Body)) + uElHot * (s2Silk * 0.92);
  vec3 c3 = mix(sec, pri, 0.55) * (0.75 + 0.45 * warpB) + uElHot * (s3Silk * 0.80);

  vec3 col = c1 * (s1Body * 0.62 + s1Silk * 0.55)
           + c2 * (s2Body * 0.48 + s2Silk * 0.52)
           + c3 * (s3Body * 0.36 + s3Silk * 0.42);
  float density = clamp(s1Body * 0.62 + s2Body * 0.46 + s3Body * 0.34 + (s1Silk + s2Silk + s3Silk) * 0.45, 0.0, 1.0);
  return vec4(col, density);
}

void main() {
  vec2 px = vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float t = uTime;

  float soloAtten = mix(1.0, 0.45, uSolo);

  // Diagonal Elemental Shockwave Transition Curtain (0..1 sweep across viewport)
  bool waveActive = (uWaveU >= 0.0 && uWaveU <= 1.0);
  float diag = uv.x * 0.78 + uv.y * 0.42;
  float waveFront = -10.0;
  float waveDelta = -10.0;
  float waveEnv = 0.0;
  vec3 curPri = uElPri;
  vec3 curSec = uElSec;
  vec3 curDeep = uElDeep;

  if (waveActive) {
    float ripple = snoise(vec2(uv.y * 5.6 - uWaveU * 3.8, uv.x * 3.4 + t * 1.4)) * 0.032;
    waveFront = mix(-0.18, 1.38, uWaveU) + ripple;
    waveDelta = diag - waveFront; // < 0: behind slash (NEW element), > 0: ahead (PREV element)
    waveEnv = sin(clamp(uWaveU, 0.0, 1.0) * 3.14159265);
    float side = smoothstep(-0.025, 0.025, waveDelta);
    curPri = mix(uElPri, uPrevPri, side);
    curSec = mix(uElSec, uPrevSec, side);
    curDeep = mix(uElDeep, uPrevDeep, side);
  }

  vec4 stream = evalKiStreams(uv, t, curPri, curSec, curDeep);

  // Balanced ambient energy visibility (silky luminous currents on Midnight Dojo that never wash out captions;
  // ultra-clean pure pastel tinted ribbons on Warm Paper with ZERO grey muddiness!)
  float baseStrength = mix(0.18, 0.34, uDark) * soloAtten;
  vec3 paperTint = mix(curPri, curSec, 0.45);
  vec3 scRgb = uDark > 0.5 ? (stream.rgb * baseStrength) : (paperTint * 0.92);
  float scA = uDark > 0.5
    ? clamp(stream.a * 0.48 * soloAtten, 0.0, 0.72)
    : clamp(smoothstep(0.28, 0.92, stream.a) * 0.13 * soloAtten, 0.0, 0.15);
  vec3 bloomRgb = stream.rgb * max(0.0, stream.a - 0.42) * mix(0.08, 0.58, uDark) * soloAtten;

  // Blazing 3-Band Sakuga Diagonal Energy Shockwave Slash + Turbulent Elemental Plasma Wake!
  if (waveActive && waveEnv > 0.01) {
    float wakeN = fbm2(vec2(uv.x * 11.5 - uWaveU * 9.0, uv.y * 11.5 + t * 2.8));
    // Razor-thin hot blade core + vivid colored elemental plasma edge + silky trailing wake (never foggy white!)
    float leadCore = exp(-pow(waveDelta / 0.0042, 2.0)) * waveEnv;
    float midBlade = exp(-pow((waveDelta + 0.011) / 0.016, 2.0)) * waveEnv;
    float backDist = max(0.0, -waveDelta);
    float wakeBand = (1.0 - smoothstep(0.0, 0.13, backDist)) * (1.0 - smoothstep(-0.006, 0.010, waveDelta)) * (0.35 + 0.65 * wakeN) * waveEnv;
    float streakLine = pow(clamp(1.0 - abs(sin((uv.y - uv.x * 0.48) * 72.0 + wakeN * 4.5 - uWaveU * 20.0)), 0.0, 1.0), 4.5) * wakeBand;

    vec3 slashCol = mix(uElSec, uElHot, 0.72) * (leadCore * mix(1.05, 1.55, uDark))
                  + mix(uElPri, uElSec, 0.55) * (midBlade * mix(0.85, 1.45, uDark))
                  + mix(uElDeep, uElPri, wakeN) * ((wakeBand * 0.62 + streakLine * 0.95) * mix(0.55, 1.15, uDark));
    float slashA = clamp(leadCore * 0.94 + midBlade * 0.76 + wakeBand * 0.44 + streakLine * 0.48, 0.0, 0.92);

    scRgb = mix(scRgb, slashCol, clamp(slashA * mix(0.52, 0.88, uDark), 0.0, 0.90)) + uElHot * (leadCore * mix(0.20, 0.45, uDark));
    scA = max(scA, slashA * mix(0.42, 0.90, uDark));
    bloomRgb += (mix(uElSec, uElHot, 0.45) * (leadCore * 1.05) + mix(uElPri, uElSec, 0.45) * (midBlade * 1.15 + wakeBand * 0.48 + streakLine * 0.72)) * mix(0.28, 0.95, uDark);
  }

  // --- DOM-SYNCED PRISMATIC OBSIDIAN GLASS BEVEL REFRACTION ---
  // For every visible Obsidian Glass pill, compute smooth rounded-box SDF bevel normal
  // and refract the underlying WebGL2 ki stream prismatically (R/G/B dispersion!) along the bevel!
  for (int i = 0; i < 16; i++) {
    if (i >= uPillCount) break;
    vec4 box = uPills[i];
    vec4 meta = uPillMeta[i];
    vec2 rel = px - box.xy;
    float d = sdRR(rel, box.zw, meta.x);

    // Quick reject far outside pill influence halo
    if (d > 38.0) continue;

    // Bevel band right along the glass perimeter (-7px inside to +4px outside)
    float bevelMask = exp(-pow((d + 1.2) / 4.2, 2.0));
    // Soft exterior Fresnel spill aura hugging the pill
    float outerAura = (1.0 - smoothstep(0.0, 32.0, max(0.0, d))) * smoothstep(-2.0, 2.0, d);

    if (bevelMask > 0.015 || outerAura > 0.015) {
      // Analytic rounded-box outward normal for prismatic refraction
      vec2 q = abs(rel) - box.zw + meta.x;
      vec2 g = (q.x > 0.0 || q.y > 0.0)
        ? normalize(max(q, 0.0) + 1e-5) * sign(rel)
        : (q.x > q.y ? vec2(sign(rel.x), 0.0) : vec2(0.0, sign(rel.y)));

      // Prismatic RGB chromatic dispersion sampling the live ki streams through the glass bevel!
      vec2 offR = g * (0.012);
      vec2 offG = g * (0.004);
      vec2 offB = g * (-0.010);
      float sR = evalKiStreams(uv + offR, t, curPri, curSec, curDeep).r;
      float sG = evalKiStreams(uv + offG, t, curPri, curSec, curDeep).g;
      float sB = evalKiStreams(uv + offB, t, curPri, curSec, curDeep).b;
      vec3 refrCol = vec3(sR, sG, sB) * 1.45;

      // Extra incandescent bezel ignition right as the diagonal elemental wave hits this pill!
      float waveHit = waveActive ? exp(-pow(waveDelta / 0.065, 2.0)) * waveEnv : 0.0;

      // Top-edge specular glass glint + chromatic Fresnel corner highlight
      float topSpec = (1.0 - smoothstep(-0.85, 0.35, g.y)) * (0.55 + 0.45 * meta.y);
      vec3 fresCol = mix(curPri, curSec, 0.5 + 0.5 * g.x) * (0.65 + 0.55 * meta.y + waveHit * 1.1)
                   + refrCol * (0.75 + 0.5 * uDark)
                   + uElHot * (topSpec * 0.42 + waveHit * 0.95);

      float bAmt = bevelMask * mix(0.24, 0.92, uDark) * (0.65 + 0.55 * meta.y + waveHit * 0.85);
      float aAmt = outerAura * (0.14 + 0.34 * stream.a + 0.24 * meta.y + waveHit * 0.65) * mix(0.18, 0.65, uDark);

      scRgb += fresCol * bAmt + mix(curPri, curSec, 0.35) * aAmt;
      scA = clamp(scA + bAmt * 0.72 + aAmt * 0.55, 0.0, 0.96);

      // Selective HDR Bloom feeds ONLY the luminous glass rim refraction & active corner highlights!
      bloomRgb += fresCol * (bAmt * mix(0.18, 1.15, uDark)) + mix(curPri, curSec, 0.4) * (aAmt * mix(0.10, 0.68, uDark));
    }
  }

  // On Warm Paper, keep strictly non-muddy tinted color without dark premultiply halos
  outColor = vec4(scRgb, scA);
  outBloom = vec4(bloomRgb, clamp(max(bloomRgb.r, max(bloomRgb.g, bloomRgb.b)), 0.0, 1.0));
}`,Ft=`#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uOff;
out vec4 fragColor;
void main() {
  vec2 d = uTexel * uOff;
  vec4 c = texture(uTex, vUv) * 0.25;
  c += texture(uTex, vUv + vec2( d.x,  d.y)) * 0.1875;
  c += texture(uTex, vUv + vec2(-d.x,  d.y)) * 0.1875;
  c += texture(uTex, vUv + vec2( d.x, -d.y)) * 0.1875;
  c += texture(uTex, vUv + vec2(-d.x, -d.y)) * 0.1875;
  fragColor = c;
}`,Ot=`#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uB1;
uniform sampler2D uB2;
uniform sampler2D uB3;
uniform float uDark;
out vec4 fragColor;

vec3 aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec4 sc = texture(uScene, vUv);
  vec3 b1 = texture(uB1, vUv).rgb;
  vec3 b2 = texture(uB2, vUv).rgb;
  vec3 b3 = texture(uB3, vUv).rgb;
  vec3 bloom = b1 * 0.42 + b2 * 0.55 + b3 * 0.65;

  if (uDark > 0.5) {
    vec3 hdr = sc.rgb + bloom * 0.85;
    vec3 col = aces(hdr);
    float bLum = max(bloom.r, max(bloom.g, bloom.b));
    float a = clamp(max(sc.a, bLum * 0.78), 0.0, 1.0);
    fragColor = vec4(col * a, a);
  } else {
    // Warm Paper: ultra-clean tinted editorial silk (zero grey muddiness!)
    vec3 rgb = clamp(sc.rgb, 0.0, 1.0);
    float a = clamp(sc.a, 0.0, 0.22);
    fragColor = vec4(rgb * a, a);
  }
}`,qe=class{constructor(){if(this.cv=document.createElement("canvas"),this.cv.id="glass-field-gl",this.cv.setAttribute("aria-hidden","true"),Object.assign(this.cv.style,{position:"fixed",inset:"0",width:"100vw",height:"100vh",pointerEvents:"none",zIndex:"0"}),document.body.prepend(this.cv),this.gl=this.cv.getContext("webgl2",{alpha:!0,premultipliedAlpha:!0,antialias:!1,depth:!1,stencil:!1,powerPreference:"high-performance"}),this.ok=!1,!this.gl)return;let e=this.gl;this.halfFloat=!!e.getExtension("EXT_color_buffer_float"),this.internalFmt=this.halfFloat?e.RGBA16F:e.RGBA8,this.texType=this.halfFloat?e.HALF_FLOAT:e.UNSIGNED_BYTE;let t=(a,p)=>{let l=e.createShader(a);if(e.shaderSource(l,p),e.compileShader(l),!e.getShaderParameter(l,e.COMPILE_STATUS))throw new Error("GlassFieldGL shader error: "+e.getShaderInfoLog(l));return l},o=(a,p)=>{let l=e.createProgram();if(e.attachShader(l,t(e.VERTEX_SHADER,a)),e.attachShader(l,t(e.FRAGMENT_SHADER,p)),e.linkProgram(l),!e.getProgramParameter(l,e.LINK_STATUS))throw new Error("GlassFieldGL link error: "+e.getProgramInfoLog(l));return l};this.prScene=o($e,It),this.prKawase=o($e,Ft),this.prComp=o($e,Ot),this.vao=e.createVertexArray(),e.bindVertexArray(this.vao);let s=e.createBuffer();e.bindBuffer(e.ARRAY_BUFFER,s),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),e.STATIC_DRAW),e.enableVertexAttribArray(0),e.vertexAttribPointer(0,2,e.FLOAT,!1,0,0),e.bindVertexArray(null);let i=(a,p)=>{let l={};for(let c of p)l[c]=e.getUniformLocation(a,c);return l};this.uScene=i(this.prScene,["uRes","uTime","uDark","uSolo","uElPri","uElSec","uElDeep","uElHot","uWaveU","uPrevPri","uPrevSec","uPrevDeep","uPillCount"]),this.uScene.uPills=e.getUniformLocation(this.prScene,"uPills[0]"),this.uScene.uPillMeta=e.getUniformLocation(this.prScene,"uPillMeta[0]"),this.uKawase=i(this.prKawase,["uTex","uTexel","uOff"]),this.uComp=i(this.prComp,["uScene","uB1","uB2","uB3","uDark"]),this.dark=!1,this.solo=!1,this.stepped=!1,this.el={id:"arcane",pri:[.64,.22,1],sec:[.95,.34,1],deep:[.3,.06,.64],hot:[1,.94,1]},this.prevEl={pri:[...this.el.pri],sec:[...this.el.sec],deep:[...this.el.deep]},this.waveStart=-1,this.waveDur=580,this.waveFreeze=null,this.pillData=new Float32Array(16*4),this.pillMeta=new Float32Array(16*4),this.pillCount=0,this.pillNodes=[],this.rectsDirty=!0,this.w=0,this.h=0,this.cssW=1,this.cssH=1,this.targets=null,this.t0=performance.now(),this.ok=!0,this._bindEvents(),this._resize(),this._start()}_bindEvents(){let e=()=>{this.rectsDirty=!0};window.addEventListener("scroll",e,{passive:!0}),window.addEventListener("resize",()=>{this._resize(),this.rectsDirty=!0},{passive:!0})}trackPills(e){this.pillNodes=[...e].filter(Boolean),this.rectsDirty=!0}setElement(e,{wave:t=!1}={}){e&&(t&&this.el&&e.id!==this.el.id&&(this.prevEl={pri:[...this.el.pri],sec:[...this.el.sec],deep:[...this.el.deep]},this.waveStart=performance.now(),this.waveFreeze=null,this.rectsDirty=!0),this.el=e)}triggerWave(e=null,t=null){e&&(this.prevEl={pri:[...e.pri],sec:[...e.sec],deep:[...e.deep]}),this.waveFreeze=typeof t=="number"?t:null,this.waveStart=performance.now(),this.rectsDirty=!0}setTheme(e){this.dark=!!e}setSolo(e){this.solo=!!e}_makeTex(e,t){let o=this.gl,s=o.createTexture();return o.bindTexture(o.TEXTURE_2D,s),o.texImage2D(o.TEXTURE_2D,0,this.internalFmt,e,t,0,o.RGBA,this.texType,null),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_MIN_FILTER,o.LINEAR),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_MAG_FILTER,o.LINEAR),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_S,o.CLAMP_TO_EDGE),o.texParameteri(o.TEXTURE_2D,o.TEXTURE_WRAP_T,o.CLAMP_TO_EDGE),s}_makeFbo(e){let t=this.gl,o=t.createFramebuffer();t.bindFramebuffer(t.FRAMEBUFFER,o);let s=[];return e.forEach((i,a)=>{t.framebufferTexture2D(t.FRAMEBUFFER,t.COLOR_ATTACHMENT0+a,t.TEXTURE_2D,i,0),s.push(t.COLOR_ATTACHMENT0+a)}),t.drawBuffers(s),t.bindFramebuffer(t.FRAMEBUFFER,null),o}_destroyTargets(){if(!this.targets)return;let e=this.gl;for(let t of Object.keys(this.targets)){let o=this.targets[t];o.fbo&&e.deleteFramebuffer(o.fbo),o.tex&&e.deleteTexture(o.tex),o.tex2&&e.deleteTexture(o.tex2)}this.targets=null}_resize(){if(!this.ok)return;this.cssW=Math.max(1,window.innerWidth),this.cssH=Math.max(1,window.innerHeight);let e=Math.min(1,window.devicePixelRatio||1),t=Math.max(64,Math.round(this.cssW*e)),o=Math.max(64,Math.round(this.cssH*e));if(t===this.w&&o===this.h&&this.targets)return;this.w=t,this.h=o,this.cv.width=t,this.cv.height=o,this._destroyTargets();let s=this._makeTex(t,o),i=this._makeTex(t,o),a=Math.max(16,t>>1),p=Math.max(16,o>>1),l=Math.max(8,t>>2),c=Math.max(8,o>>2),S=Math.max(4,t>>3),R=Math.max(4,o>>3),r=this._makeTex(a,p),A=this._makeTex(l,c),b=this._makeTex(S,R);this.targets={scene:{fbo:this._makeFbo([s,i]),tex:s,tex2:i,w:t,h:o},b1:{fbo:this._makeFbo([r]),tex:r,w:a,h:p},b2:{fbo:this._makeFbo([A]),tex:A,w:l,h:c},b3:{fbo:this._makeFbo([b]),tex:b,w:S,h:R}}}_syncPills(){if(!this.rectsDirty)return;this.rectsDirty=!1;let e=0,t=this.cssH,o=this.cssW;for(let s=0;s<this.pillNodes.length&&e<16;s++){let i=this.pillNodes[s];if(!i||!i.isConnected)continue;let a=i.getBoundingClientRect();if(a.width<12||a.height<10||a.bottom<-40||a.top>t+40||a.right<-40||a.left>o+40)continue;let p=e*4;this.pillData[p]=a.left+a.width*.5,this.pillData[p+1]=a.top+a.height*.5,this.pillData[p+2]=a.width*.5,this.pillData[p+3]=a.height*.5;let l=Math.min(a.height*.5,Number(i.dataset.glassRad)||18),c=i.classList.contains("on")||i.classList.contains("lit")||i.classList.contains("checked")||i.classList.contains("charging")?1:.45;this.pillMeta[p]=l,this.pillMeta[p+1]=c,this.pillMeta[p+2]=1,this.pillMeta[p+3]=0,e++}this.pillCount=e}_kawasePass(e,t,o,s,i){let a=this.gl;a.bindFramebuffer(a.FRAMEBUFFER,t.fbo),a.viewport(0,0,t.w,t.h),a.useProgram(this.prKawase),a.activeTexture(a.TEXTURE0),a.bindTexture(a.TEXTURE_2D,e),a.uniform1i(this.uKawase.uTex,0),a.uniform2f(this.uKawase.uTexel,1/o,1/s),a.uniform1f(this.uKawase.uOff,i),a.drawArrays(a.TRIANGLES,0,3)}_render(e){if(!this.ok||!this.targets||document.hidden)return;this._syncPills();let t=this.gl,o=this.targets,s=(e-this.t0)*.001;this.stepped&&(s=Math.floor(s*12)/12),t.bindVertexArray(this.vao),t.disable(t.BLEND),t.bindFramebuffer(t.FRAMEBUFFER,o.scene.fbo),t.viewport(0,0,o.scene.w,o.scene.h),t.useProgram(this.prScene);let i=this.uScene;t.uniform2f(i.uRes,this.cssW,this.cssH),t.uniform1f(i.uTime,s),t.uniform1f(i.uDark,this.dark?1:0),t.uniform1f(i.uSolo,this.solo?1:0),t.uniform3fv(i.uElPri,this.el.pri),t.uniform3fv(i.uElSec,this.el.sec),t.uniform3fv(i.uElDeep,this.el.deep),t.uniform3fv(i.uElHot,this.el.hot);let a=-1;if(typeof this.waveFreeze=="number")a=this.waveFreeze;else if(this.waveStart>=0){let p=(e-this.waveStart)/this.waveDur;p>=1?this.waveStart=-1:p>=0&&(a=1-Math.pow(1-p,2.2))}t.uniform1f(i.uWaveU,a),t.uniform3fv(i.uPrevPri,this.prevEl.pri),t.uniform3fv(i.uPrevSec,this.prevEl.sec),t.uniform3fv(i.uPrevDeep,this.prevEl.deep),t.uniform1i(i.uPillCount,this.pillCount),t.uniform4fv(i.uPills,this.pillData),t.uniform4fv(i.uPillMeta,this.pillMeta),t.drawArrays(t.TRIANGLES,0,3),this._kawasePass(o.scene.tex2,o.b1,o.scene.w,o.scene.h,1.25),this._kawasePass(o.b1.tex,o.b2,o.b1.w,o.b1.h,1.75),this._kawasePass(o.b2.tex,o.b3,o.b2.w,o.b2.h,2.25),t.bindFramebuffer(t.FRAMEBUFFER,null),t.viewport(0,0,this.w,this.h),t.clearColor(0,0,0,0),t.clear(t.COLOR_BUFFER_BIT),t.useProgram(this.prComp),t.activeTexture(t.TEXTURE0),t.bindTexture(t.TEXTURE_2D,o.scene.tex),t.uniform1i(this.uComp.uScene,0),t.activeTexture(t.TEXTURE1),t.bindTexture(t.TEXTURE_2D,o.b1.tex),t.uniform1i(this.uComp.uB1,1),t.activeTexture(t.TEXTURE2),t.bindTexture(t.TEXTURE_2D,o.b2.tex),t.uniform1i(this.uComp.uB2,2),t.activeTexture(t.TEXTURE3),t.bindTexture(t.TEXTURE_2D,o.b3.tex),t.uniform1i(this.uComp.uB3,3),t.uniform1f(this.uComp.uDark,this.dark?1:0),t.drawArrays(t.TRIANGLES,0,3),t.bindVertexArray(null)}_start(){let e=0,t=o=>{o-e>450&&(this.rectsDirty=!0,e=o),this._render(o),requestAnimationFrame(t)};requestAnimationFrame(t)}};var Le={arcane:{id:"arcane",label:"Arcane",aura:"arcane",sfx:"arcane",pri:[.64,.22,1],sec:[.95,.34,1],deep:[.3,.06,.64],hot:[1,.94,1],ink:[.16,.05,.28],hex:{pri:"#a84dff",sec:"#f056ff",light:"#f0c4ff",deep:"#4c129e",darkInk:"#18082e",sparks:["#a84dff","#f056ff","#e4b6ff","#ffffff"],ring:"#f0c4ff",ringOut:"#9c2eff",boltMid:"#e8b6ff",boltOut:"#7e22ff",boltDark:"#d874ff",slash:"#a83dff",slashMid:"#f486ff",cubeRim:"#d874ff",crest0:"#f2c4ff",crest1:"#a83dff",crest2:"#5812b8"},crystal:{f0D:"#df8cff",f0L:"#cc66ff",f1D:"#9a36f0",f1L:"#8020d8",f2D:"#4c1288",f2L:"#3a0c6e",f3D:"#2d0a56",f3L:"#240748",f4D:"#6e20c4",f4L:"#5814a8",f5D:"#f8dcff",f5L:"#efc6ff",t0D:"#fff2ff",t0L:"#f7d8ff",t1D:"#b850ff",t1L:"#9c34f2",t2D:"#4c1494",t2L:"#400e7e",glow:"#d45cff",glint:"#e69cff",runeD:"rgba(238, 198, 255, 0.78)",runeL:"rgba(138, 52, 214, 0.62)",lineD:"rgba(212, 152, 255, 0.54)",lineL:"rgba(148, 62, 224, 0.46)",innerD:"rgba(196, 128, 255, 0.36)",innerL:"rgba(156, 76, 228, 0.34)",nodeD:"rgba(236, 196, 255, 0.70)",nodeL:"rgba(154, 62, 232, 0.60)"},zCleave:{g0:"#9c28ff",g1:"#f062ff",g2:"#6a12d8",glow:"#d454ff",ink:"#1a062c",whipD:"#f8d2ff",whipL:"#a838ff"}},thunder:{id:"thunder",label:"Thunder",aura:"volt",sfx:"cyan",pri:[.08,.9,.96],sec:[1,.76,.16],deep:[.05,.32,.56],hot:[1,.99,.88],ink:[.05,.18,.24],hex:{pri:"#24f0ff",sec:"#ffca2c",light:"#c2fcff",deep:"#0e4c86",darkInk:"#091826",sparks:["#24f0ff","#ffca2c","#98f8ff","#ffffff"],ring:"#b8fcff",ringOut:"#1698ff",boltMid:"#c4fbff",boltOut:"#1688ff",boltDark:"#38f2ff",slash:"#1698ff",slashMid:"#ffcf38",cubeRim:"#38f2ff",crest0:"#e2ffff",crest1:"#24dcff",crest2:"#0e58b8"},crystal:{f0D:"#9efcff",f0L:"#62e8ff",f1D:"#18a8f0",f1L:"#1084d8",f2D:"#0d4488",f2L:"#0a3670",f3D:"#07224d",f3L:"#051a3c",f4D:"#1c78c8",f4L:"#1462b0",f5D:"#fff6c4",f5L:"#ffe68c",t0D:"#ffffff",t0L:"#e6fcff",t1D:"#38dcff",t1L:"#18b4f0",t2D:"#0d4288",t2L:"#0a3674",glow:"#28f0ff",glint:"#9ef8ff",runeD:"rgba(196, 250, 255, 0.82)",runeL:"rgba(14, 124, 178, 0.68)",lineD:"rgba(92, 236, 255, 0.56)",lineL:"rgba(14, 148, 198, 0.48)",innerD:"rgba(255, 212, 92, 0.40)",innerL:"rgba(218, 148, 18, 0.38)",nodeD:"rgba(255, 224, 120, 0.78)",nodeL:"rgba(20, 148, 198, 0.65)"},zCleave:{g0:"#ff8c12",g1:"#ffd838",g2:"#ff5c10",glow:"#ffaa18",ink:"#1a0c04",whipD:"#fff6ba",whipL:"#ffae18"}},solar:{id:"solar",label:"Solar",aura:"solar",sfx:"solar",pri:[1,.22,.3],sec:[1,.72,.14],deep:[.48,.04,.14],hot:[1,.96,.84],ink:[.22,.04,.08],hex:{pri:"#ff3454",sec:"#ffbe2e",light:"#ffe0a8",deep:"#7a0c26",darkInk:"#240810",sparks:["#ff3454","#ffbe2e","#ff8c42","#ffffff"],ring:"#ffe0a8",ringOut:"#e8194a",boltMid:"#ffe294",boltOut:"#e8194a",boltDark:"#ff6438",slash:"#e8194a",slashMid:"#ffbe2e",cubeRim:"#ff7040",crest0:"#fff0b8",crest1:"#ff5a30",crest2:"#a80c30"},crystal:{f0D:"#ffcf70",f0L:"#ffb048",f1D:"#ff3856",f1L:"#e62044",f2D:"#8a0e2c",f2L:"#6e0a22",f3D:"#4a0618",f3L:"#3a0412",f4D:"#c81c40",f4L:"#a61432",f5D:"#fff0c2",f5L:"#ffe09a",t0D:"#fff6dc",t0L:"#ffedd0",t1D:"#ff5a3c",t1L:"#e83828",t2D:"#7a0a24",t2L:"#62081c",glow:"#ff4258",glint:"#ffd888",runeD:"rgba(255, 224, 174, 0.82)",runeL:"rgba(196, 32, 64, 0.66)",lineD:"rgba(255, 134, 112, 0.56)",lineL:"rgba(214, 42, 74, 0.48)",innerD:"rgba(255, 198, 78, 0.40)",innerL:"rgba(222, 128, 22, 0.36)",nodeD:"rgba(255, 218, 124, 0.78)",nodeL:"rgba(214, 42, 74, 0.64)"},zCleave:{g0:"#e8194a",g1:"#ffbe2e",g2:"#ff4a18",glow:"#ff5432",ink:"#22060c",whipD:"#ffe8a2",whipL:"#e82848"}}},yt=["arcane","thunder","solar"],kt="arcane",_t=new Set;function Tt(){return Le[kt]||Le.arcane}function je(I){let e=Le[I]?I:"arcane";kt=e;let t=Le[e];for(let o of _t)o(t,e);return t}var St={solar:{top:"#fffef2",mid:"#ffcf33",bot:"#ff2b55",stroke:"#171122",shadow:"#e5134d"},cyan:{top:"#ffffff",mid:"#78f2ff",bot:"#1e78ff",stroke:"#0c1830",shadow:"#1b85f0"},thunder:{top:"#ffffff",mid:"#ffdf5c",bot:"#18c8ff",stroke:"#0d162c",shadow:"#e89614"},spectral:{top:"#f4fffb",mid:"#3cf0b4",bot:"#7b4dff",stroke:"#151930",shadow:"#7b4dff"},arcane:{top:"#ffffff",mid:"#f08cff",bot:"#7822e8",stroke:"#160a2a",shadow:"#c434ff"},impact:{top:"#ffffff",mid:"#ffe478",bot:"#ff1f4a",stroke:"#110c1c",shadow:"#110c1c"},overdrive:{top:"#ffffff",mid:"#fff08a",bot:"#ff2442",stroke:"#120b1c",shadow:"#ff9618"}},Ht=0;function Rt(I,{x:e="50%",y:t="14%",palette:o="solar",size:s=30,tilt:i=-11,zIndex:a=20}={}){let p=St[o]||St.solar,l="sfx-g-"+ ++Ht,c=[...I],S=Math.max(130,c.length*s*1.12+56),R=s*2.2,r=document.createElement("div");r.className="sfx-pop",Object.assign(r.style,{position:"absolute",left:typeof e=="number"?e+"px":e,top:typeof t=="number"?t+"px":t,width:S+"px",height:R+"px",marginLeft:-S/2+"px",marginTop:-R/2+"px",pointerEvents:"none",zIndex:String(a),transformOrigin:"50% 60%"});let A=c.map((y,u)=>{let d="\u30A1\u30A3\u30A5\u30A7\u30A9\u30C3\u30E3\u30E5\u30E7\u30FB".includes(y),P=y==="!"||y==="\uFF01",n=(u%2===0?-2:2.2)+(d?3.2:0)-(P?2.5:0),f=d?s*.78:P?s*1.16:s*(1+(u===0?.14:0));return`<tspan dx="${(u===0?0:-s*.05).toFixed(1)}" dy="${n.toFixed(1)}" font-size="${f.toFixed(1)}">${y}</tspan>`}).join(""),b=S/2,h=R*.62,E=`font-family="'Noto Sans CJK JP Black', 'Noto Sans CJK JP', 'Noto Sans JP', 'Hiragino Kaku Gothic StdN', ui-sans-serif, system-ui, sans-serif" font-weight="900" font-style="italic" text-anchor="middle"`;return r.innerHTML=`<svg width="${S}" height="${R}" viewBox="0 0 ${S} ${R}" overflow="visible" aria-hidden="true">
    <defs>
      <linearGradient id="${l}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${p.top}"/>
        <stop offset="50%" stop-color="${p.mid}"/>
        <stop offset="100%" stop-color="${p.bot}"/>
      </linearGradient>
    </defs>
    <g transform="translate(${b}, ${h}) skewX(-12) rotate(${i})">
      <text x="5" y="6" ${E} fill="${p.shadow}" stroke="${p.stroke}" stroke-width="${(s*.26).toFixed(1)}" stroke-linejoin="round" paint-order="stroke fill" opacity="0.94">${A}</text>
      <text x="0" y="0" ${E} fill="url(#${l})" stroke="${p.stroke}" stroke-width="${(s*.22).toFixed(1)}" stroke-linejoin="round" paint-order="stroke fill">${A}</text>
    </g>
  </svg>`,r}function At(I,e,t={}){let{dur:o=780,scale:s=1}=t,i=Rt(e,t);I.appendChild(i);let a=i.animate([{opacity:0,transform:`scale(${.35*s}, ${1.55*s}) translateY(10px)`},{opacity:1,transform:`scale(${1.18*s}, ${.88*s}) translateY(-4px)`,offset:.14},{opacity:1,transform:`scale(${.98*s}, ${1.03*s}) translate(-2px, -2px)`,offset:.28},{opacity:1,transform:`scale(${1.02*s}, ${.99*s}) translate(2px, -4px)`,offset:.48},{opacity:1,transform:`scale(${1*s}) translateY(-6px)`,offset:.72},{opacity:0,transform:`scale(${1.12*s}, ${.86*s}) translateY(-16px)`}],{duration:o,easing:"cubic-bezier(0.16, 1, 0.3, 1)",fill:"forwards"});return a.onfinish=()=>i.remove(),i}function Et(I,e,t={}){let{tremble:o=2.2,scale:s=1}=t,i=Rt(e,{zIndex:14,...t});I.appendChild(i),i.animate([{opacity:0,transform:`scale(${.4*s}, ${1.5*s}) translateY(12px)`},{opacity:1,transform:`scale(${1.15*s}, ${.92*s}) translateY(-3px)`,offset:.55},{opacity:1,transform:`scale(${s}) translateY(0)`}],{duration:240,easing:"cubic-bezier(0.16, 1, 0.3, 1)",fill:"forwards"});let a=i.animate([{transform:`scale(${s}) translate(${-o}px, ${-o*.6}px)`},{transform:`scale(${s*1.04}) translate(${o}px, ${o*.5}px)`},{transform:`scale(${s*.99}) translate(${-o*.6}px, ${o*.7}px)`},{transform:`scale(${s*1.03}) translate(${o*.8}px, ${-o*.5}px)`}],{duration:190,iterations:1/0,delay:230,easing:"steps(2)"});return{el:i,remove(){a.cancel(),i.remove()}}}var Ut={lv1:"sounds/lv1-ignite.wav",lv2:"sounds/lv2-overclock.wav",lv3:"sounds/lv3-max.wav",lv3Alt:"sounds/lv3-max-alt.wav",aura:"sounds/aura-storm.wav",bolt1:"sounds/bolt-1.wav",bolt2:"sounds/bolt-2.wav",bolt3:"sounds/bolt-3.wav",flash:"sounds/flash-step.wav",beamDeadlock:"sounds/beam-deadlock.wav",beamSweep:"sounds/beam-sweep.wav",beamPush:"sounds/beam-push.wav",beamBreak:"sounds/beam-break.wav",beamBreakAlt:"sounds/beam-break-alt.wav",sealAwake:"sounds/seal-awake.wav",sealImplode:"sounds/seal-implode.wav",sealDetonate:"sounds/seal-detonate.wav",sealEmbers:"sounds/seal-embers.wav",toggleFlashStep:"sounds/toggle-flashstep.wav",toggleBoom:"sounds/toggle-boom.wav",toggleLock:"sounds/toggle-lock.wav",toggleOff:"sounds/toggle-off.wav",parryClang:"sounds/parry-clang.wav",parryCrush:"sounds/parry-crush.wav",parryChain:"sounds/parry-chain.wav",dropHover:"sounds/drop-hover.wav",dropImpact:"sounds/drop-impact.wav",dropVerify:"sounds/drop-verify.wav"},Ze=class{constructor(){this.ctx=null,this.muted=!1,this.noiseBuf=null,this.onEvent=null,this.buffers=new Map,this._loading=!1,this._boltIdx=0}_emit(e,...t){this.onEvent&&this.onEvent(e,...t)}_loadSamples(e){if(!(this._loading||!e||typeof fetch!="function")){this._loading=!0;for(let[t,o]of Object.entries(Ut))fetch(new URL(o.replace(/^sounds\//,""),this.base||new URL("sounds/",document.baseURI))).then(s=>s.ok?s.arrayBuffer():null).then(s=>s?e.decodeAudioData(s):null).then(s=>{s&&this.buffers.set(t,s)}).catch(()=>{})}}_playSample(e,{vol:t=.72,rate:o=1}={}){let s=this.ensure();if(!s)return!1;let i=this.buffers.get(e);if(!i)return!1;let a=s.createBufferSource();a.buffer=i,a.playbackRate.value=o;let p=s.createGain();return p.gain.value=t,a.connect(p).connect(s.destination),a.start(s.currentTime),!0}ensure(){if(this.muted)return null;if(!this.ctx){let e=window.AudioContext||window.webkitAudioContext;if(!e)return null;this.ctx=new e,this._loadSamples(this.ctx)}if(this.ctx.state==="suspended"&&this.ctx.resume().catch(()=>{}),!this.noiseBuf&&this.ctx){let e=this.ctx.sampleRate,t=this.ctx.createBuffer(1,e*1.2,e),o=t.getChannelData(0);for(let s=0;s<o.length;s++)o[s]=Math.random()*2-1;this.noiseBuf=t}return this.ctx}unleash(){if(this._emit("unleash"),this._playSample("lv3Alt",{vol:.72,rate:1.04}))return;let e=this.ensure();if(!e)return;let t=e.currentTime,o=e.createOscillator(),s=e.createGain();o.type="sawtooth",o.frequency.setValueAtTime(175,t),o.frequency.exponentialRampToValueAtTime(34,t+.34),s.gain.setValueAtTime(.28,t),s.gain.exponentialRampToValueAtTime(.001,t+.38);let i=e.createBiquadFilter();i.type="lowpass",i.frequency.setValueAtTime(420,t),o.connect(i).connect(s).connect(e.destination),o.start(t),o.stop(t+.4);let a=e.createBufferSource();a.buffer=this.noiseBuf;let p=e.createBiquadFilter();p.type="bandpass",p.frequency.setValueAtTime(1800,t),p.frequency.exponentialRampToValueAtTime(280,t+.25);let l=e.createGain();l.gain.setValueAtTime(.24,t),l.gain.exponentialRampToValueAtTime(.001,t+.28),a.connect(p).connect(l).connect(e.destination),a.start(t),a.stop(t+.3)}crackle(e=1){this._emit("crackle",e);let t=["bolt1","bolt2","bolt3"],o=t[this._boltIdx++%t.length];if(this._playSample(o,{vol:.36,rate:.94+Math.random()*.14*e}))return;let s=this.ensure();if(!s)return;let i=s.currentTime,a=s.createBufferSource();a.buffer=this.noiseBuf;let p=s.createBiquadFilter();p.type="bandpass",p.frequency.setValueAtTime(2400*e,i),p.Q.value=3.2;let l=s.createGain();l.gain.setValueAtTime(.08,i),l.gain.exponentialRampToValueAtTime(.001,i+.065),a.connect(p).connect(l).connect(s.destination),a.start(i),a.stop(i+.07)}beamSweep(e=1){this._emit("beamSweep",e),!this._playSample("beamSweep",{vol:.44,rate:.92+e*.16})&&this.crackle(e)}beamPush(){this._emit("beamPush"),!this._playSample("beamPush",{vol:.78})&&this.levelUp(2)}beamBreak(){this._emit("beamBreak"),!this._playSample("beamBreak",{vol:.92})&&this.levelUp(3)}sealAwake(){this._emit("sealAwake"),!this._playSample("sealAwake",{vol:.72})&&this.levelUp(1)}sealImplode(){this._emit("sealImplode"),!this._playSample("sealImplode",{vol:.78})&&this.sealPulse(.75)}sealDetonate(){this._emit("sealDetonate"),!this._playSample("sealDetonate",{vol:.94})&&this.unleash()}toggleFlashStep(){this._emit("toggleFlashStep"),!this._playSample("toggleFlashStep",{vol:.78})&&this.flashStep(!0)}toggleBoom(){this._emit("toggleBoom"),!this._playSample("toggleBoom",{vol:.88})&&this.levelUp(2)}toggleOff(){this._emit("toggleOff"),!this._playSample("toggleOff",{vol:.72})&&this.flashStep(!1)}parryClang(){this._emit("parryClang"),!this._playSample("parryClang",{vol:.84})&&this.crackle(1.5)}parryCrush(){this._emit("parryCrush"),!this._playSample("parryCrush",{vol:.9})&&this.shatter()}parryChain(){this._emit("parryChain"),!this._playSample("parryChain",{vol:.94})&&this.levelUp(3)}dropHover(){this._emit("dropHover"),!this._playSample("dropHover",{vol:.78})&&this.sealImplode()}dropImpact(){this._emit("dropImpact"),!this._playSample("dropImpact",{vol:.95})&&this.unleash()}dropVerify(){this._emit("dropVerify"),!this._playSample("dropVerify",{vol:.86})&&this.parryClang()}levelUp(e){if(this._emit("levelUp",e),e===1&&this._playSample("lv1",{vol:.72})||e===2&&this._playSample("lv2",{vol:.8})||e===3&&this._playSample("lv3",{vol:.9}))return;let t=this.ensure();if(!t)return;let o=t.currentTime;(e===1?[523.25,659.25]:e===2?[659.25,880]:[587.33,880,1174.66,1760]).forEach((i,a)=>{let p=t.createOscillator(),l=t.createGain();p.type=e===3?"triangle":"sine",p.frequency.setValueAtTime(i,o+a*.035),e===3&&p.frequency.exponentialRampToValueAtTime(i*1.015,o+.45),l.gain.setValueAtTime(e===3?.12:.09,o+a*.035),l.gain.exponentialRampToValueAtTime(.001,o+(e===3?.55:.22)+a*.035),p.connect(l).connect(t.destination),p.start(o+a*.035),p.stop(o+.65)}),e===3&&this.unleash()}shatter(){let e=this.ensure();if(!e)return;let t=e.currentTime;[1920,2640,3380,4120].forEach((o,s)=>{let i=e.createOscillator(),a=e.createGain();i.type="sine",i.frequency.setValueAtTime(o,t+s*.018),i.frequency.exponentialRampToValueAtTime(o*.72,t+.18+s*.018),a.gain.setValueAtTime(.07,t+s*.018),a.gain.exponentialRampToValueAtTime(.001,t+.2+s*.018),i.connect(a).connect(e.destination),i.start(t+s*.018),i.stop(t+.24)}),this.slash(1.15)}puff(){let e=this.ensure();if(!e)return;let t=e.currentTime,o=e.createBufferSource();o.buffer=this.noiseBuf;let s=e.createBiquadFilter();s.type="lowpass",s.frequency.setValueAtTime(900,t),s.frequency.exponentialRampToValueAtTime(220,t+.22);let i=e.createGain();i.gain.setValueAtTime(.11,t),i.gain.exponentialRampToValueAtTime(.001,t+.24),o.connect(s).connect(i).connect(e.destination),o.start(t),o.stop(t+.25)}flashStep(e){if(this._emit("flashStep",e),this._playSample("flash",{vol:.72,rate:e?1.04:.92}))return;let t=this.ensure();if(!t)return;let o=t.currentTime,s=t.createOscillator(),i=t.createGain();s.type="sine",s.frequency.setValueAtTime(e?540:1280,o),s.frequency.exponentialRampToValueAtTime(e?1960:420,o+.085),i.gain.setValueAtTime(.13,o),i.gain.exponentialRampToValueAtTime(.001,o+.11),s.connect(i).connect(t.destination),s.start(o),s.stop(o+.12),this.crackle(1.4)}slash(e=1){let t=this.ensure();if(!t)return;let o=t.currentTime,s=t.createBufferSource();s.buffer=this.noiseBuf;let i=t.createBiquadFilter();i.type="bandpass",i.Q.value=2.4,i.frequency.setValueAtTime(3600*e,o),i.frequency.exponentialRampToValueAtTime(620*e,o+.14);let a=t.createGain();a.gain.setValueAtTime(.16,o),a.gain.exponentialRampToValueAtTime(.001,o+.16),s.connect(i).connect(a).connect(t.destination),s.start(o),s.stop(o+.18)}homing(){let e=this.ensure();if(!e)return;let t=e.currentTime,o=e.createOscillator(),s=e.createGain();o.type="triangle",o.frequency.setValueAtTime(920,t),o.frequency.exponentialRampToValueAtTime(1640,t+.24),s.gain.setValueAtTime(.08,t),s.gain.exponentialRampToValueAtTime(.001,t+.27),o.connect(s).connect(e.destination),o.start(t),o.stop(t+.28)}jab(){let e=this.ensure();if(!e)return;let t=e.currentTime,o=e.createOscillator(),s=e.createGain();o.type="triangle",o.frequency.setValueAtTime(480+Math.random()*240,t),o.frequency.exponentialRampToValueAtTime(160,t+.04),s.gain.setValueAtTime(.06,t),s.gain.exponentialRampToValueAtTime(.001,t+.045),o.connect(s).connect(e.destination),o.start(t),o.stop(t+.05)}sealPulse(e){let t=this.ensure();if(!t)return;let o=t.currentTime,s=t.createOscillator(),i=t.createGain();s.type="sine";let a=220+e*540;s.frequency.setValueAtTime(a,o),s.frequency.exponentialRampToValueAtTime(a*1.18,o+.09),i.gain.setValueAtTime(.06+e*.05,o),i.gain.exponentialRampToValueAtTime(.001,o+.11),s.connect(i).connect(t.destination),s.start(o),s.stop(o+.12)}cutIn(){let e=this.ensure();if(!e)return;let t=e.currentTime;[440,659.25,1108.73,1760].forEach((o,s)=>{let i=e.createOscillator(),a=e.createGain();i.type="sawtooth";let p=e.createBiquadFilter();p.type="lowpass",p.frequency.value=2600,i.frequency.setValueAtTime(o,t+s*.015),a.gain.setValueAtTime(.055,t+s*.015),a.gain.exponentialRampToValueAtTime(.001,t+.34),i.connect(p).connect(a).connect(e.destination),i.start(t+s*.015),i.stop(t+.36)})}elementShift(e="arcane"){this._emit("elementShift",e);let t=this.ensure();if(!t)return;let o=t.currentTime;if(e==="thunder"){let a=t.createOscillator(),p=t.createGain();a.type="sawtooth";let l=t.createBiquadFilter();l.type="bandpass",l.Q.value=3.2,l.frequency.setValueAtTime(2800,o),l.frequency.exponentialRampToValueAtTime(720,o+.14),a.frequency.setValueAtTime(2180,o),a.frequency.exponentialRampToValueAtTime(340,o+.09),a.frequency.exponentialRampToValueAtTime(1640,o+.22),p.gain.setValueAtTime(.14,o),p.gain.exponentialRampToValueAtTime(.001,o+.26),a.connect(l).connect(p).connect(t.destination),a.start(o),a.stop(o+.28),this.crackle(1.65),setTimeout(()=>this.crackle(1.25),70);return}if(e==="solar"){let a=t.createBufferSource();a.buffer=this.noiseBuf;let p=t.createBiquadFilter();p.type="bandpass",p.Q.value=1.6,p.frequency.setValueAtTime(340,o),p.frequency.exponentialRampToValueAtTime(2150,o+.14),p.frequency.exponentialRampToValueAtTime(520,o+.42);let l=t.createGain();l.gain.setValueAtTime(.001,o),l.gain.linearRampToValueAtTime(.22,o+.07),l.gain.exponentialRampToValueAtTime(.001,o+.44),a.connect(p).connect(l).connect(t.destination),a.start(o),a.stop(o+.46);let c=t.createOscillator(),S=t.createGain();c.type="sine",c.frequency.setValueAtTime(132,o),c.frequency.exponentialRampToValueAtTime(42,o+.3),S.gain.setValueAtTime(.26,o),S.gain.exponentialRampToValueAtTime(.001,o+.34),c.connect(S).connect(t.destination),c.start(o),c.stop(o+.36);return}[587.33,880,1318.51,1760].forEach((a,p)=>{let l=t.createOscillator(),c=t.createGain();l.type=p%2===0?"sine":"triangle",l.frequency.setValueAtTime(a*.996,o+p*.022),l.frequency.exponentialRampToValueAtTime(a*1.012,o+.36),c.gain.setValueAtTime(.001,o+p*.022),c.gain.linearRampToValueAtTime(.068-p*.01,o+p*.022+.035),c.gain.exponentialRampToValueAtTime(.001,o+.44),l.connect(c).connect(t.destination),l.start(o+p*.022),l.stop(o+.46)});let s=t.createOscillator(),i=t.createGain();s.type="sine",s.frequency.setValueAtTime(155,o),s.frequency.exponentialRampToValueAtTime(56,o+.32),i.gain.setValueAtTime(.18,o),i.gain.exponentialRampToValueAtTime(.001,o+.36),s.connect(i).connect(t.destination),s.start(o),s.stop(o+.38)}comboTick(e=1){let t=this.ensure();if(!t)return;let o=t.currentTime,s=[0,2,4,7,9,12,14,16,19,21,24],i=s[Math.min(s.length-1,Math.max(0,(e-1)%s.length))],a=e>11?1.25:1,p=440*Math.pow(2,i/12)*a,l=t.createOscillator(),c=t.createGain();if(l.type="triangle",l.frequency.setValueAtTime(p,o),l.frequency.exponentialRampToValueAtTime(p*1.12,o+.055),c.gain.setValueAtTime(.075,o),c.gain.exponentialRampToValueAtTime(.001,o+.085),l.connect(c).connect(t.destination),l.start(o),l.stop(o+.095),e>0&&e%5===0){let S=t.createOscillator(),R=t.createGain();S.type="sine",S.frequency.setValueAtTime(p*2,o),R.gain.setValueAtTime(.055,o),R.gain.exponentialRampToValueAtTime(.001,o+.16),S.connect(R).connect(t.destination),S.start(o),S.stop(o+.18)}}},ke=new Ze;var Je=`/* Aura Clash UI: the stylesheet every control's shadow root adopts.
   Made once from the original showcase page. .ac-body stands in for the page's <body>, so
   ".ac-body.dark" is Midnight theme and ".ac-body[data-el=thunder]" is the Thunder element. */
:host { display: block; position: relative; }
:host([hidden]) { display: none; }
.ac-body {
  font: 15px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans JP", sans-serif;
  color: var(--ink);
  -webkit-font-smoothing: antialiased;
}
.ac-body *, .ac-body *::before, .ac-body *::after { box-sizing: border-box; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.ac-body {
    --bg: #f6f1e7;
    --bg-grid: rgba(23, 18, 31, 0.035);
    --surface: #ffffff;
    --surface-sub: #efe8da;
    --ink: #17121f;
    --muted: #686074;
    --line: rgba(23, 18, 31, 0.14);
    --crimson: #e8194a;
    --gold: #ffbe2e;
    --gold-hi: #ffe98a;
    --cyan: #1fc8f0;
    --violet: #7b4dff;
    --emerald: #14d898;
    --pill-bg: #171c36;
    --shadow-ink: #17121f;
  }

  .ac-body.dark {
    --bg: #0b0d17;
    --bg-grid: rgba(145, 165, 255, 0.04);
    --surface: #15192b;
    --surface-sub: #101322;
    --ink: #f4f2fc;
    --muted: #9894b2;
    --line: rgba(255, 255, 255, 0.12);
    --pill-bg: #0d1020;
    --shadow-ink: #05060c;
  }

  * { box-sizing: border-box; }

  /* Header */

  /* Main showcase grid */

  .cell {
    position: relative;
    padding: 18px 0 16px;
    min-height: 340px;
    display: flex;
    flex-direction: column;
  }
  .cell.hot { z-index: 6; }
  .cell-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
  }
  .cell h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 800;
    color: var(--ink);
  }
  .cell .move-tag {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--muted);
    letter-spacing: 0.02em;
  }
  .stage {
    position: relative;
    flex: 1;
    display: grid;
    place-items: center;
    min-height: 245px;
  }
  .line {
    margin: 4px 0 0;
    min-height: 2.85em;
    line-height: 1.4;
    font-size: 13.5px;
    color: var(--muted);
    text-align: center;
  }

  /* =====================================================================
     01 \xB7 PRIMARY BUTTON (UNLEASH \u2014 FINISHING IMPACT FLASH)
     ===================================================================== */
  .unleash {
    position: relative;
    z-index: 3;
    font: inherit;
    font-size: 22px;
    font-weight: 900;
    font-style: italic;
    letter-spacing: 0.03em;
    color: #fff;
    background: linear-gradient(180deg, #ff335f 0%, #e5134d 58%, #bd0b3d 100%);
    border: 3px solid var(--shadow-ink);
    border-radius: 14px;
    padding: 14px 40px;
    box-shadow: 0 6px 0 var(--shadow-ink), inset 0 3px 0 rgba(255, 255, 255, 0.34), inset 0 -5px 0 rgba(0, 0, 0, 0.2);
    cursor: pointer;
    overflow: hidden;
    user-select: none;
    transition: transform 95ms cubic-bezier(.2, 1.6, .4, 1), box-shadow 95ms ease;
  }
  .unleash::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(112deg, transparent 20%, rgba(255,255,255,0.45) 48%, transparent 70%);
    transform: translateX(-130%);
    pointer-events: none;
  }
  .unleash.sheen::after {
    animation: btn-sheen 420ms ease-out forwards;
  }
  @keyframes btn-sheen {
    from { transform: translateX(-120%); }
    to   { transform: translateX(130%); }
  }
  .unleash.down {
    transform: translateY(5px) scale(1.06, 0.91);
    box-shadow: 0 1px 0 var(--shadow-ink), inset 0 -4px 0 rgba(0, 0, 0, 0.25);
  }
  .unleash.rebound {
    transform: translateY(-3px) scale(0.97, 1.05);
  }
  .unleash:focus-visible { outline: 3px solid var(--cyan); outline-offset: 5px; }

  /* =====================================================================
     02 \xB7 SLIDER (CONCEPT A \xB7 ESCALATING DUAL ENERGY BEAM CLASH)
     ===================================================================== */
  .clash-wrap {
    position: relative;
    width: min(440px, 88vw);
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .clash {
    position: relative;
    width: 100%;
    height: 196px;
    user-select: none;
  }
  .clash .rail {
    position: absolute;
    left: 16px;
    right: 16px;
    top: 98px;
    height: 28px;
    border: 3px solid var(--shadow-ink);
    border-radius: 999px;
    background: var(--pill-bg);
    box-shadow: 0 4.5px 0 var(--shadow-ink);
    z-index: 3;
    transition: box-shadow 160ms ease, border-color 160ms ease;
  }
  .ac-body.dark .clash .rail {
    border-color: rgba(255, 255, 255, 0.28);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.7);
  }
  .clash.ovp-cyan .rail {
    border-color: #78f2ff;
    box-shadow: 0 0 0 2.5px var(--shadow-ink), 0 4.5px 0 var(--shadow-ink), 0 0 26px rgba(40, 224, 255, 0.72);
    animation: clash-hum 0.10s steps(2) infinite;
  }
  .clash.ovp-red .rail {
    border-color: #ffe588;
    box-shadow: 0 0 0 2.5px var(--shadow-ink), 0 4.5px 0 var(--shadow-ink), 0 0 26px rgba(255, 148, 24, 0.75);
    animation: clash-hum 0.10s steps(2) infinite;
  }
  .clash.brk-cyan .rail {
    border-color: #ffffff;
    box-shadow: 0 0 0 3px var(--shadow-ink), 0 5px 0 var(--shadow-ink), 0 0 38px rgba(56, 228, 255, 0.96), 0 0 72px rgba(255, 200, 46, 0.65);
    animation: clash-hum-max 0.065s steps(2) infinite;
  }
  .clash.brk-red .rail {
    border-color: #ffffff;
    box-shadow: 0 0 0 3px var(--shadow-ink), 0 5px 0 var(--shadow-ink), 0 0 38px rgba(255, 190, 46, 0.96), 0 0 72px rgba(232, 25, 74, 0.75);
    animation: clash-hum-max 0.065s steps(2) infinite;
  }
  @keyframes clash-hum {
    0%   { transform: translate(-0.8px, -0.5px); }
    50%  { transform: translate(0.9px, 0.5px); }
    100% { transform: translate(-0.4px, 0.6px); }
  }
  @keyframes clash-hum-max {
    0%   { transform: translate(-1.9px, -1.1px) scale(1.005, 0.995); }
    50%  { transform: translate(1.9px, 1.1px) scale(0.995, 1.006); }
    100% { transform: translate(-1.0px, 1.2px) scale(1.004, 0.996); }
  }
  .clash .thumb {
    position: absolute;
    top: 89px;
    left: 50%;
    width: 15px;
    height: 46px;
    margin-left: -7.5px;
    border-radius: 8px;
    background: linear-gradient(180deg, #323c6e 0%, #171c36 55%, #0c1022 100%);
    border: 3px solid var(--shadow-ink);
    box-shadow: 0 3px 0 var(--shadow-ink), inset 0 2px 0 rgba(255, 255, 255, 0.28);
    z-index: 6;
    pointer-events: none;
    transition: opacity 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
  }
  .ac-body.dark .clash .thumb {
    border-color: rgba(255, 255, 255, 0.45);
    box-shadow: 0 0 12px rgba(56, 228, 255, 0.45);
  }
  .clash.brk-cyan .thumb,
  .clash.brk-red .thumb {
    opacity: 0;
  }
  .clash .val {
    position: absolute;
    z-index: 16;
    top: 28px;
    font-family: "Noto Sans CJK JP Black", "Noto Sans CJK JP", ui-sans-serif, system-ui, sans-serif;
    font-weight: 900;
    font-style: italic;
    font-size: 16px;
    letter-spacing: 0.02em;
    background: var(--surface);
    color: var(--ink);
    border: 2.5px solid var(--shadow-ink);
    border-radius: 9px;
    padding: 2px 10px;
    transform: translateX(-50%) skewX(-10deg);
    box-shadow: 3px 3px 0 var(--cyan);
    pointer-events: none;
    white-space: nowrap;
    transition: box-shadow 120ms ease, background-color 140ms ease, color 140ms ease, font-size 140ms ease;
  }
  .clash .val.red-lead { box-shadow: 3px 3px 0 var(--crimson); }
  .clash.brk-cyan .val,
  .clash.brk-red .val {
    font-size: 20px;
    background: #17121f;
    color: #fff6b8;
    border-color: #ffffff;
    box-shadow: 3px 3px 0 var(--crimson), 0 0 22px rgba(255, 200, 46, 0.9);
  }
  .clash.brk-cyan .val {
    box-shadow: 3px 3px 0 #24dcff, 0 0 24px rgba(56, 228, 255, 0.95);
  }
  .clash input[type="range"] {
    position: absolute;
    left: 6px;
    right: 6px;
    top: 72px;
    height: 78px;
    width: calc(100% - 12px);
    margin: 0;
    opacity: 0;
    cursor: ew-resize;
    touch-action: pan-y;
    z-index: 14;
  }
  .clash:focus-within .rail { outline: 3px solid var(--cyan); outline-offset: 5px; }
  .clash-chips {
    position: relative;
    display: flex;
    gap: 6px;
    margin-top: 2px;
    z-index: 12;
  }

  /* =====================================================================
     03 \xB7 LOADING BAR (SUPER METER \xB7 LV.0 \u2192 LV.3)
     ===================================================================== */
  .meter-wrap {
    position: relative;
    width: min(440px, 88vw);
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .meter {
    position: relative;
    width: 100%;
    height: 220px;
    cursor: pointer;
    user-select: none;
  }
  .meter:focus-visible { outline: 3px solid var(--cyan); outline-offset: 6px; border-radius: 12px; }
  .meter .lv {
    position: absolute;
    left: 6px;
    top: 74px;
    font-family: "Noto Sans CJK JP Black", "Noto Sans CJK JP", "Noto Sans JP", ui-sans-serif, system-ui, sans-serif;
    font-weight: 900;
    font-style: italic;
    font-size: 21px;
    letter-spacing: 0.03em;
    z-index: 11;
    transform-origin: left center;
    paint-order: stroke fill;
    -webkit-text-stroke: 4px var(--bg);
    transition: transform 140ms cubic-bezier(.2, 1.7, .4, 1), color 140ms;
  }
  .meter.l1 .lv {
    font-size: 22px;
    color: #fff2b2;
    -webkit-text-stroke: 4.5px #17121f;
    text-shadow: 2px 2px 0 #d95d00;
  }
  .meter.l2 .lv {
    font-size: 25px;
    color: #fff2a8;
    -webkit-text-stroke: 5px #17121f;
    text-shadow: 2.5px 2.5px 0 #e8194a, 0 0 16px rgba(255, 165, 24, 0.9);
    animation: lv2-pulse 0.32s ease-in-out infinite alternate;
  }
  @keyframes lv2-pulse {
    from { transform: scale(1.0) rotate(-2deg); }
    to   { transform: scale(1.07) rotate(-4.5deg); }
  }
  .meter.l3 .lv {
    font-size: 28px;
    color: #fff8cc;
    -webkit-text-stroke: 6px #17121f;
    text-shadow: 3px 3px 0 #e8194a, 0 0 24px rgba(255, 200, 60, 1), 0 0 44px rgba(56, 228, 255, 0.8);
    animation: lv3-pulse 0.19s ease-in-out infinite alternate;
  }
  @keyframes lv3-pulse {
    from { transform: scale(1.0) rotate(-3deg); }
    to   { transform: scale(1.13) rotate(-6deg); }
  }
  .meter .lv.pop { transform: scale(1.52) rotate(-8deg); }

  .meter .pill {
    position: absolute;
    left: 0;
    right: 0;
    top: 140px;
    height: 36px;
    border: 3px solid var(--shadow-ink);
    border-radius: 18px;
    background: var(--pill-bg);
    overflow: hidden;
    z-index: 3;
    box-shadow: 0 4.5px 0 var(--shadow-ink);
    transition: box-shadow 180ms ease, right 260ms cubic-bezier(.2, 1.2, .35, 1);
  }
  .meter.has-dragon .pill {
    right: 112px;
  }
  .chip.active {
    border-color: var(--crimson);
    color: var(--crimson);
    background: rgba(232, 25, 74, 0.08);
  }
  .ac-body.dark .chip.active {
    border-color: var(--gold);
    color: var(--gold);
    background: rgba(255, 190, 46, 0.12);
  }
  .ac-body.dark .meter .pill {
    border-color: rgba(255, 255, 255, 0.25);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.65);
  }
  .meter.l2 .pill {
    border-color: #ffe588;
    box-shadow:
      0 0 0 2.5px var(--shadow-ink),
      0 4.5px 0 var(--shadow-ink),
      0 0 24px rgba(255, 148, 24, 0.72),
      0 0 44px rgba(232, 25, 74, 0.38);
    animation: pill-hum-l2 0.11s steps(2) infinite;
  }
  @keyframes pill-hum-l2 {
    0%   { transform: translate(-0.9px, -0.5px); }
    50%  { transform: translate(0.9px, 0.5px); }
    100% { transform: translate(-0.4px, 0.6px); }
  }
  .meter.l3 .pill {
    border-color: #ffffff;
    box-shadow:
      0 0 0 3px var(--shadow-ink),
      0 5px 0 var(--shadow-ink),
      0 0 36px rgba(255, 200, 46, 0.98),
      0 0 68px rgba(232, 25, 74, 0.72),
      0 0 96px rgba(56, 228, 255, 0.45);
    animation: pill-hum 0.065s steps(2) infinite;
  }
  @keyframes pill-hum {
    0%   { transform: translate(-2.0px, -1.2px) scale(1.006, 0.994); }
    50%  { transform: translate(2.0px, 1.1px) scale(0.995, 1.008); }
    100% { transform: translate(-1.1px, 1.4px) scale(1.004, 0.996); }
  }

  .meter .fill {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 0%;
    border-right: 2.5px solid var(--shadow-ink);
    background:
      linear-gradient(108deg, transparent 0 38%, rgba(255, 255, 255, 0.65) 47%, rgba(255, 255, 255, 0) 56%) 0 0 / 160px 100% repeat-x,
      linear-gradient(180deg, #fff09e 0%, #ffc42c 44%, #f2880a 100%);
    box-shadow: inset 0 6px 0 rgba(255, 255, 230, 0.62), inset 0 -5px 0 rgba(205, 74, 0, 0.45);
    animation: meter-sheen 1.1s linear infinite;
  }
  @keyframes meter-sheen {
    from { background-position: 0 0, 0 0; }
    to   { background-position: 160px 0, 0 0; }
  }
  .meter.l2 .fill {
    background:
      linear-gradient(108deg, transparent 0 34%, rgba(255, 255, 255, 0.78) 46%, rgba(255, 255, 255, 0) 58%) 0 0 / 135px 100% repeat-x,
      linear-gradient(180deg, #fff7c2 0%, #ffd23a 42%, #ff7d14 100%);
  }
  .meter.l3 .fill {
    border-right: 0;
    background:
      linear-gradient(108deg, transparent 0 30%, rgba(255, 255, 255, 0.9) 45%, rgba(255, 255, 255, 0) 58%) 0 0 / 110px 100% repeat-x,
      linear-gradient(180deg, #ffffff 0%, #ffef8a 34%, #ffaa1e 76%, #ff4e26 100%);
    animation-duration: 0.65s;
  }
  .meter .seg {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2.5px;
    background: var(--shadow-ink);
    opacity: 0.6;
    z-index: 2;
  }
  .meter .num {
    position: absolute;
    top: 50%;
    transform: translate(-50%, -50%);
    font-size: 13px;
    font-weight: 900;
    font-style: italic;
    color: #eef0ff;
    mix-blend-mode: difference;
    z-index: 3;
    pointer-events: none;
  }
  .meter-chips {
    position: relative;
    display: flex;
    gap: 6px;
    margin-top: 2px;
    z-index: 12;
  }
  .chip {
    font: inherit;
    font-size: 11px;
    font-weight: 800;
    padding: 3px 9px;
    border-radius: 999px;
    border: 2px solid var(--line);
    background: var(--surface);
    color: var(--muted);
    cursor: pointer;
    transition: border-color 140ms, color 140ms, transform 90ms;
  }
  .chip:hover { border-color: var(--ink); color: var(--ink); transform: translateY(-1px); }

  /* =====================================================================
     04 \xB7 CHECKBOXES (CONCEPT F \xB7 PERFECT PARRY / GUARD CRUSH / 3x CHAIN)
     ===================================================================== */
  .parry-wrap {
    position: relative;
    width: min(372px, 86vw);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 34px 18px 18px;
  }
  .parry-list {
    position: relative;
    z-index: 4;
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 11px;
  }
  .parry-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 10px 16px 10px 12px;
    border-radius: 14px;
    background: linear-gradient(180deg, #1b243f 0%, #101628 100%);
    border: 2.5px solid #0b0e18;
    box-shadow: 0 4px 0 rgba(14, 10, 24, 0.85), inset 0 1px 0 rgba(160, 210, 255, 0.16);
    color: #eef5ff;
    cursor: pointer;
    user-select: none;
    transition: transform 130ms cubic-bezier(.2, 1.6, .4, 1), border-color 180ms, box-shadow 180ms;
  }
  .ac-body.dark .parry-row {
    background: linear-gradient(180deg, #19213c 0%, #0d1224 100%);
    border-color: rgba(118, 178, 255, 0.28);
    box-shadow: 0 8px 22px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(180, 232, 255, 0.18);
  }
  .parry-row:hover {
    border-color: #38e4ff;
    box-shadow: 0 4px 0 rgba(14, 10, 24, 0.85), 0 0 16px rgba(56, 228, 255, 0.35);
  }
  .parry-row.checked {
    border-color: #38e4ff;
    box-shadow: 0 4px 0 rgba(14, 10, 24, 0.85), 0 0 18px rgba(56, 228, 255, 0.32), inset 0 0 18px rgba(56, 228, 255, 0.12);
  }
  .parry-row.crushed.checked {
    border-color: #ffcf38;
    box-shadow: 0 4px 0 rgba(14, 10, 24, 0.85), 0 0 20px rgba(255, 207, 56, 0.38), inset 0 0 18px rgba(255, 190, 46, 0.14);
  }
  .parry-row.chained {
    border-color: #ffe278;
    box-shadow: 0 4px 0 rgba(14, 10, 24, 0.85), 0 0 24px rgba(56, 228, 255, 0.45), 0 0 12px rgba(255, 207, 56, 0.42);
  }
  .parry-row input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .parry-row .box {
    position: relative;
    z-index: 4;
    width: 30px;
    height: 30px;
    border-radius: 8px;
    border: 2.5px solid rgba(118, 220, 255, 0.62);
    background: #0b1020;
    box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.7);
    flex: none;
    transition: transform 130ms cubic-bezier(.2, 1.7, .4, 1), border-color 160ms, background-color 160ms, box-shadow 160ms;
  }
  .parry-row .box.on {
    background: #102438;
    border-color: #58ecff;
    box-shadow: 0 0 14px rgba(56, 228, 255, 0.65), inset 0 0 10px rgba(56, 228, 255, 0.25);
  }
  .parry-row.crushed .box.on {
    background: #221c14;
    border-color: #ffcf38;
    box-shadow: 0 0 16px rgba(255, 207, 56, 0.72), inset 0 0 10px rgba(255, 207, 56, 0.28);
  }
  .parry-row .box.punch { transform: scale(1.28) rotate(-5deg); }
  .parry-row input:focus-visible + .box { outline: 3px solid var(--cyan); outline-offset: 4px; }
  .parry-row .box svg {
    position: absolute;
    left: -7px;
    top: -12px;
    width: 44px;
    height: 44px;
    overflow: visible;
    pointer-events: none;
    filter: drop-shadow(0 0 6px rgba(56, 232, 255, 0.75));
  }
  .parry-row.crushed .box svg {
    left: -9px;
    top: -16px;
    width: 52px;
    height: 52px;
    filter: drop-shadow(0 0 8px rgba(255, 207, 56, 0.85)) drop-shadow(0 0 14px rgba(232, 25, 74, 0.55));
  }
  .parry-row .box path {
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-dasharray: 76;
    stroke-dashoffset: 76;
  }
  .parry-row .box .ink  { stroke: #0d0a16; stroke-width: 9.2; }
  .parry-row .box .hot  { stroke: #24dcff; stroke-width: 5.8; }
  .parry-row .box .core { stroke: #f2ffff; stroke-width: 2.2; }
  .parry-row.crushed .box .hot  { stroke: #ffbe2e; stroke-width: 6.4; }
  .parry-row.crushed .box .core { stroke: #fffde6; stroke-width: 2.6; }
  .parry-row .word {
    position: relative;
    z-index: 3;
    font-size: 16.5px;
    font-weight: 800;
    letter-spacing: -0.005em;
    color: #f3f7ff;
    white-space: nowrap;
  }
  .parry-row.checked .word {
    color: #ffffff;
    text-shadow: 0 0 10px rgba(88, 236, 255, 0.35);
  }
  .parry-tag {
    margin-left: auto;
    font-size: 10px;
    font-weight: 900;
    letter-spacing: 0.11em;
    text-transform: uppercase;
    padding: 3px 8px;
    border-radius: 999px;
    opacity: 0;
    transform: scale(0.75) translateX(6px);
    transition: opacity 140ms ease, transform 180ms cubic-bezier(.2, 1.8, .4, 1);
    pointer-events: none;
    white-space: nowrap;
  }
  .parry-tag.show { opacity: 1; transform: scale(1) translateX(0); }
  .parry-tag.t-parry {
    background: linear-gradient(135deg, #18d4ff, #2660ff);
    color: #ffffff;
    border: 1.5px solid #0b0e18;
    box-shadow: 0 0 12px rgba(36, 220, 255, 0.65);
  }
  .parry-tag.t-crush {
    background: linear-gradient(135deg, #ffbe2e, #e8194a);
    color: #ffffff;
    border: 1.5px solid #0b0e18;
    box-shadow: 0 0 14px rgba(255, 160, 32, 0.7);
  }
  .parry-tag.t-chain {
    background: linear-gradient(135deg, #ffe268, #24dcff);
    color: #0b0e18;
    border: 1.5px solid #0b0e18;
    box-shadow: 0 0 16px rgba(255, 224, 104, 0.78);
  }
  .all-clear-pill {
    position: absolute;
    top: -6px;
    right: 12px;
    z-index: 14;
    padding: 5px 13px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 900;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    background: linear-gradient(135deg, #fff4a8 0%, #ffbe2e 48%, #24dcff 100%);
    color: #0d0c18;
    border: 2.5px solid #0e0b18;
    box-shadow: 0 4px 18px rgba(255, 196, 46, 0.62), 0 0 18px rgba(36, 220, 255, 0.55);
    opacity: 0;
    transform: scale(0.6) rotate(-4deg);
    pointer-events: none;
    transition: opacity 180ms ease, transform 240ms cubic-bezier(.2, 1.85, .4, 1);
  }
  .all-clear-pill.show { opacity: 1; transform: scale(1) rotate(-3deg); }
  .parry-chips {
    position: relative;
    z-index: 8;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
    margin-top: 16px;
  }

  /* =====================================================================
     05 \xB7 TOGGLE SWITCH (CONCEPT E \xB7 FLASH-STEP & SONIC BOOM)
     ===================================================================== */
  .tp-wrap {
    position: relative;
    width: min(360px, 86vw);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 36px 24px 16px;
  }
  .tp-row {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 28px 54px;
  }
  .tp-cap {
    position: relative;
    z-index: 5;
    font-size: 12px;
    font-weight: 900;
    letter-spacing: 0.20em;
    text-transform: uppercase;
    color: var(--ink);
    opacity: 0.72;
    transition: color 180ms, opacity 180ms, text-shadow 180ms;
  }
  .ac-body.dark .tp-cap { color: #b8c6ea; }
  .tp-row.on .tp-cap {
    opacity: 0;
  }
  .tp-row.dashing .tp-cap {
    opacity: 0.85;
    transform: translateY(0);
    color: #1698d8;
  }
  .ac-body.dark .tp-row.dashing .tp-cap {
    color: #66f0ff;
    text-shadow: 0 0 12px rgba(56, 232, 255, 0.65);
  }
  .tp {
    position: relative;
    z-index: 4;
    width: 148px;
    height: 68px;
    border-radius: 999px;
    border: 2.5px solid #161d36;
    background: linear-gradient(180deg, #19213c 0%, #0d1224 100%);
    box-shadow: inset 0 2px 8px rgba(0, 0, 0, 0.72), inset 0 -1.5px 0 rgba(130, 185, 255, 0.16);
    cursor: pointer;
    padding: 0;
    transition: background 160ms ease, border-color 160ms ease, box-shadow 160ms ease;
  }
  .ac-body.dark .tp {
    border-color: rgba(140, 198, 255, 0.34);
    box-shadow: inset 0 2px 10px rgba(0, 0, 0, 0.85), inset 0 -1px 0 rgba(160, 220, 255, 0.22);
  }
  .tp[aria-checked="true"]:not(.dashing) {
    background: linear-gradient(100deg, #0ea5e9 0%, #2a48d8 48%, #7b35ff 100%);
    border-color: #54ecff;
    box-shadow:
      0 0 24px rgba(36, 220, 255, 0.65),
      0 0 44px rgba(126, 58, 255, 0.45),
      inset 0 2px 10px rgba(205, 250, 255, 0.48);
  }
  .tp:focus-visible { outline: 3px solid var(--cyan); outline-offset: 6px; }
  .tp-on-txt {
    position: absolute;
    left: 22px;
    top: 50%;
    transform: translateY(-50%) scale(0.8);
    font-size: 20px;
    font-weight: 900;
    letter-spacing: 0.08em;
    color: #ffffff;
    text-shadow: 0 0 12px rgba(255, 255, 255, 0.85), 0 0 22px rgba(56, 232, 255, 0.9);
    opacity: 0;
    pointer-events: none;
    transition: opacity 140ms ease, transform 200ms cubic-bezier(.2, 1.7, .4, 1);
  }
  .tp[aria-checked="true"]:not(.dashing) .tp-on-txt { opacity: 1; transform: translateY(-50%) scale(1); }
  .tp .k,
  .tp .ghost {
    position: absolute;
    top: 6px;
    width: 51px;
    height: 51px;
    border-radius: 50%;
    pointer-events: none;
  }
  .tp .k {
    left: 7px;
    z-index: 4;
    border: 2.5px solid #16182c;
    background: radial-gradient(circle at 38% 34%, #ffffff 0%, #f0f9ff 62%, #bfeaff 100%);
    box-shadow: 0 0 14px rgba(200, 245, 255, 0.7);
  }
  .tp[aria-checked="true"] .k {
    left: 84px;
    border-color: #e8fcff;
    box-shadow: 0 0 22px #ffffff, 0 0 36px rgba(56, 232, 255, 0.98);
  }
  .tp .ghost {
    display: none;
    z-index: 2;
    background: rgba(56, 232, 255, 0.55);
    border: 2.5px solid rgba(56, 232, 255, 0.85);
  }
  .tp-chips {
    position: relative;
    z-index: 8;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
    margin-top: 12px;
  }

  /* =====================================================================
     06 \xB7 TABS (TAG-IN ENERGY SLASH + STANCE KI AURA)
     ===================================================================== */
  .tabs-wrap {
    position: relative;
    padding: 46px 20px 12px;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .tabs {
    position: relative;
    z-index: 3;
    display: flex;
    border-bottom: 3px solid var(--shadow-ink);
  }
  .ac-body.dark .tabs { border-bottom-color: rgba(255, 255, 255, 0.28); }
  .tabs button {
    position: relative;
    z-index: 2;
    font: inherit;
    font-weight: 900;
    font-size: 16px;
    padding: 10px 22px;
    min-width: 108px;
    background: var(--surface);
    color: var(--muted);
    border: 3px solid var(--shadow-ink);
    border-bottom: 0;
    margin-right: -3px;
    border-radius: 11px 11px 0 0;
    cursor: pointer;
    transition: transform 150ms cubic-bezier(.2, 1.6, .4, 1), background-color 140ms, color 140ms;
  }
  .ac-body.dark .tabs button { border-color: rgba(255, 255, 255, 0.25); }
  .tabs button[aria-selected="true"] {
    z-index: 4;
    color: var(--ink);
    background: #fff8df;
    transform: translateY(-5px);
    box-shadow: inset 0 -4px 0 var(--gold);
  }
  .ac-body.dark .tabs button[aria-selected="true"] {
    background: #222842;
    color: #fff;
  }
  .tabs button[data-stance="volt"][aria-selected="true"] {
    box-shadow: inset 0 -4px 0 var(--cyan);
  }
  .tabs button[data-stance="void"][aria-selected="true"] {
    box-shadow: inset 0 -4px 0 var(--violet);
  }
  .tabs button:focus-visible { outline: 3px solid var(--cyan); outline-offset: 2px; }
  .tabpanel {
    margin-top: 14px;
    font-weight: 800;
    font-size: 14.5px;
    text-align: center;
    min-height: 1.4em;
  }

  /* =====================================================================
     07 \xB7 TEXT INPUT (KI AURA POWER CHARGE + LEVITATING PEBBLES)
     ===================================================================== */
  .ki {
    position: relative;
    width: min(350px, 84vw);
    padding: 44px 18px 22px;
  }
  .ki input {
    position: relative;
    z-index: 4;
    width: 100%;
    font: inherit;
    font-size: 17px;
    font-weight: 700;
    padding: 13px 16px;
    border: 3px solid var(--shadow-ink);
    border-radius: 12px;
    background: var(--surface);
    color: var(--ink);
    box-shadow: 0 4.5px 0 var(--shadow-ink);
    caret-color: var(--crimson);
    transition: border-color 160ms, box-shadow 160ms;
  }
  .ac-body.dark .ki input { border-color: rgba(255, 255, 255, 0.28); }
  .ki input:focus {
    outline: none;
    border-color: #d97800;
    box-shadow: 0 4.5px 0 var(--shadow-ink), 0 0 18px rgba(255, 190, 46, 0.42);
  }
  .ac-body.dark .ki input:focus {
    border-color: var(--gold);
    box-shadow: 0 0 22px rgba(255, 190, 46, 0.55);
  }
  .ki input::placeholder { color: var(--muted); opacity: 0.72; }

  /* =====================================================================
     08 \xB7 RADIO GROUP (HOMING KI-BOLT LOCK-ON)
     ===================================================================== */
  .radio-wrap {
    position: relative;
    width: min(320px, 84vw);
    padding: 20px 10px 20px 88px;
  }
  .radio {
    position: relative;
    z-index: 3;
    border: 0;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 15px;
  }
  .radio label {
    position: relative;
    display: flex;
    align-items: center;
    gap: 14px;
    font-size: 20px;
    font-weight: 900;
    cursor: pointer;
    user-select: none;
  }
  .radio input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .radio .dot {
    position: relative;
    z-index: 3;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: 3px solid var(--shadow-ink);
    background: var(--surface);
    box-shadow: 2.5px 2.5px 0 var(--shadow-ink);
    flex: none;
    transition: transform 140ms cubic-bezier(.2, 1.7, .4, 1);
  }
  .ac-body.dark .radio .dot { border-color: rgba(255, 255, 255, 0.34); }
  .radio .dot::after {
    content: "";
    position: absolute;
    inset: 4.5px;
    border-radius: 50%;
    background: var(--crimson);
    transform: scale(0);
    transition: transform 180ms cubic-bezier(.2, 1.8, .4, 1);
  }
  .radio label[data-el="Volt"] .dot::after { background: #1e7eff; }
  .radio label[data-el="Gale"] .dot::after { background: #12c48c; }
  .radio label.lit .dot::after { transform: scale(1); }
  .radio label.hit .dot { transform: scale(1.24); }
  .radio input:focus-visible + .dot { outline: 3px solid var(--cyan); outline-offset: 4px; }

  /* =====================================================================
     09 \xB7 HOLD TO CONFIRM (CONCEPT B \xB7 SELF-CONTAINED SINGULARITY HOLD)
     ===================================================================== */
  .seal-wrap {
    position: relative;
    width: min(440px, 88vw);
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .seal {
    position: relative;
    width: 100%;
    height: 316px;
    display: flex;
    align-items: center;
    justify-content: center;
    touch-action: none;
    user-select: none;
  }
  .seal-btn {
    position: relative;
    z-index: 5;
    width: 230px;
    height: 56px;
    border-radius: 999px;
    border: 3px solid var(--shadow-ink);
    background: linear-gradient(180deg, #2d3766 0%, #171c36 52%, #0c1022 100%);
    color: #ffffff;
    box-shadow:
      0 5px 0 var(--shadow-ink),
      inset 0 2px 0 rgba(210, 228, 255, 0.25),
      inset 0 -4px 8px rgba(0, 0, 0, 0.55);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin-top: -16px;
    overflow: hidden;
    transition: transform 110ms ease, box-shadow 160ms ease, border-color 160ms ease;
    -webkit-tap-highlight-color: transparent;
  }
  .ac-body.dark .seal-btn {
    border-color: rgba(185, 200, 255, 0.42);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.78), inset 0 2px 0 rgba(210, 228, 255, 0.24);
  }
  .seal-btn:focus-visible { outline: 3px solid var(--cyan); outline-offset: 6px; }
  .seal-btn .seal-fill {
    position: absolute;
    inset: 0;
    width: 0%;
    background: linear-gradient(90deg, rgba(255, 190, 46, 0.24) 0%, rgba(168, 85, 247, 0.36) 58%, rgba(56, 228, 255, 0.56) 94%, rgba(255, 255, 255, 0.85) 100%);
    box-shadow: 0 0 14px rgba(100, 232, 255, 0.55);
    pointer-events: none;
    z-index: 0;
    transition: opacity 260ms ease;
  }
  .seal-btn.done .seal-fill { opacity: 0; }
  .seal-btn .en {
    position: relative;
    z-index: 2;
    font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
    font-size: 16px;
    font-weight: 900;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    text-shadow: 0 2px 0 #090a16;
    white-space: nowrap;
  }
  .seal-btn.charging {
    border-color: #ffcf48;
    box-shadow: 0 3px 0 var(--shadow-ink), 0 0 22px rgba(255, 180, 46, 0.65);
  }
  .seal-btn.imploding {
    border-color: #78f2ff;
    box-shadow:
      0 0 0 2.5px var(--shadow-ink),
      0 3px 0 var(--shadow-ink),
      0 0 28px rgba(155, 86, 255, 0.85),
      0 0 48px rgba(56, 228, 255, 0.55);
  }
  .seal-btn.done {
    background: linear-gradient(180deg, #283058 0%, #151932 55%, #0c1022 100%);
    border-color: #58ecff;
    transform: translateY(-5px);
    box-shadow:
      0 5px 0 var(--shadow-ink),
      0 0 22px rgba(56, 228, 255, 0.45),
      inset 0 2px 0 rgba(160, 245, 255, 0.32);
  }
  .seal-btn.done .en {
    color: #d6fbff;
    text-shadow: 0 0 12px rgba(56, 228, 255, 0.65);
  }
  .seal-chips {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
    margin-top: -10px;
    z-index: 12;
  }

  /* =====================================================================
     10 \xB7 NOTIFICATION (SUPER CUT-IN & KATANA BISECT DISMISS)
     ===================================================================== */
  .nm-outer {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: min(440px, 88vw);
  }
  .nm {
    position: relative;
    width: 100%;
    height: 268px;
    border: 3px solid var(--shadow-ink);
    border-radius: 18px;
    background: var(--surface-sub);
    overflow: hidden;
    box-shadow: inset 0 2px 10px rgba(0,0,0,0.06);
  }
  .ac-body.dark .nm {
    border-color: rgba(255, 255, 255, 0.22);
    background: #0f1221;
  }
  .nm .dim {
    position: absolute;
    inset: 0;
    background: #0c0f22;
    opacity: 0;
    pointer-events: none;
    z-index: 3;
  }
  /* Slanted Super Cut-In Strip (pure crisp CSS + SVG vector art) */
  .nm .cutin {
    position: absolute;
    left: -18%;
    right: -18%;
    top: 34%;
    height: 76px;
    background: linear-gradient(90deg, #0b0e20 0%, #1d1545 45%, #e8194a 85%, #ffbe2e 100%);
    border-top: 3px solid #fff;
    border-bottom: 3px solid #34d8ff;
    transform: rotate(-7deg) translateX(-115%);
    opacity: 0;
    z-index: 5;
    pointer-events: none;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    box-shadow: 0 0 28px rgba(232, 25, 74, 0.65);
  }
  .nm .cutin svg {
    width: 100%;
    height: 100%;
  }

  .nm .toast-slot {
    position: absolute;
    left: 18px;
    right: 18px;
    top: 66px;
    z-index: 7;
  }
  .nm .toast {
    position: relative;
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 13px 42px 13px 14px;
    background: linear-gradient(180deg, #1f2547 0%, #141831 100%);
    color: #fff;
    border: 3px solid #090b18;
    border-radius: 14px;
    box-shadow: 0 0 0 2px var(--crimson), 0 6px 0 #090b18;
    opacity: 0;
    pointer-events: none;
  }
  .nm .toast.up { pointer-events: auto; }
  .nm .toast .ico {
    flex: none;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: linear-gradient(180deg, #ff3860, #cf1042);
    border: 2.5px solid #090b18;
    display: grid;
    place-items: center;
    font-weight: 900;
    font-size: 18px;
    box-shadow: 0 0 12px rgba(232, 25, 74, 0.6);
  }
  .nm .toast b {
    display: block;
    font-size: 16px;
    font-style: italic;
    font-weight: 900;
    letter-spacing: 0.04em;
    transform: skewX(-8deg);
    text-shadow: 2px 2px 0 var(--crimson);
  }
  .nm .toast .msg {
    display: block;
    font-size: 13.5px;
    color: #d7dcf5;
  }
  .nm .toast .x {
    position: absolute;
    right: 8px;
    top: 8px;
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.08);
    color: #fff;
    font-size: 19px;
    font-weight: 800;
    cursor: pointer;
    transition: background-color 120ms, transform 120ms;
  }
  .nm .toast .x:hover { background: var(--crimson); transform: scale(1.08); }
  .nm .toast .x:focus-visible { outline: 3px solid var(--cyan); outline-offset: 2px; }

  .nm .half {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 8;
  }
  .nm-send {
    margin-top: 14px;
    font: inherit;
    font-weight: 900;
    font-size: 14px;
    padding: 9px 18px;
    border: 3px solid var(--shadow-ink);
    border-radius: 11px;
    background: var(--surface);
    color: var(--ink);
    box-shadow: 0 3.5px 0 var(--shadow-ink);
    cursor: pointer;
    transition: transform 90ms, box-shadow 90ms;
  }
  .ac-body.dark .nm-send { border-color: rgba(255, 255, 255, 0.3); }
  .nm-send:hover { transform: translateY(-1px); box-shadow: 0 4.5px 0 var(--shadow-ink); }
  .nm-send:active { transform: translateY(2px); box-shadow: 0 1px 0 var(--shadow-ink); }
  .nm-send:focus-visible { outline: 3px solid var(--cyan); outline-offset: 3px; }

  /* Solo inspection mode (?only=meter etc.) */

  /* Studio X-video showcase stage (?only=meter&x=1) \u2014 clean 16:9 hero framing */

  /* =====================================================================
     11 \xB7 METEOR FILE DROPZONE (CONCEPT G \xB7 INK FLAME HOVER, CEL SMOKE & PILLAR)
     ===================================================================== */
  .drop-wrap {
    position: relative;
    width: min(400px, 88vw);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 58px 20px 18px;
  }
  .drop-stage {
    position: relative;
    width: 260px;
    height: 172px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .drop-zone {
    position: relative;
    z-index: 4;
    width: 242px;
    height: 152px;
    border-radius: 18px;
    background: linear-gradient(155deg, #1b223d 0%, #0e1326 100%);
    border: 2.5px solid #12172c;
    box-shadow: inset 0 2px 10px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(160, 198, 255, 0.14);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    color: #eef4ff;
    cursor: pointer;
    user-select: none;
    transition: transform 220ms cubic-bezier(.2, 1.45, .35, 1), border-color 180ms ease, box-shadow 180ms ease, opacity 160ms ease;
  }
  .ac-body.dark .drop-zone {
    border-color: rgba(145, 185, 255, 0.28);
    box-shadow: inset 0 2px 14px rgba(0, 0, 0, 0.84), inset 0 1px 0 rgba(180, 220, 255, 0.18);
  }
  .drop-zone::before {
    content: "";
    position: absolute;
    inset: 8px;
    border-radius: 12px;
    border: 1.8px dashed rgba(168, 134, 255, 0.45);
    pointer-events: none;
    transition: border-color 180ms ease;
  }
  .drop-zone:hover,
  .drop-zone.hover {
    border-color: #b458ff;
    box-shadow: 0 0 26px rgba(168, 72, 255, 0.52), inset 0 0 22px rgba(152, 58, 255, 0.24);
  }
  .drop-zone.hover {
    transform: rotate(-5deg) scale(1.02);
  }
  .drop-zone.locking {
    border-color: #e478ff;
    box-shadow: 0 0 38px rgba(196, 76, 255, 0.78), inset 0 0 32px rgba(176, 62, 255, 0.44);
    transform: scale(0.98);
  }
  .drop-zone.hover::before { border-color: rgba(212, 160, 255, 0.85); }
  .drop-zone.locking::before { border-color: rgba(255, 220, 255, 0.95); }
  .drop-zone.hidden {
    opacity: 0;
    transform: scale(0.76);
    pointer-events: none;
  }
  .drop-zone svg {
    width: 28px;
    height: 28px;
    stroke: #9b82ff;
    fill: none;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: stroke 180ms, transform 180ms, opacity 160ms ease;
  }
  .drop-zone.hover svg {
    stroke: #e4b4ff;
    transform: translateY(-2px);
  }
  .drop-zone .dz-lbl {
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 0.01em;
    color: rgba(238, 244, 255, 0.88);
    transition: opacity 160ms ease;
  }
  .drop-zone.hover .dz-lbl,
  .drop-zone.hover svg,
  .drop-zone.locking .dz-lbl,
  .drop-zone.locking svg {
    opacity: 0;
  }
  .drop-file {
    position: absolute;
    z-index: 12;
    top: 50%;
    left: 50%;
    width: 86px;
    height: 98px;
    margin-left: -43px;
    margin-top: -49px;
    border-radius: 6px 15px 6px 15px;
    background: linear-gradient(155deg, #273156 0%, #11172c 100%);
    border: 2.2px solid #b86eff;
    box-shadow: 0 0 18px rgba(164, 72, 255, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.22);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 8px 6px;
    color: #ffffff;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.01em;
    cursor: grab;
    user-select: none;
    touch-action: none;
    opacity: 1;
    transform: translate(var(--fx, -142px), var(--fy, -118px)) rotate(var(--frot, -7deg)) scale(var(--fsc, 1));
    transition: box-shadow 180ms ease, border-color 180ms ease, opacity 140ms ease;
  }
  .drop-file:hover {
    border-color: #df9eff;
    box-shadow: 0 0 26px rgba(196, 86, 255, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.28);
  }
  .drop-file.dragging {
    cursor: grabbing;
    border-color: #eebcff;
    box-shadow: 0 0 32px rgba(208, 92, 255, 0.88), inset 0 0 16px rgba(186, 72, 255, 0.35);
  }
  .drop-file.dissolving {
    pointer-events: none;
    border-color: #ffffff;
    background: linear-gradient(155deg, #d878ff 0%, #6c1eff 100%);
    box-shadow: 0 0 42px rgba(216, 98, 255, 0.96), inset 0 0 22px rgba(255, 255, 255, 0.85);
  }
  .drop-file.gone {
    opacity: 0;
    pointer-events: none;
  }
  .drop-file .df-ico {
    width: 22px;
    height: 22px;
    stroke: #d2a4ff;
    fill: none;
    stroke-width: 2;
    margin-bottom: 2px;
  }
  .drop-file .df-hint {
    font-size: 8.5px;
    font-weight: 900;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #c692ff;
    opacity: 0.9;
  }
  .drop-file.dragging .df-hint,
  .drop-file.dissolving .df-hint { opacity: 0; }
  .drop-file::after {
    content: "";
    position: absolute;
    left: 12px;
    right: 12px;
    top: 6px;
    height: 2.5px;
    border-radius: 99px;
    background: var(--el-grad);
    opacity: 0.85;
    box-shadow: 0 0 8px var(--el-glow);
    pointer-events: none;
  }
  .drop-cursor {
    position: absolute;
    z-index: 18;
    top: 50%;
    left: 50%;
    width: 26px;
    height: 26px;
    margin-left: -4px;
    margin-top: -4px;
    pointer-events: none;
    opacity: 0;
    transform: translate(var(--cx, -142px), var(--cy, -118px));
    transition: opacity 150ms ease;
    filter: drop-shadow(0 2px 6px rgba(10, 6, 22, 0.55));
  }
  .drop-cursor.show { opacity: 1; }
  .drop-verified {
    position: absolute;
    z-index: 10;
    display: inline-flex;
    align-items: center;
    gap: 11px;
    padding: 11px 22px 11px 13px;
    border-radius: 999px;
    background: linear-gradient(180deg, #1b1631 0%, #0d0a1a 100%);
    border: 2px solid #9d5cff;
    box-shadow: 0 0 24px rgba(164, 72, 255, 0.48), inset 0 1px 0 rgba(236, 206, 255, 0.24);
    color: #f8f4ff;
    font-size: 15.5px;
    font-weight: 800;
    letter-spacing: 0.01em;
    white-space: nowrap;
    opacity: 0;
    pointer-events: none;
    cursor: pointer;
    transform: scale(0.72);
    transition: opacity 220ms ease, transform 280ms cubic-bezier(.2, 1.7, .4, 1);
  }
  .drop-verified.show {
    opacity: 1;
    pointer-events: auto;
    transform: scale(1);
  }
  .drop-verified .dv-crest {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    display: block;
    filter: drop-shadow(0 0 8px rgba(196, 98, 255, 0.85));
  }
  .drop-verified .dv-meta {
    color: rgba(206, 184, 240, 0.78);
    font-weight: 700;
  }
  .drop-chips {
    position: relative;
    z-index: 8;
    margin-top: 26px;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
    margin-top: 16px;
  }

  /* =====================================================================
     12 \xB7 THUNDERCLAP COPY BAR (CONCEPT H \xB7 GROUND ARCS + LIGHTNING FLASH)
     ===================================================================== */
  .copy-wrap {
    position: relative;
    width: min(420px, 90vw);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 58px 14px 20px;
  }
  .copy-stage {
    position: relative;
    width: min(392px, 86vw);
    height: 62px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .copy-bar {
    position: relative;
    z-index: 5;
    width: 100%;
    height: 60px;
    padding: 0 9px 0 22px;
    border-radius: 15px;
    background: linear-gradient(155deg, #171f38 0%, #0d1224 100%);
    border: 2px solid #243054;
    box-shadow: inset 0 1px 0 rgba(168, 212, 255, 0.14), inset 0 -2px 8px rgba(0, 0, 0, 0.52);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    transition: transform 150ms cubic-bezier(.2, 1.5, .4, 1), border-color 180ms ease, box-shadow 180ms ease;
  }
  .ac-body.dark .copy-bar {
    background: linear-gradient(155deg, rgba(22, 30, 56, 0.92) 0%, rgba(12, 16, 32, 0.94) 100%);
    border-color: rgba(132, 178, 240, 0.28);
  }
  .copy-bar.stance {
    border-color: #2ceeff;
    transform: translateY(1.5px) scale(0.994);
    box-shadow: 0 0 24px rgba(36, 236, 255, 0.36), inset 0 0 18px rgba(36, 236, 255, 0.14);
  }
  .copy-bar.cleaving {
    border-color: #ffe26a;
    transform: scale(1.015);
    box-shadow: 0 0 34px rgba(255, 198, 42, 0.65), 0 0 20px rgba(36, 244, 255, 0.55);
  }
  .copy-bar.copied {
    border-color: rgba(96, 236, 224, 0.48);
    box-shadow: 0 0 18px rgba(72, 232, 218, 0.22), inset 0 1px 0 rgba(196, 255, 244, 0.16);
  }
  .copy-code {
    font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 14.5px;
    font-weight: 700;
    letter-spacing: 0.01em;
    color: #eef5ff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    user-select: all;
  }
  .copy-code .cc-cmd { color: #54e8d4; }
  .copy-code .cc-pkg { color: #f6fbff; }
  .copy-code .cc-arg { color: #b8c9ee; }
  .copy-btn {
    position: relative;
    flex-shrink: 0;
    min-width: 102px;
    height: 40px;
    padding: 0 16px;
    border-radius: 999px;
    border: 1.8px solid rgba(154, 188, 244, 0.34);
    background: linear-gradient(180deg, #253055 0%, #141b33 100%);
    color: #f4f8ff;
    font-family: inherit;
    font-size: 12.5px;
    font-weight: 900;
    letter-spacing: 0.10em;
    text-transform: uppercase;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    cursor: pointer;
    transition: transform 140ms cubic-bezier(.2, 1.6, .4, 1), background 180ms ease, border-color 180ms ease, color 180ms ease, box-shadow 180ms ease;
  }
  .copy-btn:hover,
  .copy-bar.stance .copy-btn {
    border-color: #46f6ff;
    background: linear-gradient(180deg, #1b3656 0%, #10203a 100%);
    color: #ffffff;
    box-shadow: 0 0 18px rgba(56, 244, 255, 0.48), inset 0 0 12px rgba(64, 244, 255, 0.22);
  }
  .copy-btn.copied {
    border-color: #ffe28a;
    background: linear-gradient(180deg, #d8fff8 0%, #98f2e8 100%);
    color: #0b1929;
    box-shadow: 0 0 22px rgba(130, 255, 236, 0.65), 0 0 14px rgba(255, 214, 102, 0.55);
  }
  .ac-body.dark .copy-btn.copied {
    border-color: #ffe89a;
    background: linear-gradient(180deg, rgba(64, 148, 152, 0.82) 0%, rgba(34, 86, 98, 0.88) 100%);
    color: #ffffff;
    box-shadow: 0 0 24px rgba(84, 248, 236, 0.58), 0 0 14px rgba(255, 224, 128, 0.50), inset 0 0 12px rgba(176, 255, 246, 0.28);
  }
  .copy-btn .cb-chk {
    display: none;
    font-size: 14px;
    font-weight: 900;
  }
  .copy-btn.copied .cb-chk { display: inline; }
  .copy-cursor {
    position: absolute;
    z-index: 18;
    top: 50%;
    left: 50%;
    width: 24px;
    height: 24px;
    margin-left: -4px;
    margin-top: -4px;
    pointer-events: none;
    opacity: 0;
    transform: translate(var(--cx, 180px), var(--cy, 38px));
    transition: opacity 150ms ease;
    filter: drop-shadow(0 2px 6px rgba(10, 6, 22, 0.55));
  }
  .copy-cursor.show { opacity: 1; }
  .copy-chips {
    position: relative;
    z-index: 8;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
    margin-top: 18px;
  }
  .ac-body.dark .x-top .x-theme {
    background: rgba(255, 255, 255, 0.05);
    border-color: rgba(255, 255, 255, 0.14);
    color: #b8b6d4;
  }
  .ac-body.dark .x-steps span.on[data-st="2"] {
    color: var(--el-sec);
  }
  .ac-body.dark .x-steps span.on[data-st="3"] {
    color: var(--el-pri);
  }

  /* =====================================================================
     UNIFIED DESIGN SYSTEM \xB7 OBSIDIAN GLASS + GLOBAL ELEMENT SWITCHER
    
     ===================================================================== */
  .ac-body,
  .ac-body[data-el="arcane"] {
    --el-pri: #a84dff;
    --el-sec: #f056ff;
    --el-deep: #4c129e;
    --el-hot: #fae8ff;
    --el-glow: rgba(176, 84, 255, 0.52);
    --el-glow-soft: rgba(168, 72, 255, 0.24);
    --el-grad: linear-gradient(100deg, #6e22e8 0%, #a83dff 52%, #e852ff 100%);
    --el-pill-bg: linear-gradient(180deg, #ecd2ff 0%, #c88eff 100%);
    --el-pill-fg: #18082e;
    --el-pill-bg-dark: linear-gradient(180deg, rgba(134, 62, 224, 0.85) 0%, rgba(74, 24, 148, 0.90) 100%);
    --el-tint: #d8a4ff;
    --shell-bg: linear-gradient(155deg, #1a203a 0%, #0d1122 100%);
    --shell-bg-dark: linear-gradient(155deg, rgba(22, 28, 52, 0.94) 0%, rgba(11, 14, 28, 0.96) 100%);
    --shell-border: rgba(154, 178, 236, 0.26);
    --shell-spec: inset 0 1px 0 rgba(226, 236, 255, 0.16), inset 0 -2px 10px rgba(0, 0, 0, 0.56);
  }
  .ac-body[data-el="thunder"] {
    --el-pri: #24f0ff;
    --el-sec: #ffca2c;
    --el-deep: #0e4c86;
    --el-hot: #fffee8;
    --el-glow: rgba(40, 240, 255, 0.48);
    --el-glow-soft: rgba(40, 236, 255, 0.22);
    --el-grad: linear-gradient(100deg, #0ea5e9 0%, #24e4ff 52%, #ffca2c 100%);
    --el-pill-bg: linear-gradient(180deg, #d8fff8 0%, #98f2e8 100%);
    --el-pill-fg: #0b1929;
    --el-pill-bg-dark: linear-gradient(180deg, rgba(58, 146, 154, 0.84) 0%, rgba(30, 82, 98, 0.90) 100%);
    --el-tint: #54f0e0;
  }
  .ac-body[data-el="solar"] {
    --el-pri: #ff3454;
    --el-sec: #ffbe2e;
    --el-deep: #7a0c26;
    --el-hot: #fff6dc;
    --el-glow: rgba(255, 62, 86, 0.50);
    --el-glow-soft: rgba(255, 118, 46, 0.24);
    --el-grad: linear-gradient(100deg, #cf1240 0%, #ff3856 50%, #ffbe2e 100%);
    --el-pill-bg: linear-gradient(180deg, #ffefc2 0%, #ffba66 100%);
    --el-pill-fg: #240810;
    --el-pill-bg-dark: linear-gradient(180deg, rgba(196, 42, 66, 0.86) 0%, rgba(114, 18, 38, 0.92) 100%);
    --el-tint: #ffae68;
  }

  /* Refined Header & Global Element Switcher Pill Rail */

  /* Unified stage jump chips (sleek, zero clunky offset shadows) */
  .chip {
    border: 1.5px solid var(--line);
    box-shadow: none;
    background: var(--surface);
    color: var(--muted);
    transition: border-color 140ms ease, color 140ms ease, box-shadow 140ms ease, transform 100ms ease;
  }
  .chip:hover {
    color: var(--ink);
    border-color: var(--el-pri);
    box-shadow: 0 0 12px var(--el-glow-soft);
    transform: translateY(-1px);
  }
  .chip:active { transform: translateY(0); }

  /* 01 \xB7 Primary Button -> Unified Obsidian Glass Pill with Luminous Element Rim */
  .unleash {
    background: var(--shell-bg);
    border: 2px solid var(--el-pri);
    border-radius: 999px;
    padding: 13px 40px;
    font-size: 18px;
    font-style: normal;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #ffffff;
    box-shadow: 0 0 24px var(--el-glow), var(--shell-spec);
    transition: transform 110ms cubic-bezier(.2, 1.6, .4, 1), box-shadow 160ms ease, border-color 160ms ease;
  }
  .unleash:hover {
    border-color: var(--el-sec);
    box-shadow: 0 0 32px var(--el-glow), inset 0 0 16px var(--el-glow-soft);
    transform: translateY(-1px);
  }
  .unleash.down {
    transform: translateY(2px) scale(0.97);
    box-shadow: 0 0 38px var(--el-glow), inset 0 0 22px var(--el-glow-soft);
  }

  /* 02 \xB7 Beam Clash Slider -> Unified Obsidian Glass Rail & Badge */
  .clash .rail {
    border: 2px solid var(--shell-border);
    background: var(--shell-bg);
    box-shadow: var(--shell-spec);
  }
  .clash .thumb {
    border: 2px solid var(--el-pri);
    box-shadow: 0 0 14px var(--el-glow), inset 0 1px 0 rgba(255, 255, 255, 0.28);
  }
  .clash .val {
    background: var(--shell-bg);
    color: #ffffff;
    border: 1.8px solid var(--el-pri);
    border-radius: 999px;
    padding: 3px 12px;
    font-style: normal;
    font-size: 14px;
    transform: translateX(-50%);
    box-shadow: 0 0 16px var(--el-glow);
  }
  .clash .val.red-lead {
    border-color: var(--el-sec);
    box-shadow: 0 0 18px var(--el-glow);
  }

  /* 04 \xB7 Parry Checkboxes -> Element-Reactive Luminous Rim & Check */
  .parry-row {
    background: var(--shell-bg);
    border: 2px solid var(--shell-border);
    box-shadow: var(--shell-spec);
  }
  .parry-row.checked {
    border-color: var(--el-pri);
    box-shadow: 0 0 22px var(--el-glow-soft), var(--shell-spec);
  }
  .parry-row.crushed {
    border-color: var(--el-sec);
    box-shadow: 0 0 26px var(--el-glow), var(--shell-spec);
  }
  .parry-row .box .hot { stroke: var(--el-pri); }
  .parry-row.crushed .box .hot { stroke: var(--el-sec); }
  .parry-row .box svg { filter: drop-shadow(0 0 7px var(--el-glow)); }
  .parry-tag.t-parry { background: var(--el-grad); border-color: rgba(255, 255, 255, 0.22); box-shadow: 0 0 12px var(--el-glow); }
  .parry-tag.t-crush,
  .parry-tag.t-chain { background: var(--el-pill-bg); color: var(--el-pill-fg); border-color: rgba(255, 255, 255, 0.28); box-shadow: 0 0 14px var(--el-glow); }

  /* 05 \xB7 Flash-Step Toggle -> Element-Reactive Active Track & Thumb */
  .tp {
    border: 2px solid var(--shell-border);
    background: var(--shell-bg);
    box-shadow: var(--shell-spec);
  }
  .tp[aria-checked="true"]:not(.dashing) {
    background: var(--el-grad);
    border-color: var(--el-pri);
    box-shadow: 0 0 26px var(--el-glow), inset 0 1px 10px rgba(255, 255, 255, 0.35);
  }
  .tp[aria-checked="true"] .k {
    box-shadow: 0 0 18px #ffffff, 0 0 30px var(--el-glow);
  }

  /* 06 \xB7 Stance Tabs -> Unified Sleek Obsidian Segmented Rail */
  .tabs {
    border: 2px solid var(--shell-border);
    border-radius: 16px;
    padding: 5px;
    gap: 5px;
    background: var(--shell-bg);
    box-shadow: var(--shell-spec);
  }
  .tabs button {
    font-size: 13.5px;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    padding: 9px 20px;
    min-width: 102px;
    background: transparent;
    color: rgba(214, 224, 248, 0.65);
    border: 1.5px solid transparent;
    margin-right: 0;
    border-radius: 11px;
    transition: transform 140ms ease, background 160ms ease, color 160ms ease, border-color 160ms ease, box-shadow 160ms ease;
  }
  .tabs button:hover { color: #ffffff; }
  .tabs button[aria-selected="true"],
  .ac-body.dark .tabs button[aria-selected="true"],
  .tabs button[data-stance="volt"][aria-selected="true"],
  .tabs button[data-stance="void"][aria-selected="true"] {
    color: #ffffff;
    background: rgba(255, 255, 255, 0.09);
    border-color: var(--el-pri);
    transform: translateY(0);
    box-shadow: 0 0 20px var(--el-glow), inset 0 0 12px var(--el-glow-soft);
  }

  /* 07 \xB7 Command Input -> Unified Obsidian Command Bar */
  .ki input {
    font-size: 15.5px;
    font-weight: 700;
    padding: 14px 18px;
    border: 2px solid var(--shell-border);
    border-radius: 15px;
    background: var(--shell-bg);
    color: #f4f7ff;
    box-shadow: var(--shell-spec);
    caret-color: var(--el-pri);
  }
  .ki input::placeholder { color: rgba(186, 198, 232, 0.56); opacity: 1; }
  .ki input:focus,
  .ac-body.dark .ki input:focus {
    outline: none;
    border-color: var(--el-pri);
    box-shadow: 0 0 24px var(--el-glow), inset 0 0 14px var(--el-glow-soft), var(--shell-spec);
  }

  /* 08 \xB7 Radio Group -> Unified Obsidian Lock-On Option Pills */
  .radio-wrap {
    width: min(350px, 88vw);
    padding: 16px 12px 16px 46px;
  }
  .radio { gap: 10px; }
  .radio label {
    padding: 10px 16px;
    border-radius: 14px;
    background: var(--shell-bg);
    border: 2px solid var(--shell-border);
    box-shadow: var(--shell-spec);
    color: rgba(232, 238, 255, 0.85);
    font-size: 15.5px;
    font-weight: 800;
    transition: border-color 160ms ease, box-shadow 160ms ease, color 160ms ease, transform 120ms ease;
  }
  .radio label.lit {
    border-color: var(--el-pri);
    color: #ffffff;
    box-shadow: 0 0 20px var(--el-glow-soft), var(--shell-spec);
  }
  .radio .dot {
    width: 24px;
    height: 24px;
    border: 2px solid rgba(186, 204, 245, 0.42);
    background: rgba(12, 16, 30, 0.85);
    box-shadow: none;
  }
  .radio label.lit .dot {
    border-color: var(--el-pri);
    box-shadow: 0 0 12px var(--el-glow);
  }
  .radio .dot::after,
  .radio label[data-el="Volt"] .dot::after,
  .radio label[data-el="Gale"] .dot::after {
    inset: 4px;
    background: var(--el-pri);
    box-shadow: 0 0 10px var(--el-glow);
  }

  /* 09 \xB7 Singularity Hold -> Unified Obsidian Pill (zero offset shadow, element rim!) */
  .seal-btn {
    border: 2px solid var(--shell-border);
    background: var(--shell-bg);
    box-shadow: var(--shell-spec);
  }
  .seal-btn .seal-fill {
    background: var(--el-grad);
    opacity: 0.42;
    box-shadow: 0 0 16px var(--el-glow);
  }
  .seal-btn.charging,
  .seal-btn.imploding,
  .seal-btn.done {
    border-color: var(--el-pri);
    box-shadow: 0 0 28px var(--el-glow), var(--shell-spec);
    transform: translateY(-2px);
  }
  .seal-btn.done .en {
    color: var(--el-hot);
    text-shadow: 0 0 12px var(--el-glow);
  }

  /* 10 \xB7 Cut-In Alert -> Unified Obsidian Glass Stage & Toast */
  .nm {
    border: 1.5px solid var(--line);
    border-radius: 18px;
    background: rgba(14, 18, 34, 0.04);
    box-shadow: none;
  }
  .ac-body.dark .nm {
    background: rgba(16, 20, 38, 0.42);
    border-color: rgba(255, 255, 255, 0.10);
  }
  .nm .cutin {
    background: var(--el-grad);
    border-top-color: #ffffff;
    border-bottom-color: var(--el-sec);
    box-shadow: 0 0 28px var(--el-glow);
  }
  .nm .toast {
    background: var(--shell-bg);
    border: 2px solid var(--el-pri);
    border-radius: 16px;
    box-shadow: 0 0 24px var(--el-glow), var(--shell-spec);
  }
  .nm .toast .ico {
    background: var(--el-grad);
    border: 1.5px solid rgba(255, 255, 255, 0.45);
    box-shadow: 0 0 14px var(--el-glow);
  }
  .nm .toast b {
    font-style: normal;
    transform: none;
    text-shadow: 0 0 12px var(--el-glow);
  }
  .nm .toast .x:hover { background: var(--el-pri); }
  .nm-send {
    border: 1.5px solid var(--shell-border);
    border-radius: 999px;
    background: var(--shell-bg);
    color: #f4f7ff;
    padding: 8px 18px;
    font-size: 12.5px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    box-shadow: var(--shell-spec);
  }
  .nm-send:hover {
    border-color: var(--el-pri);
    box-shadow: 0 0 16px var(--el-glow-soft), var(--shell-spec);
    transform: translateY(-1px);
  }

  /* 11 \xB7 Dropzone -> Dynamic Global Element Bindings */
  .drop-zone {
    background: var(--shell-bg);
    border-color: var(--shell-border);
    box-shadow: var(--shell-spec);
  }
  .drop-zone::before { border-color: var(--el-glow-soft); }
  .drop-zone svg { stroke: var(--el-tint); }
  .drop-zone:hover,
  .drop-zone.hover {
    border-color: var(--el-pri);
    box-shadow: 0 0 26px var(--el-glow), inset 0 0 20px var(--el-glow-soft);
  }
  .drop-zone.hover::before { border-color: var(--el-pri); }
  .drop-zone.locking {
    border-color: var(--el-sec);
    box-shadow: 0 0 38px var(--el-glow), inset 0 0 30px var(--el-glow-soft);
  }
  .drop-file {
    background: var(--shell-bg);
    border-color: var(--el-pri);
    box-shadow: 0 0 18px var(--el-glow-soft), var(--shell-spec);
  }
  .drop-file .df-ico { stroke: var(--el-tint); }
  .drop-file .df-hint { color: var(--el-tint); }
  .drop-file.dragging {
    border-color: var(--el-sec);
    box-shadow: 0 0 30px var(--el-glow), inset 0 0 14px var(--el-glow-soft);
  }
  .drop-file.dissolving {
    background: var(--el-grad);
    box-shadow: 0 0 42px var(--el-glow), inset 0 0 22px rgba(255, 255, 255, 0.85);
  }
  .drop-verified {
    background: var(--shell-bg);
    border-color: var(--el-pri);
    box-shadow: 0 0 24px var(--el-glow), var(--shell-spec);
  }
  .drop-verified .dv-crest {
    filter: drop-shadow(0 0 8px var(--el-glow));
  }

  /* 12 \xB7 Copy Bar -> Dynamic Global Element Bindings */
  .copy-bar {
    background: var(--shell-bg);
    border-color: var(--shell-border);
    box-shadow: var(--shell-spec);
  }
  .copy-code .cc-cmd { color: var(--el-tint); }
  .copy-bar.stance {
    border-color: var(--el-pri);
    box-shadow: 0 0 24px var(--el-glow), inset 0 0 16px var(--el-glow-soft);
  }
  .copy-bar.cleaving {
    border-color: var(--el-sec);
    box-shadow: 0 0 34px var(--el-glow);
  }
  .copy-bar.copied {
    border-color: var(--el-pri);
    box-shadow: 0 0 18px var(--el-glow-soft), var(--shell-spec);
  }
  .copy-btn:hover,
  .copy-bar.stance .copy-btn {
    border-color: var(--el-pri);
    box-shadow: 0 0 18px var(--el-glow), inset 0 0 12px var(--el-glow-soft);
  }
  .copy-btn.copied {
    border-color: var(--el-sec);
    background: var(--el-pill-bg);
    color: var(--el-pill-fg);
    box-shadow: 0 0 22px var(--el-glow);
  }
  .ac-body.dark .copy-btn.copied {
    border-color: var(--el-sec);
    background: var(--el-pill-bg-dark);
    color: #ffffff;
    box-shadow: 0 0 24px var(--el-glow), inset 0 0 12px var(--el-glow-soft);
  }

  /* =====================================================================
     UPGRADE 04 \xB7 UNIFIED WEBGL2 FIELD + REFRACTIVE SMOKED OBSIDIAN GLASS
     ===================================================================== */
  .ac-body.dark {
    --shell-bg: linear-gradient(155deg, rgba(20, 26, 52, 0.68) 0%, rgba(10, 13, 28, 0.78) 100%);
    --shell-border: rgba(186, 206, 255, 0.30);
    --shell-spec: inset 0 1px 0 rgba(242, 248, 255, 0.24), inset 0 -1px 0 rgba(255, 255, 255, 0.06), inset 0 -4px 14px rgba(0, 0, 0, 0.52);
  }
  .unleash,
  .clash .rail,
  .meter .pill,
  .parry-row,
  .tp,
  .tabs,
  .ki input,
  .radio label,
  .seal-btn,
  .nm .toast,
  .drop-zone,
  .drop-verified,
  .copy-bar {
    backdrop-filter: blur(14px) saturate(1.45);
    -webkit-backdrop-filter: blur(14px) saturate(1.45);
  }
  .ac-body.dark .meter .pill {
    background: var(--shell-bg);
    border-color: var(--shell-border);
    box-shadow: var(--shell-spec), 0 0 22px var(--el-glow-soft);
  }
  .meter .fill,
  .meter.l2 .fill,
  .meter.l3 .fill {
    background:
      linear-gradient(108deg, transparent 0 32%, rgba(255, 255, 255, 0.72) 46%, rgba(255, 255, 255, 0) 58%) 0 0 / 128px 100% repeat-x,
      var(--el-grad);
    box-shadow: inset 0 2px 0 rgba(255, 255, 255, 0.36), 0 0 20px var(--el-glow);
  }
  .meter .lv {
    color: var(--el-hot);
    text-shadow: 0 2px 0 var(--shadow-ink), 0 0 18px var(--el-glow);
  }
  .meter .num {
    mix-blend-mode: normal;
    font-family: var(--font-anime);
    color: #ffffff;
    text-shadow: var(--ink-stroke-sm), 0 0 8px rgba(0, 0, 0, 0.65);
  }
  .tabs-wrap [role="tabpanel"] {
    position: relative;
    z-index: 4;
    margin-top: 26px;
  }

  /* =====================================================================
     ANIME-EXPRESSIVE KINETIC BLADE SHAPES & DISPLAY TYPOGRAPHY
     Angled fighting-game blade geometry
     + heavy italic outlined arcade lettering fused with Obsidian Glass!
     ===================================================================== */
  .ac-body {
    --font-anime: "Noto Sans CJK JP Black", "Noto Sans JP", "Arial Black", "Impact", ui-sans-serif, system-ui, sans-serif;
    --ink-stroke: -1.5px -1.5px 0 #090612, 1.5px -1.5px 0 #090612, -1.5px 1.5px 0 #090612, 2px 2.5px 0 #090612;
    --ink-stroke-sm: -1px -1px 0 #090612, 1px -1px 0 #090612, -1px 1px 0 #090612, 1.5px 1.8px 0 #090612;
  }

  /* 01 \xB7 UNLEASH \u2014 Sculpted Kinetic Katana-Bevel Super Trigger */
  .unleash {
    font-family: var(--font-anime);
    font-size: 22px;
    font-weight: 900;
    font-style: italic;
    letter-spacing: 0.09em;
    padding: 13px 46px 13px 40px;
    border-radius: 5px 22px 5px 22px;
    transform: skewX(-10deg);
    text-shadow: var(--ink-stroke), 0 0 14px var(--el-glow);
    box-shadow: 0 0 26px var(--el-glow), inset 0 1px 0 rgba(255, 255, 255, 0.34), inset 0 -4px 14px rgba(0, 0, 0, 0.62);
  }
  .unleash::before {
    content: "";
    position: absolute;
    left: 7px;
    top: 7px;
    bottom: 7px;
    width: 4.5px;
    border-radius: 2px;
    background: var(--el-grad);
    box-shadow: 0 0 12px var(--el-glow), 0 0 4px #ffffff;
    pointer-events: none;
  }
  .unleash:hover {
    transform: skewX(-12deg) translateY(-2px) scale(1.03);
    border-color: var(--el-sec);
    box-shadow: 0 0 34px var(--el-glow), inset 0 0 18px var(--el-glow-soft);
  }
  .unleash.down {
    transform: skewX(-14deg) translateY(2px) scale(0.96, 0.92);
    box-shadow: 0 0 42px var(--el-glow), inset 0 0 24px var(--el-glow-soft);
  }
  .unleash.rebound {
    transform: skewX(-7deg) translateY(-4px) scale(1.04, 1.07);
  }

  /* 02 \xB7 Beam Clash Rail \u2014 Recessed Slim Track so Pointed Power Beams Never Show Cropped Bar Behind */
  .clash .rail {
    left: 38px;
    right: 38px;
    top: 107px;
    height: 10px;
    border: 1px solid rgba(154, 178, 236, 0.16);
    background: rgba(10, 14, 28, 0.34);
    box-shadow: none;
    opacity: 0.45;
    transition: opacity 180ms ease;
  }
  .clash.ovp-cyan .rail,
  .clash.ovp-red .rail,
  .clash.brk-cyan .rail,
  .clash.brk-red .rail {
    opacity: 0;
    border-color: transparent;
    box-shadow: none;
    animation: none;
  }

  /* 02 \xB7 Beam Clash Badge \u2014 Kinetic Chamfered Arcade Readout */
  .clash .val {
    font-family: var(--font-anime);
    font-size: 16px;
    font-weight: 900;
    font-style: italic;
    letter-spacing: 0.05em;
    padding: 4px 18px 4px 13px;
    border-radius: 4px 14px 4px 14px;
    border: 2px solid var(--el-pri);
    text-shadow: var(--ink-stroke-sm), 0 0 10px var(--el-glow);
    box-shadow: 0 0 18px var(--el-glow), inset 0 1px 0 rgba(255, 255, 255, 0.28);
  }

  /* 04 \xB7 Checkboxes \u2014 Expressive Fighting-Game Combat Badges & Blade Rows */
  .parry-wrap {
    width: min(418px, 92vw);
    padding: 42px 18px 18px;
  }
  .parry-row {
    border-radius: 4px 16px 4px 16px;
    gap: 12px;
    padding: 10px 16px 10px 13px;
    overflow: hidden;
  }
  .parry-row::before {
    content: "";
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 3.5px;
    background: var(--el-grad);
    opacity: 0;
    transition: opacity 160ms ease;
    pointer-events: none;
  }
  .parry-row.checked::before,
  .parry-row.crushed::before {
    opacity: 1;
    box-shadow: 0 0 10px var(--el-glow);
  }
  .parry-row .box {
    border-radius: 4px 9px 4px 9px;
    transform: skewX(-6deg);
  }
  .parry-row .box.punch {
    transform: skewX(-10deg) scale(1.28) rotate(-4deg);
  }
  .parry-row .word {
    font-weight: 850;
    letter-spacing: 0.01em;
    transition: transform 140ms ease, text-shadow 140ms ease;
  }
  .parry-row.checked .word {
    font-style: italic;
    text-shadow: 0 1px 0 #090612, 0 0 12px var(--el-glow-soft);
  }

  /* Expressive Skewed Katana-Slash Combat Callouts: PARRY! / GUARD CRUSH! / 3x CHAIN (balanced italic padding, zero clipping!) */
  .parry-tag {
    position: relative;
    flex: none;
    overflow: hidden;
    font-family: var(--font-anime);
    font-size: 11px;
    font-weight: 900;
    font-style: italic;
    letter-spacing: 0.07em;
    padding: 4px 16px 4px 13px;
    border-radius: 3px 11px 3px 11px;
    border: 2px solid #0b0816;
    transform: skewX(-12deg) scale(0.75) translateX(8px);
    text-shadow: var(--ink-stroke-sm);
    box-shadow: inset 0 1.5px 0 rgba(255, 255, 255, 0.45), 0 0 14px var(--el-glow);
  }
  .parry-tag::after {
    content: "";
    position: absolute;
    top: -4px;
    bottom: -4px;
    left: -35%;
    width: 34%;
    background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.55), transparent);
    transform: skewX(-22deg);
    pointer-events: none;
  }
  .parry-tag.show {
    opacity: 1;
    transform: skewX(-12deg) scale(1) translateX(0);
  }
  .parry-tag.show::after {
    animation: tag-sheen 620ms ease-out 1;
  }
  @keyframes tag-sheen {
    from { left: -40%; }
    to   { left: 125%; }
  }
  .parry-tag.t-parry {
    background: var(--el-grad);
    color: #ffffff;
    border-color: rgba(255, 255, 255, 0.55);
    text-shadow: var(--ink-stroke-sm), 0 0 8px var(--el-glow);
  }
  .parry-tag.t-crush {
    background: linear-gradient(125deg, #ffe670 0%, #ff9818 52%, #e8194a 100%);
    color: #ffffff;
    border-color: #fff2b2;
    text-shadow: var(--ink-stroke-sm);
    box-shadow: inset 0 1.5px 0 rgba(255, 255, 255, 0.55), 0 0 16px rgba(255, 168, 34, 0.72);
  }
  .parry-tag.t-chain {
    background: linear-gradient(125deg, #ffffff 0%, var(--el-sec) 52%, var(--el-pri) 100%);
    color: #ffffff;
    border-color: #ffffff;
    text-shadow: var(--ink-stroke-sm), 0 0 10px var(--el-glow);
    box-shadow: inset 0 1.5px 0 rgba(255, 255, 255, 0.72), 0 0 18px var(--el-glow);
  }

  /* Expressive Fighting-Game KO Banner: ALL CLEAR \xB7 3\xD7 CHAIN (Zero header overlap!) */
  .all-clear-pill {
    top: 4px;
    right: 20px;
    padding: 5px 19px 5px 15px;
    border-radius: 3px 13px 3px 13px;
    font-family: var(--font-anime);
    font-size: 12.5px;
    font-weight: 900;
    font-style: italic;
    letter-spacing: 0.10em;
    color: #ffffff;
    background: linear-gradient(115deg, var(--el-deep) 0%, var(--el-pri) 46%, var(--el-sec) 100%);
    border: 2px solid #ffffff;
    text-shadow: var(--ink-stroke-sm), 0 0 10px var(--el-glow);
    box-shadow: inset 0 2px 0 rgba(255, 255, 255, 0.50), 0 0 22px var(--el-glow), 0 0 8px rgba(255, 255, 255, 0.45);
    transform: skewX(-13deg) scale(0.65) rotate(-2deg);
  }
  .all-clear-pill::before {
    content: "\u25B8 ";
    color: var(--el-hot);
  }
  .all-clear-pill::after {
    content: " \u25C2";
    color: var(--el-hot);
  }
  .all-clear-pill.show {
    opacity: 1;
    transform: skewX(-13deg) scale(1) rotate(-2deg);
  }

  /* 06 \xB7 Stance Tabs \u2014 Chamfered Kinetic Stance Blade Rail */
  .tabs {
    border-radius: 6px 18px 6px 18px;
    transform: skewX(-5deg);
  }
  .tabs button {
    font-family: var(--font-anime);
    font-size: 13.5px;
    font-weight: 900;
    font-style: italic;
    letter-spacing: 0.08em;
    border-radius: 4px 12px 4px 12px;
  }
  .tabs button[aria-selected="true"],
  .ac-body.dark .tabs button[aria-selected="true"],
  .tabs button[data-stance="volt"][aria-selected="true"],
  .tabs button[data-stance="void"][aria-selected="true"] {
    text-shadow: var(--ink-stroke-sm), 0 0 12px var(--el-glow);
  }

  /* 08 \xB7 Lock-On Radio \u2014 Chamfered Kinetic Option Blades */
  .radio label {
    border-radius: 4px 16px 4px 16px;
    font-family: var(--font-anime);
    font-style: italic;
    font-weight: 900;
    letter-spacing: 0.04em;
  }
  .radio label.lit {
    transform: skewX(-4deg) translateX(3px);
    text-shadow: var(--ink-stroke-sm), 0 0 10px var(--el-glow);
  }

  /* 09 \xB7 Singularity Hold \u2014 Kinetic Katana Trigger */
  .seal-btn {
    border-radius: 6px 22px 6px 22px;
    transform: skewX(-7deg);
  }
  .seal-btn .en {
    font-family: var(--font-anime);
    font-style: italic;
    font-weight: 900;
    letter-spacing: 0.08em;
    text-shadow: var(--ink-stroke-sm), 0 0 10px var(--el-glow);
  }
  .seal-btn.charging,
  .seal-btn.imploding,
  .seal-btn.done {
    transform: skewX(-10deg) translateY(-2px);
  }

  /* 10 \xB7 Cut-In Trigger & 12 \xB7 Copy Button + Header CTA \u2014 Matching Blade Geometry & Optical Italic Spacing */
  .nm-send {
    font-family: var(--font-anime);
    font-style: italic;
    font-weight: 900;
    letter-spacing: 0.07em;
    padding-left: 16px;
    padding-right: 20px;
    border-radius: 4px 14px 4px 14px;
    transform: skewX(-9deg);
    text-shadow: var(--ink-stroke-sm);
  }
  .nm-send:hover {
    transform: skewX(-11deg) translateY(-1px);
  }
  .copy-btn {
    font-family: var(--font-anime);
    font-style: italic;
    font-weight: 900;
    letter-spacing: 0.09em;
    padding-left: 15px;
    padding-right: 19px;
    border-radius: 4px 12px 4px 12px;
    transform: skewX(-9deg);
    text-shadow: var(--ink-stroke-sm);
  }
  .copy-btn:hover {
    transform: skewX(-11deg) translateY(-1px);
  }
  .copy-btn.copied {
    color: #ffffff;
    background: var(--el-grad);
    border-color: #ffffff;
    text-shadow: var(--ink-stroke-sm), 0 0 10px var(--el-glow);
  }

  /* =====================================================================
     AAA WOW-FACTOR UPGRADE SUITE:
     1) Localized 125ms Chromatic Aberration Impact Recoil (.rgb-hit)
     2) Pointer-Tracked 3D Obsidian Glass Parallax & Live Specular Spotlight
     3) Control 06 Sliding Blade Indicator & flash-step Ghost Afterimages
     4) Control 07 Fighting-Game Typing Combo Counter (.ki-combo)
     5) Control 10 Glowing 14-deg Katana Bisect Seam (.bisect-seam)
     ===================================================================== */
  @keyframes sakuga-rgb-hit {
    0%   { filter: drop-shadow(-3.4px 0 0 rgba(255, 34, 96, 0.94)) drop-shadow(3.4px 0 0 rgba(46, 240, 255, 0.94)) brightness(1.20); }
    38%  { filter: drop-shadow(2.2px -1px 0 rgba(255, 34, 96, 0.75)) drop-shadow(-2.2px 1px 0 rgba(46, 240, 255, 0.75)) brightness(1.08); }
    72%  { filter: drop-shadow(-1.1px 0 0 rgba(255, 34, 96, 0.42)) drop-shadow(1.1px 0 0 rgba(46, 240, 255, 0.42)); }
    100% { filter: none; }
  }
  .rgb-hit {
    animation: sakuga-rgb-hit 130ms steps(3, end) 1;
  }
  .cell {
    transform-style: preserve-3d;
    transform: rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg));
    transition: transform 240ms cubic-bezier(0.2, 0.85, 0.3, 1), border-color 180ms ease, box-shadow 220ms ease;
    will-change: transform;
  }
  .cell::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    pointer-events: none;
    z-index: 1;
    opacity: var(--glint, 0);
    background: radial-gradient(
      290px circle at var(--mx, 50%) var(--my, 50%),
      rgba(255, 255, 255, 0.14) 0%,
      var(--el-glow-soft) 28%,
      transparent 66%
    );
    transition: opacity 220ms ease;
  }
  .ac-body:not(.dark) .cell::after {
    background: radial-gradient(
      270px circle at var(--mx, 50%) var(--my, 50%),
      rgba(255, 255, 255, 0.52) 0%,
      var(--el-glow-soft) 26%,
      transparent 64%
    );
  }
  .cell > * {
    position: relative;
    z-index: 2;
  }

  /* 06 \xB7 Stance Tabs \u2014 Sliding Glowing Blade Slider & Chromatic Afterimages */
  .tabs {
    position: relative;
    overflow: visible;
  }
  .tabs .tab-slider {
    position: absolute;
    top: 4px;
    bottom: 4px;
    left: 4px;
    width: 96px;
    z-index: 1;
    border-radius: 4px 12px 4px 12px;
    background: var(--el-grad);
    border: 1.5px solid rgba(255, 255, 255, 0.72);
    box-shadow: 0 0 22px var(--el-glow), inset 0 1.5px 0 rgba(255, 255, 255, 0.55);
    pointer-events: none;
    transition:
      left 240ms cubic-bezier(0.18, 1.48, 0.34, 1),
      width 240ms cubic-bezier(0.18, 1.48, 0.34, 1),
      box-shadow 180ms ease;
  }
  .tabs .tab-ghost {
    position: absolute;
    top: 4px;
    bottom: 4px;
    z-index: 0;
    border-radius: 4px 12px 4px 12px;
    pointer-events: none;
    mix-blend-mode: screen;
  }
  .tabs button {
    position: relative;
    z-index: 3;
    background: transparent !important;
    border-color: transparent !important;
    box-shadow: none !important;
  }
  .tabs button[aria-selected="true"],
  .ac-body.dark .tabs button[aria-selected="true"],
  .tabs button[data-stance="volt"][aria-selected="true"],
  .tabs button[data-stance="void"][aria-selected="true"] {
    background: transparent !important;
    color: #ffffff !important;
    transform: translateY(-1px);
    box-shadow: none !important;
    text-shadow: var(--ink-stroke-sm), 0 0 14px var(--el-glow);
  }

  /* 07 \xB7 Command Input \u2014 Slanted Arcade Fighting-Game Typing Combo Counter */
  .ki-combo {
    position: absolute;
    top: -4px;
    right: 16px;
    z-index: 10;
    display: flex;
    align-items: baseline;
    gap: 5px;
    padding: 4px 17px 4px 12px;
    border-radius: 3px 12px 3px 12px;
    background: linear-gradient(125deg, rgba(16, 14, 34, 0.90) 0%, var(--el-deep) 65%, var(--el-pri) 100%);
    border: 2px solid rgba(255, 255, 255, 0.72);
    box-shadow: 0 0 20px var(--el-glow), inset 0 1px 0 rgba(255, 255, 255, 0.45);
    transform: skewX(-13deg) scale(0.55) translateY(8px);
    opacity: 0;
    pointer-events: none;
    transition: opacity 150ms ease, transform 180ms cubic-bezier(0.2, 1.85, 0.35, 1), box-shadow 180ms ease;
  }
  .ki-combo.show {
    opacity: 1;
    transform: skewX(-13deg) scale(1) translateY(0);
  }
  .ki-combo.pop {
    transform: skewX(-16deg) scale(1.22, 0.90) translateY(-3px);
    box-shadow: 0 0 32px var(--el-glow), 0 0 12px #ffffff;
  }
  .ki-combo.finisher {
    background: linear-gradient(120deg, #ffffff 0%, var(--el-hot) 28%, var(--el-sec) 72%, var(--el-pri) 100%);
    border-color: #ffffff;
    box-shadow: 0 0 36px var(--el-glow), 0 0 18px #ffffff;
  }
  .ki-combo .kc-lbl {
    font-family: var(--font-anime);
    font-style: italic;
    font-size: 10px;
    font-weight: 900;
    letter-spacing: 0.12em;
    color: var(--el-hot);
    text-shadow: var(--ink-stroke-sm);
  }
  .ki-combo .kc-num {
    font-family: var(--font-anime);
    font-style: italic;
    font-size: 24px;
    line-height: 1;
    font-weight: 900;
    color: #ffffff;
    text-shadow: var(--ink-stroke), 0 0 14px var(--el-glow);
  }
  .ki-combo .kc-hits {
    font-family: var(--font-anime);
    font-style: italic;
    font-size: 11px;
    font-weight: 900;
    letter-spacing: 0.08em;
    color: #ffffff;
    text-shadow: var(--ink-stroke-sm);
  }

  /* 10 \xB7 Cut-In Alert \u2014 Molten 14-deg Diagonal Katana Bisect Seam Flash */
  .nm .bisect-seam {
    position: absolute;
    left: -14%;
    right: -14%;
    top: 50%;
    height: 5px;
    z-index: 12;
    pointer-events: none;
    border-radius: 999px;
    background: linear-gradient(90deg, transparent 0%, var(--el-pri) 12%, #ffffff 48%, var(--el-sec) 86%, transparent 100%);
    box-shadow: 0 0 16px #ffffff, 0 0 30px var(--el-glow), 0 0 48px var(--el-pri);
    transform: translateY(-50%) rotate(-10.5deg) scaleX(0);
    opacity: 0;
  }
  .nm .toast.half {
    box-shadow: 0 0 22px var(--el-glow), inset 0 1px 0 rgba(255, 255, 255, 0.36);
  }

/* \u2500\u2500 drop-in overrides: a control is just its stage, no gallery card \u2500\u2500 */
.ac-body .cell { padding: 0; min-height: 0; transform: none; will-change: auto; }
.ac-body .cell::after { display: none; }
.ac-body .cell-head { display: none; }
.ac-body .line { display: none; }
:host([status]) .ac-body .line { display: block; }

/* demo-only parts: the gallery's preset buttons, and the dropzone's pretend file */
:host(:not([demo])) .ac-body :is(.meter-chips, .clash-chips, .seal-chips, .tp-chips, .parry-chips, .drop-chips, .copy-chips) { display: none !important; }
:host(:not([demo])) .ac-body .drop-file { visibility: hidden; pointer-events: none; }
:host(:not([demo])) .ac-body .nm-send { display: none; }
`;var Gt="sounds/";function Vt(){let I=document.documentElement,e={dark:I.dataset.auraTheme==="dark",stepped:I.dataset.auraMotion==="twos",el:Le[I.dataset.auraElement]?I.dataset.auraElement:"arcane"},t=new Set,o=new Set,s=null;ke.base=new URL(Gt,import.meta.url),je(e.el),document.head.append(Object.assign(document.createElement("style"),{textContent:":where(html, body){overflow-x:clip}"}));let i=null,a=h=>{h.adoptedStyleSheets!==void 0&&typeof CSSStyleSheet=="function"&&"replaceSync"in CSSStyleSheet.prototype?(i||(i=new CSSStyleSheet,i.replaceSync(Je)),h.adoptedStyleSheets=[i]):h.prepend(Object.assign(document.createElement("style"),{textContent:Je}))},p=h=>h==="thunder"?1:h==="solar"?2:0,l=()=>{for(let h of o)h({...e})};function c(h){e.dark=h==="dark"||h===!0;for(let E of t)E._applyTheme();s?.setTheme(e.dark),l()}function S(h){e.stepped=h==="twos"||h===!0;for(let E of t)E._applyMotion();s&&(s.stepped=e.stepped),l()}function R(h,{wave:E=!1}={}){let y=Le[e.el],u=je(h);e.el=u.id;for(let d of t)d._applyElement(u);return s?.setElement(u,{wave:E&&y.id!==u.id}),y.id!==u.id&&ke.elementShift?.(u.id),l(),u.id}let r=".unleash, .meter .pill, .tp, .tabs, .ki input, .seal-btn, .toast, .drop-zone, .drop-verified, .copy-bar";function A(){s&&s.trackPills([...t].flatMap(h=>[...h.shadowRoot.querySelectorAll(r)]))}function b(h=!0){return h&&!s?(s=new qe,s.setSolo(!1),s.setTheme(e.dark),s.stepped=e.stepped,s.setElement(Le[e.el]),A()):!h&&s&&(s.cv?.remove(),s.ok=!1,s=null),!!s}return addEventListener("resize",()=>{for(let h of t)h._layout();s&&(s.rectsDirty=!0)}),{version:"1.0.0",ELEMENTS:Le,ELEMENT_KEYS:yt,state:e,sound:ke,instances:t,adopt:a,elStyleIdx:p,trackPills:A,setTheme:c,setMotion:S,setElement:R,get theme(){return e.dark?"dark":"paper"},get motion(){return e.stepped?"twos":"smooth"},get element(){return e.el},get muted(){return ke.muted},set muted(h){ke.muted=!!h,l()},field:b,get fieldOn(){return!!s},get glass(){return s},sounds(h){ke.base=new URL(h,document.baseURI),ke._loading=!1,ke.buffers?.clear?.(),ke.ctx&&ke._loadSamples(ke.ctx)},on(h){return o.add(h),()=>o.delete(h)},AuraLayer:Ve,registerAura:xt,VfxCanvas:We,spawnSfx:At,mountLiveSfx:Et,getElement:Tt}}var ee=window.AuraClash||=Vt();function Wt(I){return new Proxy(document,{get(e,t){if(t==="getElementById")return s=>I.getElementById(s);if(t==="querySelector")return s=>I.querySelector(s);if(t==="querySelectorAll")return s=>I.querySelectorAll(s);let o=Reflect.get(e,t);return typeof o=="function"?o.bind(e):o}})}var Te=class extends HTMLElement{connectedCallback(){if(this._built){ee.instances.add(this),ee.trackPills();return}this._built=!0;let e=this.constructor,t=this.attachShadow({mode:"open"});ee.adopt(t);let o=this._body=document.createElement("div");o.className="ac-body",o.innerHTML=`<section class="cell" data-k="${e.key}">${e.markup}</section><p class="sr" aria-live="polite"></p>`,t.append(o),this._cell=o.firstElementChild,this._live=o.lastElementChild,this._auras=[],this._fxs=[],this._layouts=[],ee.instances.add(this),this._applyTheme(),this._applyMotion(),o.dataset.el=ee.state.el;let s={},i=this,a={root:t,body:o,cell:this._cell,host:this,document:Wt(t),soloKey:this.hasAttribute("featured")?e.key:null,state:ee.state,ELEMENTS:ee.ELEMENTS,getElement:ee.getElement,elStyleIdx:ee.elStyleIdx,sound:ee.sound,spawnSfx:ee.spawnSfx,mountLiveSfx:ee.mountLiveSfx,layoutCallbacks:this._layouts,api:new Proxy(s,{set(l,c,S){l[c]=S;for(let[R,r]of Object.entries(Object.getOwnPropertyDescriptors(S)))R in e.prototype&&!(R in HTMLElement.prototype)||R in HTMLElement.prototype&&R!=="focus"&&R!=="blur"||Object.defineProperty(i,R,{...r,configurable:!0});return!0}}),makeAura:(l,c)=>{let S=ee.registerAura(new ee.AuraLayer(l,c));return S.dark=ee.state.dark,S.stepped=ee.state.stepped,S._followEl=c?.followElement!==!1,S._followEl&&ee.ELEMENTS[ee.state.el]&&S.setPalette(ee.ELEMENTS[ee.state.el].aura),c?.mode==="brushRibbon"&&(S.p2=ee.elStyleIdx(ee.state.el)),this._auras.push(S),S},makeFx:(l,c)=>{let S=new ee.VfxCanvas(l,c);return S.dark=ee.state.dark,S.stepped=ee.state.stepped,this._fxs.push(S),S},shake(l,c=6,S=260){l?.animate([{transform:`translate(${c}px, ${-c*.7}px)`},{transform:`translate(${-c*.9}px, ${c*.6}px)`},{transform:`translate(${c*.65}px, ${c*.4}px)`},{transform:`translate(${-c*.4}px, ${-c*.3}px)`},{transform:"translate(0, 0)"}],{duration:S,easing:"linear"})},flashHot:(l,c=900)=>{l?.classList.add("hot"),this.classList.add("aura-hot"),this.style.zIndex="6",clearTimeout(this._hotTimer),this._hotTimer=setTimeout(()=>{l?.classList.remove("hot"),this.classList.remove("aura-hot"),this.style.zIndex=""},c)},rgbRecoil(l){l&&(l.classList.remove("rgb-hit"),l.offsetWidth,l.classList.add("rgb-hit"),clearTimeout(l._rgbTimer),l._rgbTimer=setTimeout(()=>l.classList.remove("rgb-hit"),155))},emit:(l,c)=>this.dispatchEvent(new CustomEvent(l,{detail:c,bubbles:!0,composed:!0})),announce:l=>{this._live.textContent="",requestAnimationFrame(()=>{this._live.textContent=l})}};this._ctx=a;let p=this._cell.querySelector(".line");p&&new MutationObserver(()=>this.dispatchEvent(new CustomEvent("aura-status",{detail:p.textContent,bubbles:!0,composed:!0}))).observe(p,{childList:!0,characterData:!0,subtree:!0}),this.setup(a),this.bridge?.(a),new ResizeObserver(()=>this._layout()).observe(this),ee.trackPills()}disconnectedCallback(){ee.instances.delete(this),ee.trackPills()}_layout(){cancelAnimationFrame(this._lr),this._lr=requestAnimationFrame(()=>{for(let e of this._layouts)e();ee.glass&&(ee.glass.rectsDirty=!0)})}_applyTheme(){this._body?.classList.toggle("dark",ee.state.dark);for(let e of this._auras||[])e.dark=ee.state.dark;for(let e of this._fxs||[])e.dark=ee.state.dark}_applyMotion(){for(let e of this._auras||[])e.stepped=ee.state.stepped;for(let e of this._fxs||[])e.stepped=ee.state.stepped}_applyElement(e){if(!this._body)return;this._body.dataset.el=e.id;for(let o of this._auras)o._followEl!==!1&&o.setPalette(e.aura),o.mode===8&&(o.p2=ee.elStyleIdx(e.id));let t=["dv-cr-0","dv-cr-1","dv-cr-2"].map(o=>this.shadowRoot.getElementById(o));[e.hex.crest0,e.hex.crest1,e.hex.crest2].forEach((o,s)=>t[s]?.setAttribute("stop-color",o)),this.onElement?.(e)}};function Ee(I,e){return customElements.get(I)||customElements.define(I,e),e}var qt=`
<div class="stage" id="s-button">
  <button class="unleash" type="button">Unleash</button>
</div>
<p class="line" id="l-button">Hold to build pressure, release for a 2-frame impact burst.</p>
`,Qe=class extends Te{static key="button";static markup=qt;setup(e){let{document:t,soloKey:o,state:s,ELEMENTS:i,getElement:a,elStyleIdx:p,sound:l,spawnSfx:c,mountLiveSfx:S,layoutCallbacks:R,api:r,makeAura:A,makeFx:b,shake:h,flashHot:E,rgbRecoil:y,announce:u}=e;(()=>{let d=t.getElementById("s-button"),P=d.closest(".cell"),n=d.querySelector(".unleash"),f=t.getElementById("l-button"),B=b(d,{z:8,bleed:32}),v=A(d,{mode:"celKiFlame",palette:"arcane",height:92,speed:1.35,z:1}),m=A(d,{mode:"burstFlare",palette:"solar",speed:1.5,z:2}),x=-1,C=480,T=null,F=!1,_=!1,H=0,M=.78;function Z(){let g=d.clientWidth,k=d.clientHeight,L=Math.min(340,Math.max(250,Math.min(g,k)*1.15));m.place((g-L)/2,(k-L)/2,L,L,{cx:L/2,cy:L/2,hw:70,hh:26,r:14});let D=n.offsetWidth||168,z=n.offsetHeight||52,G=Math.max(280,D+120),U=228,W=(g-G)/2,K=k/2-U+z/2+24;v.place(W,K,G,U,{cx:G/2,cy:U-z/2-24,hw:D/2-2,hh:z/2-2,r:z/2})}R.push(Z),Z(),v.level=M,v.snap(1),function g(k){requestAnimationFrame(g);let D=F?1.12+H*.36:_?1.14:o?.78:.56;if(M+=(D-M)*.14,v.level=M,v.speed=F?2.1:_?1.62:o?1.28:1.12,x>=0){let z=(k-x)/C;z>=1?(x=-1,m.snap(0)):(m.p1=z,m.snap(1))}}(performance.now()),n.addEventListener("pointerenter",()=>{_=!0}),n.addEventListener("pointerleave",()=>{_=!1});function N(g=1){E(P,950),Z();let k=d.clientWidth/2,L=d.clientHeight/2,D=.92+g*.24;n.classList.remove("down"),n.classList.remove("sheen"),n.offsetWidth;let z=a();l.unleash(),B.impactFrame(k,L,{rMax:126*D,spikes:28,dur:370,colors:z.hex.sparks}),x=performance.now(),C=460+g*100,m.p1=.01,m.snap(1),setTimeout(()=>{n.classList.add("rebound","sheen"),h(d,7*D,260),y(n),B.ring(k,L,{r0:26,r1:125*D,dur:400,color:z.hex.sec,outerColor:z.hex.pri,width:9}),B.ring(k,L,{r0:22,r1:112*D,dur:360,color:z.hex.ring,outerColor:z.hex.ringOut,width:6,aspect:.44,tilt:-.26}),B.sparks(k,L,{n:Math.round(24*D),speed:300*D,dur:580,debris:!0,size:4.8,colors:z.hex.sparks});for(let G=0;G<2;G++){let U=(G===0?-.45:2.65)+(Math.random()-.5)*.4;B.bolt(k+Math.cos(U)*32,L+Math.sin(U)*18,k+Math.cos(U)*116*D,L+Math.sin(U)*86*D,{dur:240,width:2.4,jag:.26,midColor:z.hex.boltMid,outerColor:z.hex.boltOut,outerColorDark:z.hex.boltDark})}c(d,"\u30C9\u30B4\u30A9\u30F3!",{x:k+26,y:L-66,palette:z.sfx,size:30,tilt:-12,dur:760}),setTimeout(()=>n.classList.remove("rebound"),160)},45),f.textContent=g>1.2?"OVERCHARGED FINISHER! Full impact frame + debris scatter.":"FINISHING BLOW! 2-frame B&W impact burst + ki flare.",u("Unleash finishing blow triggered")}function O(){if(F)return;F=!0,H=.7,n.classList.add("down"),f.textContent="Building pressure\u2026 release to detonate!";let g=d.clientWidth/2,k=d.clientHeight/2,L=a();B.compressRings(g,k,{hw:(n.offsetWidth||168)/2,hh:(n.offsetHeight||52)/2,dur:380,pri:L.hex.pri,sec:L.hex.sec}),T=setInterval(()=>{H=Math.min(1.55,H+.16);let D=d.clientWidth/2,z=d.clientHeight/2,G=a();B.compressRings(D,z,{hw:(n.offsetWidth||168)/2,hh:(n.offsetHeight||52)/2,dur:320,pri:G.hex.pri,sec:G.hex.sec}),B.sparks(D,z,{n:5,speed:95,dur:240,colors:G.hex.sparks,gravity:-20,size:3}),l.crackle(1.2+H*.4)},150)}function pe(){F&&(F=!1,clearInterval(T),N(H))}n.addEventListener("pointerdown",g=>{g.button===0&&(n.setPointerCapture?.(g.pointerId),O())}),n.addEventListener("pointerup",pe),n.addEventListener("pointercancel",()=>{F=!1,clearInterval(T),n.classList.remove("down")}),n.addEventListener("keydown",g=>{(g.key==="Enter"||g.key===" ")&&!g.repeat&&(g.preventDefault(),n.classList.add("down"),setTimeout(()=>N(1),90))}),r.button={fire:N}})()}bridge({root:e}){let t=this._btn=e.querySelector(".unleash"),o=this.getAttribute("label")||this.textContent.trim();o&&(t.textContent=o),t.disabled=this.hasAttribute("disabled")}get disabled(){return this.hasAttribute("disabled")}set disabled(e){this.toggleAttribute("disabled",!!e),this._btn&&(this._btn.disabled=!!e)}};Ee("aura-button",Qe);var Xt=`
<div class="stage" id="s-nm">
  <div class="nm-outer">
    <div class="nm">
      <div class="dim"></div>
      <div class="cutin" aria-hidden="true">
        <svg viewBox="0 0 600 90" preserveAspectRatio="none">
          <!-- Radiating high-speed manga speedlines -->
          <g stroke="#ffffff" stroke-opacity="0.32" stroke-width="2">
            <line x1="0" y1="12" x2="600" y2="12"/><line x1="0" y1="24" x2="600" y2="24"/>
            <line x1="0" y1="68" x2="600" y2="68"/><line x1="0" y1="79" x2="600" y2="79"/>
          </g>
          <g stroke="#34d8ff" stroke-opacity="0.55" stroke-width="3">
            <line x1="40" y1="36" x2="580" y2="32"/><line x1="10" y1="56" x2="550" y2="59"/>
          </g>
          <!-- Fierce stylized anime power-eye glint (pure abstract graphic silhouette) -->
          <g transform="translate(260, 45)">
            <path d="M-86 4 Q-22 -24 72 -12 Q24 14 -86 4 Z" fill="#090b18" stroke="#34d8ff" stroke-width="2.5"/>
            <path d="M-46 0 Q-6 -14 42 -6 Q6 10 -46 0 Z" fill="#ffffff"/>
            <circle cx="0" cy="-2" r="9" fill="#ffbe2e"/>
            <circle cx="0" cy="-2" r="4.5" fill="#e8194a"/>
            <circle cx="2" cy="-4" r="2" fill="#ffffff"/>
            <!-- Blazing horizontal eye-glint flare -->
            <path d="M-160 -2 L0 -6 L190 -2 L0 2 Z" fill="#ffffff" opacity="0.92"/>
            <path d="M-4 -36 L0 -2 L4 34 L-4 -2 Z" fill="#34d8ff" opacity="0.88"/>
          </g>
        </svg>
      </div>
      <div class="toast-slot">
        <div class="toast" role="status" aria-live="polite">
          <div class="ico">!</div>
          <div>
            <b>NEW MESSAGE</b>
            <span class="msg"></span>
          </div>
          <button class="x" type="button" aria-label="Dismiss notification">\xD7</button>
        </div>
      </div>
    </div>
    <button class="nm-send" type="button">Send cut-in alert</button>
  </div>
</div>
<p class="line" id="l-nm">Trigger a super cut-in alert, then click \xD7 to bisect it.</p>
`,et=class extends Te{static key="nm";static markup=Xt;setup(e){let{document:t,soloKey:o,state:s,ELEMENTS:i,getElement:a,elStyleIdx:p,sound:l,spawnSfx:c,mountLiveSfx:S,layoutCallbacks:R,api:r,makeAura:A,makeFx:b,shake:h,flashHot:E,rgbRecoil:y,announce:u}=e;(()=>{let d=t.getElementById("s-nm"),P=d.closest(".cell"),n=d.querySelector(".nm"),f=n.querySelector(".dim"),B=n.querySelector(".cutin"),v=n.querySelector(".toast-slot"),m=n.querySelector(".toast"),x=m.querySelector(".msg"),C=m.querySelector(".x"),T=d.querySelector(".nm-send"),F=t.getElementById("l-nm"),_=A(n,{mode:"flameBar",palette:"solar",height:22,speed:1.5,z:6}),H=b(n,{z:9,bleed:0}),M=["Challenger approaching \u2014 lobby match ready in 5s.","Combo rank S++ achieved! Replay saved to gallery.","Super gauge full \u2014 Overdrive deployment unlocked.","Frame data updated: zero dropped frames on GPU."],Z=0,N=!1,O=!1,pe=0;function g(){let W=v.offsetLeft,K=v.offsetTop,j=m.offsetWidth||n.clientWidth-36,q=m.offsetHeight||68;_.place(W-16,K-48,j+16*2,q+48+14,{cx:16+j/2,cy:48+q/2,hw:j/2,hh:q/2,r:14}),_.p1=16+j,_.level=1.6}R.push(g);function k(z){if(O)return;L=typeof z=="string"?z:null,O=!0,N=!1,_.snap(0),m.classList.remove("up"),m.style.opacity="0",x.textContent=L??e.host.getAttribute("message")??M[Z++%M.length],E(P,1700),l.cutIn(),F.textContent="SUPER CUT-IN INTERRUPT!";let G=n.clientWidth,U=n.clientHeight;f.animate([{opacity:0},{opacity:.72,offset:.14},{opacity:.65,offset:.74},{opacity:0}],{duration:920,fill:"forwards"}),B.animate([{opacity:1,transform:"rotate(-7deg) translateX(-110%) scaleY(0.45)"},{opacity:1,transform:"rotate(-7deg) translateX(0%) scaleY(1.06)",offset:.15},{opacity:1,transform:"rotate(-7deg) translateX(2%) scaleY(1.0)",offset:.74},{opacity:0,transform:"rotate(-7deg) translateX(110%) scaleY(0.35)"}],{duration:820,easing:"cubic-bezier(0.14, 0.9, 0.25, 1)",fill:"forwards"}),H.speedLines(0,U*.45,G,U*.45,{n:18,spreadY:56,dur:640,color:"#38e4ff"}),c(n,"\u30AB\u30C3!!",{x:G*.76,y:U*.28,palette:"cyan",size:32,tilt:-14,dur:760}),setTimeout(()=>{g(),m.classList.add("up"),m.animate([{opacity:0,transform:"translateY(-38px) scale(1.08, 0.88)"},{opacity:1,transform:"translateY(4px) scale(0.98, 1.04)",offset:.52},{opacity:1,transform:"translateY(0) scale(1)"}],{duration:280,easing:"cubic-bezier(0.2, 1.5, 0.35, 1)",fill:"forwards"}),h(n,5,220),y(m);let W=a(),K=v.offsetLeft+m.offsetWidth/2,j=v.offsetTop+m.offsetHeight/2;H.ring(K,j,{r0:26,r1:155,dur:360,color:W.hex.sec,outerColor:W.hex.pri,width:7,aspect:.32}),H.bolt(v.offsetLeft+10,v.offsetTop+6,v.offsetLeft+m.offsetWidth-10,v.offsetTop+m.offsetHeight-6,{dur:280,width:2.2,midColor:W.hex.boltMid,outerColor:W.hex.boltOut,outerColorDark:W.hex.boltDark}),H.sparks(K,j,{n:18,speed:230,dur:440,colors:W.hex.sparks}),_.on=!0,N=!0,O=!1,F.textContent="Alert landed with live HDR flame border. Click \xD7 to katana-bisect it.",u(`New message: ${x.textContent}`)},580)}let L=null;function D({holdMs:z=0}={}){if(!N||O)return;e.emit("aura-dismiss"),N=!1,O=!0,_.snap(0),m.classList.remove("up");let G=a(),U=v.offsetLeft,W=v.offsetTop,K=m.offsetWidth,j=m.offsetHeight;m.getAnimations().forEach(Be=>Be.cancel());let q=m.cloneNode(!0),he=m.cloneNode(!0);q.className="toast half",he.className="toast half",q.style.opacity="1",he.style.opacity="1",q.style.clipPath="polygon(0 0, 100% 0, 100% 24%, 0 76%)",he.style.clipPath="polygon(0 76%, 100% 24%, 100% 100%, 0 100%)";let Re=t.createElement("div");Re.className="bisect-seam",m.style.opacity="0",v.append(q,he,Re),l.slash(1.28),h(n,7,260),y(n),H.slash(U+K+16,W+j*.14,U-16,W+j*.86,{dur:340,bend:-10,width:18,color:G.hex.slash,midColor:G.hex.slashMid});for(let Be of[.22,.5,.78]){let Ie=U+K*Be,Fe=W+j*(.76-Be*.52);H.sparks(Ie,Fe,{n:10,speed:235,dur:460,colors:G.hex.sparks,size:3.4})}H.glint(U+K*.52,W+j*.49,{r:30,dur:280,color:"#ffffff"}),c(n,"\u4E00\u5200\u4E21\u65AD!!",{x:U+K*.54,y:W+j+38,palette:G.sfx,size:26,tilt:-11,dur:740});let ue=540+z,ce=z>0?.18:.2,ze=z>0?.78:.22;Re.animate([{opacity:0,transform:"translateY(-50%) rotate(-10.5deg) scaleX(0.08) scaleY(1.8)"},{opacity:1,transform:"translateY(-50%) rotate(-10.5deg) scaleX(1.06) scaleY(1.25)",offset:.14},{opacity:.95,transform:"translateY(-50%) rotate(-10.5deg) scaleX(1.02) scaleY(0.95)",offset:ze},{opacity:0,transform:"translateY(-50%) rotate(-10.5deg) scaleX(1.12) scaleY(0.15)"}],{duration:ue,easing:"cubic-bezier(0.18, 0.9, 0.3, 1)",fill:"forwards"});let Ce=q.animate([{transform:"translate(0, 0) rotate(0deg)",opacity:1},{transform:"translate(-2px, -1px) rotate(0deg)",opacity:1,offset:ce},{transform:"translate(-22px, -14px) rotate(-2.4deg)",opacity:z>0?.96:.45,offset:ze},{transform:"translate(-34px, -22px) rotate(-4deg)",opacity:0}],{duration:ue,easing:"cubic-bezier(0.22, 0.85, 0.35, 1)",fill:"forwards"});he.animate([{transform:"translate(0, 0) rotate(0deg)",opacity:1},{transform:"translate(2px, 1px) rotate(0deg)",opacity:1,offset:ce},{transform:"translate(24px, 15px) rotate(2.6deg)",opacity:z>0?.96:.45,offset:ze},{transform:"translate(38px, 24px) rotate(4.2deg)",opacity:0}],{duration:ue,easing:"cubic-bezier(0.22, 0.85, 0.35, 1)",fill:"forwards"}),Ce.onfinish=()=>{q.remove(),he.remove(),Re.remove(),O=!1,F.textContent='Clean 14\xB0 katana bisect! Press "Send cut-in alert" to fire again.',u("Notification dismissed")}}(function z(G){if(requestAnimationFrame(z),N&&H.visible&&G-pe>1100+Math.random()*700){pe=G;let U=v.offsetLeft,W=v.offsetTop,K=m.offsetWidth,j=U+20+Math.random()*(K-60);H.bolt(j,W,j+42,W-6,{dur:170,width:1.5,jag:.25,anchorFlare:!1})}})(performance.now()),T.addEventListener("click",k),C.addEventListener("click",()=>D()),r.nm={get up(){return N},arrive:k,dismiss:D}})()}bridge({root:e}){this.hasAttribute("heading")&&(e.querySelector(".toast b").textContent=this.getAttribute("heading"))}get open(){return this.up}};Ee("aura-toast",et);var Kt=`
<div class="stage" id="s-meter">
  <div class="meter-wrap">
    <div class="meter" role="progressbar" aria-label="Super meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0">
      <div class="lv">LV.0</div>
      <div class="pill">
        <div class="fill"></div>
        <i class="seg" style="left:33.33%"></i>
        <i class="seg" style="left:66.66%"></i>
        <b class="num" style="left:16.66%">1</b>
        <b class="num" style="left:50%">2</b>
        <b class="num" style="left:83.33%">3</b>
      </div>
    </div>
    <div class="meter-chips" aria-label="Jump to meter level">
      <button class="chip" type="button" data-lv="replay">Replay</button>
      <button class="chip" type="button" data-lv="1">LV.1</button>
      <button class="chip" type="button" data-lv="2">LV.2</button>
      <button class="chip" type="button" data-lv="3">LV.3 Max</button>
    </div>
  </div>
</div>
<p class="line" id="l-meter">Charging super gauge. Click bar or pick a stage.</p>
`,tt=class extends Te{static key="meter";static markup=Kt;setup(e){let{document:t,soloKey:o,state:s,ELEMENTS:i,getElement:a,elStyleIdx:p,sound:l,spawnSfx:c,mountLiveSfx:S,layoutCallbacks:R,api:r,makeAura:A,makeFx:b,shake:h,flashHot:E,rgbRecoil:y,announce:u}=e;(()=>{let d=t.getElementById("s-meter"),P=d.closest(".cell"),n=d.querySelector(".meter"),f=n.querySelector(".pill"),B=n.querySelector(".fill"),v=n.querySelector(".lv"),m=t.getElementById("l-meter"),x=140,C=36,T=x+C/2,F=136,_=104,H=92,M=A(n,{mode:"flameBar",palette:"solar",height:20,speed:1.3,z:4}),Z=b(n,{z:2,bleed:140}),N=b(n,{z:7,bleed:160}),O=0,pe=100,g=0,k=e.host.hasAttribute("demo")&&(!o||o==="meter"),L=0,D=0,z=0,G=0,U=0,W=0,K=0,j=null,q=()=>Math.max(120,f.offsetWidth||n.clientWidth);function he(w,X){j&&(j.remove(),j=null),w&&(j=S(n,w,X))}let Re=[{ox:.14,a:2.32,len:84,w:5,minLv:2,kinks:[.1,-.14,.08]},{ox:.34,a:1.92,len:74,w:4.5,minLv:2,kinks:[-.09,.12,-.07]},{ox:.52,a:1.54,len:92,w:5.6,minLv:2,kinks:[.08,-.11,.1]},{ox:.68,a:1.18,len:78,w:4.8,minLv:2,kinks:[-.11,.09,-.08]},{ox:.86,a:.78,len:88,w:5.2,minLv:2,kinks:[.09,.12,-.1]},{ox:.04,a:2.75,len:105,w:6,minLv:3,kinks:[-.08,.14,-.1]},{ox:.96,a:.38,len:108,w:6,minLv:3,kinks:[.08,-.14,.1]},{ox:.24,a:2.08,len:66,w:4.2,minLv:3,kinks:[.12,-.08,.06]},{ox:.78,a:.96,len:72,w:4.4,minLv:3,kinks:[-.12,.08,-.06]},{ox:.44,a:1.72,len:64,w:4,minLv:3,kinks:[-.07,-.11,.09]},{ox:.6,a:1.34,len:68,w:4.2,minLv:3,kinks:[.07,.11,-.09]}],ue=[...Array(30)].map((w,X)=>({x:-.12+X/29*1.24+(Math.random()-.5)*.04,y:Math.random(),vy:.38+Math.random()*.65,sz:3.8+Math.random()*6.2,rot:Math.random()*6.28,rv:(Math.random()-.5)*8.5,isShard:X%3===0,col:X%3===0?"#ffdf58":X%2===0?"#ff3358":"#38e4ff",alpha:0}));function ce(w,X,oe,$,ae,{phase:V,speed:ie,color:fe,core:Se,ampY:Ae,width:Q,alpha:de}){if(de<=.01)return;let le=48,ve=oe*.001*ie+V,J=42,me=X+J*2,re=2.4;w.save(),$&&(w.globalCompositeOperation="lighter");let ne=[],we=()=>{if(ne.length<3){ne=[];return}let xe=(te,ye,Me)=>{let be=[],Pe=[];for(let se=0;se<ne.length;se++){let Oe=se/(ne.length-1),_e=Math.pow(Math.sin(Oe*Math.PI),.78),De=te*_e*.5,Ue=ne[Math.max(0,se-1)],Ne=ne[Math.min(ne.length-1,se+1)],nt=Ne[0]-Ue[0],pt=Ne[1]-Ue[1],ct=Math.hypot(nt,pt)||1,ft=-pt/ct,dt=nt/ct;be.push([ne[se][0]+ft*De,ne[se][1]+dt*De]),Pe.push([ne[se][0]-ft*De,ne[se][1]-dt*De])}w.beginPath(),w.moveTo(be[0][0],be[0][1]);for(let se=1;se<be.length;se++)w.lineTo(be[se][0],be[se][1]);for(let se=Pe.length-1;se>=0;se--)w.lineTo(Pe[se][0],Pe[se][1]);w.closePath(),w.globalAlpha=Me*de,w.fillStyle=ye,w.fill()};xe(Q*($?3.2:2.1),fe,$?.24:.22),xe(Q*1.15,fe,.86),xe(Q*.42,Se,.98),ne=[]};for(let xe=0;xe<=le;xe++){let te=xe/le,ye=Math.sin(te*Math.PI),Me=te*Math.PI*2*re-ve*6.5,be=Math.cos(Me);if(ae==="front"?be>=-.06:be<=.06){let se=-J+te*me,Oe=Math.sin(te*17-ve*14)*5.2*ye,_e=T+Math.sin(Me)*Ae*(.42+.68*ye)-ye*12+Oe;ne.push([se,_e])}else we()}we(),w.restore()}Z.addPersistent((w,X,oe)=>{let $=q(),ae=g>=3?1:g===2?.72:0;if(L+=(ae-L)*.1,L>.02){let Q=.72+.28*Math.sin(X*.012);w.save();let de=w.createRadialGradient($*.5,T+14,16,$*.5,T+24,$*.64);de.addColorStop(0,oe?`rgba(255, 110, 24, ${.28*L*Q})`:`rgba(38, 22, 48, ${.24*L})`),de.addColorStop(.55,oe?`rgba(232, 25, 74, ${.12*L})`:`rgba(232, 60, 24, ${.08*L})`),de.addColorStop(1,"rgba(0,0,0,0)"),w.fillStyle=de,w.beginPath(),w.ellipse($*.5,T+24,$*.66,56,0,0,Math.PI*2),w.fill();for(let le of Re){if(g<le.minLv)continue;let ve=le.ox*$,J=x+C-2,me=g>=3?1.12:.76,re=[[ve,J]],ne=le.a;for(let te=0;te<le.kinks.length;te++){ne+=le.kinks[te];let ye=le.len*me*(te+1)/le.kinks.length;re.push([ve+Math.cos(ne)*ye,J+Math.sin(ne)*ye*.72])}let we=[],xe=[];for(let te=0;te<re.length;te++){let ye=te/(re.length-1),Me=le.w*(g>=3?1.18:.9)*Math.pow(1-ye,1.3)*.5,be=re[te],Pe=re[Math.min(re.length-1,te+1)],se=re[Math.max(0,te-1)],Oe=Pe[0]-se[0],_e=Pe[1]-se[1],De=Math.hypot(Oe,_e)||1,Ue=-_e/De,Ne=Oe/De;we.push([be[0]+Ue*Me,be[1]+Ne*Me]),xe.push([be[0]-Ue*Me,be[1]-Ne*Me])}w.globalAlpha=L,w.fillStyle=oe?"#1a1226":"#21182c",w.beginPath(),w.moveTo(we[0][0],we[0][1]);for(let te=1;te<we.length;te++)w.lineTo(we[te][0],we[te][1]);for(let te=xe.length-1;te>=0;te--)w.lineTo(xe[te][0],xe[te][1]);w.closePath(),w.fill(),w.strokeStyle=g>=3?"#ffcb38":"#ff6a22",w.lineWidth=g>=3?1.8:1.1,w.globalAlpha=L*Q*(g>=3?.95:.65),w.beginPath(),w.moveTo(re[0][0],re[0][1]);for(let te=1;te<re.length-1;te++)w.lineTo(re[te][0],re[te][1]);w.stroke()}w.restore()}let V=g>=3?1:g===2?.45:0;if(D+=(V-D)*.1,D>.02){let Q=$*.5,de=T-12,le=g>=3?28:16,ve=Math.floor(X/70);w.save(),oe&&(w.globalCompositeOperation="lighter");for(let J=0;J<le;J++){let me=Math.sin(J*12.9898+ve*78.233)*43758.5453,re=me-Math.floor(me),ne=J/le*Math.PI*2+(re-.5)*.14,we=(148+re*48)*(Math.abs(Math.cos(ne))*.76+.54),xe=we+(44+re*54)*(g>=3?1.15:.75),ye=J%4===0?"#38e4ff":J%2===0?"#ffbe2e":oe?"#ff2a55":"#261b34";w.strokeStyle=ye,w.globalAlpha=D*(.28+.4*re)*(oe?.85:.58),w.lineWidth=1.2+re*2,w.beginPath(),w.moveTo(Q+Math.cos(ne)*we,de+Math.sin(ne)*we*.54),w.lineTo(Q+Math.cos(ne)*xe,de+Math.sin(ne)*xe*.54),w.stroke()}w.restore()}let ie=a();g>=2&&ce(w,$,X,oe,"back",{phase:0,speed:g>=3?1.45:.9,color:ie.hex.pri,core:ie.hex.light,ampY:g>=3?52:34,width:g>=3?6.2:4.2,alpha:g>=3?.9:.65}),g>=3&&ce(w,$,X,oe,"back",{phase:Math.PI,speed:-1.65,color:ie.hex.sec,core:"#ffffff",ampY:58,width:5.2,alpha:.88});let fe=g>=3?1:g===2?.85:g===1?.35:0,Se=.016,Ae=g>=3?2.35:g===2?1.45:.75;for(let Q of ue){if(Q.alpha+=(fe-Q.alpha)*.1,Q.alpha<.02)continue;Q.y+=Q.vy*Ae*Se,Q.y>1&&(Q.y=0,Q.x=-.14+Math.random()*1.28),Q.rot+=Q.rv*Ae*Se;let de=Q.x*$+Math.sin(X*.007+Q.rot)*(g>=3?11:6),le=T+58-Q.y*(g>=3?240:g===2?175:100),ve=Math.sin(Q.y*Math.PI)*Q.alpha,J=Q.sz*(g>=3?1.25:g===2?1.05:.75);if(w.save(),w.translate(de,le),w.globalAlpha=ve*(Q.isShard?.96:.92),Q.isShard){oe&&(w.globalCompositeOperation="lighter");let me=J*(g>=3?6.2:4),re=w.createLinearGradient(0,-me,0,me*.4);re.addColorStop(0,"#ffffff"),re.addColorStop(.45,Q.col),re.addColorStop(1,"rgba(255,200,50,0)"),w.fillStyle=re,w.beginPath(),w.moveTo(0,-me),w.lineTo(J*.42,0),w.lineTo(0,me*.45),w.lineTo(-J*.42,0),w.closePath(),w.fill()}else w.rotate(Q.rot),w.fillStyle=oe?"#3c3458":"#352c48",w.strokeStyle=g>=3?"#ffda48":g===2?"#ff8828":"#17121f",w.lineWidth=g>=3?1.8:1.35,w.beginPath(),w.moveTo(-J,J*.35),w.lineTo(-J*.3,-J*.85),w.lineTo(J*.9,-J*.3),w.lineTo(J*.48,J*.75),w.closePath(),w.fill(),w.stroke();w.restore()}}),N.addPersistent((w,X,oe)=>{let $=q(),ae=a();g>=2&&ce(w,$,X,oe,"front",{phase:0,speed:g>=3?1.45:.9,color:ae.hex.pri,core:ae.hex.light,ampY:g>=3?52:34,width:g>=3?6.2:4.2,alpha:g>=3?.94:.72}),g>=3&&ce(w,$,X,oe,"front",{phase:Math.PI,speed:-1.65,color:ae.hex.sec,core:"#ffffff",ampY:58,width:5.2,alpha:.92})});function ze(){let w=q();M.place(-F,-_,w+F*2,x+C+_+H,{cx:F+w/2,cy:_+T,hw:w/2,hh:C/2,r:C/2}),M.p1=F+O/100*w}R.push(ze),ze();function Ce(w=1,X="normal"){let oe=q(),$=Math.max(40,O/100*oe);for(let ae=0;ae<w;ae++){let V,ie,fe,Se,Ae=2.2,Q=230,de=.26;if(X==="ultra"||X==="wild"){let J=X==="ultra",me=Math.random();if(me<.34)V=-34+Math.random()*(oe*.36),fe=oe*.6+Math.random()*(oe*.54),ie=T+(Math.random()-.5)*(J?88:60),Se=T+(Math.random()-.5)*(J?96:66),Ae=J?2.9+Math.random()*1:2.4,Q=270,de=.28;else if(me<.62)V=12+Math.random()*(oe-24),fe=V+(Math.random()-.5)*145,ie=T+(Math.random()-.5)*24,Se=x-(J?76+Math.random()*88:54+Math.random()*54),Ae=J?2.6:2.1,Q=230,de=.31;else if(me<.84){let re=Math.random()<.5;V=re?oe-6:6,fe=re?oe+(J?82+Math.random()*56:48+Math.random()*38):-(J?82+Math.random()*56:48+Math.random()*38),ie=T+(Math.random()-.5)*20,Se=T+(Math.random()-.5)*(J?105:70),Ae=J?2.8:2.2,Q=240,de=.29}else V=24+Math.random()*(oe-48),fe=V+(Math.random()-.5)*95,ie=x+C,Se=x+C+(J?54+Math.random()*44:38+Math.random()*28),Ae=2.4,Q=220,de=.3}else{let J=65+Math.random()*145;V=Math.max(8,Math.random()*Math.max(20,$-J*.45)),fe=Math.min($+24,V+J),ie=T-6+(Math.random()-.5)*44,Se=T+(Math.random()-.5)*52}let le=a(),ve=Math.random()<.45;N.bolt(V,ie,fe,Se,{dur:Q,width:Ae,jag:de,midColor:ve?le.hex.light:le.hex.boltMid,outerColor:ve?le.hex.sec:le.hex.boltOut,outerColorDark:ve?le.hex.sec:le.hex.boltDark})}}function Be(w,X=!1){g=w;let oe=["LV.0","LV.1","LV.2","LV.3 MAX!"];if(v.textContent=oe[g]||"LV.3 MAX!",n.classList.toggle("l1",g===1),n.classList.toggle("l2",g===2),n.classList.toggle("l3",g===3),!o||o==="meter"){let ie=t.getElementById("x-steps");ie&&ie.querySelectorAll("span[data-st]").forEach(fe=>{fe.classList.toggle("on",Number(fe.dataset.st)===g)})}v.classList.remove("pop"),v.offsetWidth,g>0&&(v.classList.add("pop"),setTimeout(()=>v.classList.remove("pop"),320));let $=q(),ae=O/100*$,V=a();if(g===0){M.setPalette(V.aura),M.height=18,M.level=.35,M.speed=1.2,M.on=!1,he(null),m.textContent="Charging super gauge. Click bar or pick a stage.";return}g===1?(M.setPalette(V.aura),M.height=36,M.level=1.15,M.speed=1.55,M.on=!0,he(null),X||(l.levelUp(1),h(n,3.5,160),N.ring(ae,T,{r0:10,r1:66,dur:320,color:V.hex.sec,outerColor:V.hex.pri,width:6.5}),N.glint(ae,T,{r:26,dur:240,color:V.hex.light}),Ce(1,"normal"),N.sparks(ae,T,{n:14,speed:210,dur:400,dir:-Math.PI*.72,spread:1.5,colors:V.hex.sparks}),c(n,"\u30B4\u30C3!",{x:ae+18,y:x-42,palette:V.sfx,size:22,tilt:-10,dur:580})),m.textContent=`LV.1 \u2014 ${V.label} ki ignited.`):g===2?(M.setPalette(V.aura),M.height=74,M.level=2.28,M.speed=2.3,M.on=!0,he("\u30B4\u30B4\u30B4\u30C3!",{x:$*.78,y:x-68,palette:V.sfx,size:26,tilt:-9,tremble:1.8}),X||(E(P,1200),l.levelUp(2),l.unleash(),h(d,10,300),N.impactFrame(ae,T,{rMax:165,spikes:28,dur:420,colors:[V.hex.pri,V.hex.sec,V.hex.light,"#ffffff"]}),N.ring(ae,T,{r0:16,r1:156,dur:400,color:V.hex.sec,outerColor:V.hex.pri,width:9.5}),N.ring(ae,T,{r0:20,r1:148,dur:350,color:V.hex.light,outerColor:V.hex.pri,width:6,aspect:.36,tilt:-.18}),Ce(5,"wild"),N.sparks(ae,T,{n:34,speed:320,dur:560,debris:!0,size:4.8,colors:V.hex.sparks}),c(n,"\u30D0\u30C1\u30D0\u30C1\u30C3!!",{x:Math.min($-50,ae),y:x-92,palette:V.sfx,size:29,tilt:-11,dur:820})),m.textContent="LV.2 \u2014 Ground cracking, plasma ribbons & lightning storm!"):g===3&&(M.setPalette(V.aura),M.height=98,M.level=3,M.speed=3,M.on=!0,he("\u6975\u30FB\u9650\u754C\u7A81\u7834!!",{x:$*.74,y:x-74,palette:V.id==="solar"?"overdrive":V.sfx,size:29,tilt:-10,tremble:2.8}),K=performance.now()-480,X||(E(P,1600),l.levelUp(3),h(d,16,440),y(n),N.impactFrame($*.5,T,{rMax:250,spikes:36,dur:500,colors:[V.hex.pri,V.hex.sec,V.hex.light,"#ffffff"]}),N.ring($*.5,T,{r0:24,r1:238,dur:520,color:V.hex.sec,outerColor:V.hex.pri,width:13}),N.ring($*.5,T,{r0:28,r1:228,dur:470,color:V.hex.light,outerColor:V.hex.pri,width:8.5,aspect:.3,tilt:-.16}),N.ring($*.5,T,{r0:22,r1:205,dur:420,color:"#ffffff",outerColor:"#ff9618",width:6.5,aspect:.32,tilt:.2}),N.ring($*.5,T,{r0:14,r1:165,dur:340,color:"#d09eff",outerColor:"#622ae8",width:5,aspect:.45,tilt:0}),Ce(10,"ultra"),N.sparks($*.5,T,{n:58,speed:425,dur:720,debris:!0,size:5.6}),c(n,"\u30AD\u30A3\u30A3\u30A3\u30F3!!",{x:$*.52,y:18,palette:"impact",size:38,tilt:-12,dur:1050})),m.textContent="LV.3 MAX \u2014 Full overdrive aura, plasma storm & shockwaves!",u("Super meter reached Level 3 Maximum Overdrive"))}function Ie(w,X=!1){O=Math.max(0,Math.min(100,w)),B.style.width=O.toFixed(2)+"%",n.setAttribute("aria-valuenow",String(Math.round(O)));let oe=q();if(M.p1=F+O/100*oe,M.p2=k&&O<99.5?.65:g>=2?.05:.14,M.p3=k&&O<99.5?1.25:g>=3?1.5:g===2?1.05:.35,O>5&&!M.target&&(M.on=!0),O>=66.6&&O<99.8){let ae=(O-66.6)/33.2;M.height=74+ae*24,M.level=2.28+ae*.7,M.speed=2.3+ae*.68}else if(O>=33.3&&O<66.6){let ae=(O-33.3)/33.3;M.height=36+ae*28,M.level=1.15+ae*.85,M.speed=1.55+ae*.55}let $=O>=99.8?3:O>=66.6?2:O>=33.3?1:0;$!==g&&Be($,X)}function Fe(){k=!0,pe=100,g=-1,L=0,D=0,he(null),Ie(0,!0),Be(0,!0),M.snap(0)}function rt(w){k=!1;let oe={1:42,2:78,3:100}[w]??100;pe=oe,g=w-1,Ie(oe,!1)}n.addEventListener("click",Fe),n.addEventListener("keydown",w=>{(w.key==="Enter"||w.key===" ")&&(w.preventDefault(),Fe())}),d.querySelectorAll(".meter-chips .chip[data-lv]").forEach(w=>{w.addEventListener("click",()=>{let X=w.dataset.lv;X==="replay"?Fe():rt(+X)})});let st=[{txt:"\u30D0\u30EA\u30D0\u30EA\u30C3!",pal:"cyan"},{txt:"\u30B4\u30B4\u30B4\u30B4!!",pal:"solar"},{txt:"\u30D0\u30C1\u30C3!",pal:"cyan"},{txt:"\u30C9\u30C9\u30C9\u30C3!",pal:"overdrive"}],it=0,lt=performance.now();(function w(X){requestAnimationFrame(w);let oe=Math.min(.05,(X-lt)/1e3);lt=X;let $=q();if(k&&O<pe){let ae=O<33||O<66?28:26;if(Ie(O+ae*oe,!1),O>=100&&(k=!1),O>58&&O<99.5&&X-W>140){W=X;let V=O/100*$;N.ring(V,T,{r0:82,r1:14,dur:200,color:"#ffdf6b",outerColor:"#e8194a",width:4}),Ce(O>72?2:1,O>72?"wild":"normal")}}if(M.visible&&g>=1){let ae=g>=3?115:g===2?230:950;if(X-z>ae+Math.random()*(g>=3?95:g===2?190:450)&&(z=X,g>=3?Ce(Math.random()<.5?3:4,"ultra"):g===2?Ce(2,"wild"):Ce(1,"normal")),g>=2&&X-G>(g>=3?75:150)){G=X;let ie=O/100*$;N.sparks(8+Math.random()*Math.max(40,ie-16),x+6,{n:g>=3?6:3,speed:g>=3?250:175,dur:520,dir:-Math.PI/2,spread:1.55,colors:["#ffffff","#ffdf6b","#ff2855","#38e4ff"],gravity:-95,size:g>=3?3.5:2.8})}if(g>=3&&X-K>1350){K=X;let ie=st[it++%st.length],fe=it%2===0;c(n,ie.txt,{x:fe?$*.14:$*.9,y:fe?x-94:x-32,palette:ie.pal,size:21,tilt:fe?-13:9,dur:760})}let V=g>=3?660:1150;if(g>=2&&X-U>V){U=X;let ie=$*(.2+Math.random()*.6);N.ring(ie,T,{r0:26,r1:g>=3?190:122,dur:440,color:g>=3&&Math.random()<.4?"#66e4ff":"#ffdf6b",outerColor:g>=3?"#e8194a":"#ff8c18",width:g>=3?6:4.2,aspect:.34,tilt:(Math.random()-.5)*.24}),N.glint(ie,x,{r:g>=3?34:24,dur:240,color:"#66e4ff"})}}})(performance.now()),r.meter={get progress(){return O},get level(){return g},replay:Fe,setLevel:rt,set(w){k=!1,pe=w*100,Ie(pe,!1)}},r.sound=l})()}bridge({root:e}){let t=e.querySelector(".meter");this.getAttribute("label")&&t.setAttribute("aria-label",this.getAttribute("label")),this.hasAttribute("value")&&this.set(+this.getAttribute("value")/100)}get value(){return this.progress??0}set value(e){this.set(Math.max(0,Math.min(100,+e))/100)}};Ee("aura-meter",tt);var Yt=`
<div class="stage" id="s-ki">
  <div class="ki">
    <div class="ki-combo" aria-hidden="true">
      <span class="kc-lbl">COMBO</span>
      <b class="kc-num">00</b>
      <span class="kc-hits">HITS!</span>
    </div>
    <input type="text" placeholder="Enter command (press Enter)" aria-label="Battle command" autocomplete="off" spellcheck="false">
  </div>
</div>
<p class="line" id="l-ki">Focus to ignite ki aura &amp; levitate debris; type for caret sparks.</p>
`,ot=class extends Te{static key="ki";static markup=Yt;setup(e){let{document:t,soloKey:o,state:s,ELEMENTS:i,getElement:a,elStyleIdx:p,sound:l,spawnSfx:c,mountLiveSfx:S,layoutCallbacks:R,api:r,makeAura:A,makeFx:b,shake:h,flashHot:E,rgbRecoil:y,announce:u}=e;(()=>{let d=t.getElementById("s-ki"),P=d.closest(".cell"),n=d.querySelector(".ki"),f=n.querySelector("input"),B=n.querySelector(".ki-combo"),v=B?.querySelector(".kc-num"),m=t.getElementById("l-ki"),x=A(n,{mode:"kiAura",palette:"solar",height:54,speed:1.5,z:2}),C=b(n,{z:3,bleed:32}),T=b(n,{z:7,bleed:96}),F=t.createElement("canvas").getContext("2d"),_=!1,H=0,M=0,Z=null;function N(k,{pop:L=!0,finisher:D=!1}={}){if(M=Math.max(0,Math.min(99,k)),!(!B||!v)){if(M<=0){B.classList.remove("show","pop","finisher"),x.level=_?.82:.4;return}v.textContent=String(M).padStart(2,"0"),B.classList.add("show"),B.classList.toggle("finisher",D),x.level=Math.min(1.85,.85+M*.085),x.speed=1.45+Math.min(1.1,M*.08),L&&(B.classList.remove("pop"),B.offsetWidth,B.classList.add("pop"),clearTimeout(B._popTimer),B._popTimer=setTimeout(()=>B.classList.remove("pop"),140))}}let O=[...Array(11)].map((k,L)=>({x:-.04+L/10*1.08+(Math.random()-.5)*.05,y:Math.random(),vy:.24+Math.random()*.28,sz:3.5+Math.random()*4.2,rot:Math.random()*6.28,rv:(Math.random()-.5)*3.5,alpha:0}));C.addPersistent((k,L,D)=>{let G=f.offsetWidth,U=f.offsetLeft,W=f.offsetTop,K=f.offsetHeight,j=!1;for(let q of O){if(q.alpha+=((_?1:0)-q.alpha)*.1,q.alpha<.02)continue;j=!0,q.y+=q.vy*.016,q.y>1&&(q.y=0),q.rot+=q.rv*.016;let he=U+q.x*G+Math.sin(L*.004+q.rot)*4,Re=W+K+10-q.y*(K+74),ue=Math.sin(q.y*Math.PI)*q.alpha,ce=q.sz;k.save(),k.translate(he,Re),k.rotate(q.rot),k.globalAlpha=ue*.9,k.fillStyle=D?"#4c4668":"#352e45",k.strokeStyle=D?"#ffbe2e":"#17121f",k.lineWidth=1.2,k.beginPath(),k.moveTo(-ce,ce*.4),k.lineTo(-ce*.3,-ce*.75),k.lineTo(ce*.85,-ce*.35),k.lineTo(ce*.5,ce*.7),k.closePath(),k.fill(),k.stroke(),k.restore()}if(_&&L-H>520+Math.random()*500){H=L;let q=Math.random()<.5?U+4:U+G-4;T.bolt(q,W+K-4,q+(q<U+G/2?-18:18),W-28,{dur:200,width:1.7,jag:.28,anchorFlare:!1})}});function pe(){x.place(f.offsetLeft-28,f.offsetTop-82,f.offsetWidth+28*2,f.offsetHeight+82+20,{cx:28+f.offsetWidth/2,cy:82+f.offsetHeight/2,hw:f.offsetWidth/2,hh:f.offsetHeight/2,r:12})}R.push(pe),pe();function g(){let k=getComputedStyle(f);F.font=`${k.fontWeight} ${k.fontSize} ${k.fontFamily}`;let L=f.value.slice(0,f.selectionStart??f.value.length),D=F.measureText(L).width;return f.offsetLeft+Math.min(f.offsetWidth-18,16+D)}f.addEventListener("focus",()=>{_=!0,pe(),x.level=Math.max(.85,.85+M*.08),x.on=!0,E(P,900);let k=f.offsetLeft+f.offsetWidth/2,L=f.offsetTop+f.offsetHeight/2,D=a();T.ring(k,L,{r0:28,r1:112,dur:320,color:D.hex.sec,outerColor:D.hex.pri,width:5.5,aspect:.34}),l.crackle(.95),m.textContent="KI CHARGING \u2014 type to build combo hits, press Enter for Finisher!"}),f.addEventListener("blur",()=>{_=!1,x.on=!1,m.textContent="Power lowered. Focus again to ignite ki."}),f.addEventListener("input",()=>{let k=g(),L=f.offsetTop+f.offsetHeight/2,D=a(),z=f.value.length;if(clearTimeout(Z),z===0)N(0,{pop:!1});else{let G=Math.max(M+1,z);N(G,{pop:!0,finisher:!1}),l.comboTick(G),T.glint(k,L,{r:17,dur:185,color:D.hex.sec}),T.sparks(k,L,{n:7,speed:145,dur:270,colors:D.hex.sparks,gravity:55,size:2.8}),G>=5&&G%5===0&&T.ring(k,L,{r0:6,r1:38,dur:240,color:D.hex.sec,outerColor:D.hex.pri,width:4.5}),m.textContent=`${String(G).padStart(2,"0")} HIT COMBO! Press Enter to detonate Finisher.`,Z=setTimeout(()=>{_||N(0,{pop:!1})},4500)}}),f.addEventListener("keydown",k=>{if(k.key==="Enter"){e.emit("aura-submit",f.value);let L=f.value.trim()||"FINISHER",D=f.offsetLeft+f.offsetWidth/2,z=f.offsetTop+f.offsetHeight/2,G=a(),U=Math.max(1,M||L.length);N(U,{pop:!0,finisher:!0}),E(P,1200),l.unleash(),h(n,8,280),y(n),T.impactFrame(D,z,{rMax:118,spikes:26,dur:390,colors:G.hex.sparks}),T.ring(D,z,{r0:24,r1:152,dur:400,color:G.hex.sec,outerColor:G.hex.pri,width:8.5,aspect:.36}),T.slash(f.offsetLeft-14,z+8,f.offsetLeft+f.offsetWidth+14,z-10,{dur:280,bend:-16,width:15,color:G.hex.slash,midColor:G.hex.slashMid}),T.sparks(D,z,{n:24,speed:270,dur:480,debris:!0,colors:G.hex.sparks}),c(n,U>=5?"\u6975\u30FB\u767A\u52D5!!":"\u30B4\u30B4\u30B4\u30C3!",{x:D-32,y:f.offsetTop-26,palette:G.sfx,size:25,tilt:-9,dur:820}),m.textContent=`COMBO FINISHER (${U} HITS) \xB7 "${L}"!`,u(`Combo finisher executed ${L} with ${U} hits`)}}),r.ki={focus:()=>f.focus(),blur:()=>f.blur(),type:(k,{finish:L=!1}={})=>{f.focus(),M=0,f.value="";for(let D=0;D<k.length;D++)f.value=k.slice(0,D+1),f.dispatchEvent(new Event("input"));L&&f.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:!0}))},execute:k=>{f.focus(),M=Math.max(0,(k?.length||1)-1),f.value=k,f.dispatchEvent(new Event("input")),f.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:!0}))}}})()}bridge({root:e}){let t=this._input=e.querySelector("input");this.hasAttribute("placeholder")&&(t.placeholder=this.getAttribute("placeholder")),this.getAttribute("label")&&t.setAttribute("aria-label",this.getAttribute("label")),this.hasAttribute("value")&&(t.value=this.getAttribute("value"))}get value(){return this._input.value}set value(e){this._input.value=String(e??"")}};Ee("aura-input",ot);var $t=`
<div class="stage" id="s-tabs">
  <div class="tabs-wrap">
    <div class="tabs" role="tablist" aria-label="Battle stance">
      <span class="tab-slider" aria-hidden="true"></span>
      <button role="tab" aria-selected="true" id="tab-1" data-stance="flame">Form 1</button>
      <button role="tab" aria-selected="false" tabindex="-1" id="tab-2" data-stance="volt">Form 2</button>
      <button role="tab" aria-selected="false" tabindex="-1" id="tab-3" data-stance="void">Form 3</button>
      <button role="tab" aria-selected="false" tabindex="-1" id="tab-4" data-stance="flame">Form 4</button>
    </div>
    <div class="tabpanel" role="tabpanel" aria-labelledby="tab-1">Flame Stance \u2014 relentless solar pressure.</div>
  </div>
</div>
<p class="line" id="l-tabs">Switch forms to launch a tag-in crescent slash.</p>
`,at=class extends Te{static key="tabs";static markup=$t;setup(e){let{document:t,soloKey:o,state:s,ELEMENTS:i,getElement:a,elStyleIdx:p,sound:l,spawnSfx:c,mountLiveSfx:S,layoutCallbacks:R,api:r,makeAura:A,makeFx:b,shake:h,flashHot:E,rgbRecoil:y,announce:u}=e;(()=>{let d=t.getElementById("s-tabs"),P=d.closest(".cell"),n=d.querySelector(".tabs-wrap"),f=n.querySelector(".tabs"),B=f?.querySelector(".tab-slider"),v=[...n.querySelectorAll('[role="tab"]')],m=n.querySelector('[role="tabpanel"]'),x=t.getElementById("l-tabs"),C=A(n,{mode:"kiAura",palette:"solar",height:34,speed:1.4,z:1}),T=A(n,{mode:"brushRibbon",palette:"arcane",speed:1.55,z:2}),F=b(n,{z:8,bleed:32}),_=.2,H={flame:{pal:"solar",col:"#e8194a",mid:"#ffbe2e",sfx:"solar",copy:"Flame Stance \u2014 relentless solar pressure."},volt:{pal:"volt",col:"#2542e8",mid:"#38e4ff",sfx:"cyan",copy:"Volt Stance \u2014 hyper-velocity counter frames."},void:{pal:"arcane",col:"#5b2ae6",mid:"#c878ff",sfx:"arcane",copy:"Void Stance \u2014 phantom guard-break mixups."}},M=0;function Z(k){!B||!k||(B.style.left=`${k.offsetLeft}px`,B.style.width=`${k.offsetWidth}px`)}function N(k,L,D){if(!f||!k||!L||k===L)return;let z=k.offsetLeft,G=k.offsetWidth,U=L.offsetLeft,W=L.offsetWidth,K=[D.hex.pri,D.hex.sec,"#38ecff"];for(let j=0;j<3;j++){let q=(j+1)/4,he=z+(U-z)*q,Re=G+(W-G)*q,ue=t.createElement("span");ue.className="tab-ghost",ue.style.left=`${he}px`,ue.style.width=`${Re}px`,ue.style.background=K[j%K.length],ue.style.boxShadow=`0 0 18px ${K[j%K.length]}`,f.appendChild(ue);let ce=ue.animate([{opacity:.72-j*.14,transform:`scaleX(1.08) translateX(${(U>z?-6:6)*(3-j)}px)`},{opacity:0,transform:"scaleX(0.92) translateX(0px)"}],{duration:280+j*55,delay:j*24,easing:"cubic-bezier(0.2, 0.85, 0.35, 1)",fill:"forwards"});ce.onfinish=()=>ue.remove()}}function O(k){let L=n.getBoundingClientRect(),D=k.getBoundingClientRect();return{x:D.left-L.left+D.width/2,y:D.top-L.top+D.height/2,w:D.width,h:D.height,left:D.left-L.left,top:D.top-L.top}}function pe(){let k=v[M];Z(k);let L=O(k),D=32,z=68;if(C.place(L.left-D,L.top-z,L.w+D*2,L.h+z+14,{cx:D+L.w/2,cy:z+L.h/2,hw:L.w/2-2,hh:L.h/2-2,r:10}),f){let U=O(f),W=64,K=58;T.place(U.left-W,U.top-K,U.w+W*2,U.h+K*2,{cx:W+U.w/2,cy:K+U.h/2,hw:U.w/2-2,hh:U.h/2-2,r:16})}}R.push(pe),pe(),C.snap(1),T.level=o?.8:.56,T.p2=p(s.el),T.snap(1),function k(){requestAnimationFrame(k),_*=.92,T.p1=_;let L=o?.8:.56;T.level=L+_*.62}();function g(k,L=!0){if(k===M&&L)return;let D=v[M],z=v[k],G=H[z.dataset.stance]||H.flame;v.forEach((j,q)=>{j.setAttribute("aria-selected",String(q===k)),j.tabIndex=q===k?0:-1}),m.textContent=e.host._panels?.[k]??G.copy,m.setAttribute("aria-labelledby",z.id);let U=O(D),W=a();M=k,C.setPalette(W.aura),pe();let K=O(z);if(L){_=1,E(P,750),y(f),N(D,z,W),l.slash(k===1?1.2:k===2?.9:1.05);let j=K.x>=U.x;F.slash(U.x,U.y+4,K.x,K.y-4,{dur:290,bend:j?-34:34,width:18,color:W.hex.slash,midColor:W.hex.slashMid}),F.glint(K.x,K.y-8,{r:26,dur:260,color:W.hex.sec,delay:75}),F.sparks(K.x,K.y-4,{n:16,speed:215,dur:420,colors:W.hex.sparks,delay:70}),(z.dataset.stance==="volt"||W.id==="thunder")&&F.bolt(U.x,U.y,K.x,K.y,{dur:220,width:2.2,midColor:W.hex.boltMid,outerColor:W.hex.boltOut,outerColorDark:W.hex.boltDark}),c(n,"\u30B6\u30F3\u30C3!",{x:K.x,y:K.y-46,palette:W.sfx,size:23,tilt:j?-10:9,dur:640}),x.textContent=`Tagged into ${z.textContent} (${W.label.toUpperCase()} stance active).`,u(`${z.textContent} selected`)}}v.forEach((k,L)=>{k.addEventListener("click",()=>g(L,!0)),k.addEventListener("keydown",D=>{if(D.key==="ArrowRight"){D.preventDefault();let z=(L+1)%v.length;v[z].focus(),g(z,!0)}if(D.key==="ArrowLeft"){D.preventDefault();let z=(L+v.length-1)%v.length;v[z].focus(),g(z,!0)}})}),r.tabs={select:k=>g(k,!0)}})()}bridge({root:e,emit:t}){let o=this._tabs=[...e.querySelectorAll("[role=tab]")],s=(this.getAttribute("tabs")||"").split("|").map(a=>a.trim());o.forEach((a,p)=>{s[p]&&(a.textContent=s[p])});let i=this.getAttribute("panels");i&&(this._panels=i.split("|").map(a=>a.trim()),e.querySelector("[role=tabpanel]").textContent=this._panels[0]);for(let a of o)new MutationObserver(()=>{a.getAttribute("aria-selected")==="true"&&t("change",this.selected)}).observe(a,{attributes:!0,attributeFilter:["aria-selected"]})}get selected(){return this._tabs.findIndex(e=>e.getAttribute("aria-selected")==="true")}set selected(e){this.select(+e)}};Ee("aura-tabs",at);
