// Coordinates in metres on the two scans, before the head joint rotates.
// Work in this space because UV seams run through the eyes and brows.
export const visitorFace = /* glsl */ `
  uniform float blink;
  vec3 eyelids(vec3 p, vec3 color) {
    #ifdef HAKU_PATASI
      vec2 center = vec2(p.x < 0. ? -.027 : .041, 1.4435);
      vec3 skin = vec3(.39, .143, .074);
      if (p.z < .036) return color;
    #else
      vec2 center = vec2(p.x < 0. ? -.035 : .034, 1.6405);
      vec3 skin = vec3(.332, .139, .082);
      if (p.z < .055) return color;
    #endif
    vec2 eye = (p.xy - center) / vec2(.0175, .008);
    if (abs(eye.x) > 1.25 || abs(eye.y) > 1.45) return color;

    // The upper lid sweeps down, meeting a slightly raised lower lid.
    float arch = 1. - eye.x * eye.x;
    float y = eye.y - sign(center.x) * eye.x * .12;
    float lash = mix(.74, -.44, blink) * arch;
    float mask = (1. - smoothstep(.92, 1.21, length(vec2(eye.x, y * .84))));
    float lid = smoothstep(-.12, .08, y - lash) + 1. - smoothstep(-.12, .05, y + .44 * arch);
    float line = 1. - smoothstep(.012, .18, abs(y - lash));
    vec3 folded = skin * (.93 + .16 * arch - .14 * y);
    folded *= 1. - .78 * line;
    color = mix(color, folded, mask * min(lid + line, 1.) * smoothstep(.0, .38, blink));

    // Keep the glint inside the exposed iris. Modulate the albedo so it
    // receives the same scene lighting and shadowing as the rest of the eye.
    vec2 iris = eye * vec2(2.18, 1.);
    float glint = 1. - smoothstep(.035, .185, length(iris - vec2(-.19, .18)));
    float visible = smoothstep(.0, .16, lash - y) * (1. - smoothstep(.25, .8, blink));
    return color + vec3(.38, .33, .29) * glint * visible;
  }
`;
