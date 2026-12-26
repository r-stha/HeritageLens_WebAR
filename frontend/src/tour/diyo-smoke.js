// A narrow strip follows the plume in world space. As the smoke rises its
// centre drifts with the breeze and its translucent edges roll into wisps.
export const smokeVertex = /* glsl */ `
  attribute vec4 motion;
  attribute vec2 drift;
  uniform float time;
  varying vec2 plume;
  varying float seed;
  void main() {
    float h = uv.y;
    seed = drift.x;
    float age = h * 1.75;
    float flow = time - age;
    float wind = sin(2.7 * flow + drift.y);
    vec2 tip = motion.xy * .84;
    vec2 sway = vec2(wind, .6 * sin(2.1 * flow + seed));
    vec2 curl = vec2(sin(5.4 * flow + seed), cos(4.8 * flow - seed));
    vec2 centre = mix(tip, .034 * sway, smoothstep(.0, .28, h))
      + h * (.12 * sway + .059 * curl);
    float rise = .061 + mix(motion.z, .222, smoothstep(.0, .25, h)) * .83 + h * .79;
    vec3 p = vec3(centre.x, rise, centre.y);
    // Face the active camera, including the one used for puddle reflections.
    vec2 right = normalize(vec2(viewMatrix[0].x, viewMatrix[2].x));
    plume = vec2(uv.x * 2. - 1., h);
    p.xz += right * plume.x * (.038 + .166 * h);
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.);
  }
`;

export const smokeFragment = /* glsl */ `
  varying vec2 plume;
  varying float seed;
  uniform float time, strength;

  void main() {
    float h = plume.y;
    float phase = h * 16. - time * 8. + seed;
    float turn = sin(phase) + .55 * sin(phase * 2. + seed);
    float x = plume.x + (.09 + .16 * h) * turn;
    float core = exp(-12. * x * x);
    float edge = x - .42 * sin(phase * .5 + seed);
    float wisp = exp(-42. * edge * edge);
    float density = mix(core, .34 * core + .66 * wisp, smoothstep(.03, .57, h));
    density *= .69 + .22 * sin(phase * .5) + .09 * cos(phase * 3. + x * 7.);
    density *= smoothstep(.0, .10, h) * (1. - smoothstep(.14, 1., h));
    density *= 1. - smoothstep(.67, 1., abs(plume.x));
    vec3 smoke = mix(vec3(.80, .41, .17), vec3(.28, .30, .34), smoothstep(.0, .40, h));
    gl_FragColor = vec4(smoke, .18 * density * strength);
    #include <colorspace_fragment>
  }
`;
