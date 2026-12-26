/**
 * HeritageLens Backend — Virtual Tour Configuration
 * -------------------------------------------------
 * Mirrors `js/tour/tour-config.js` 1:1 with root-relative `/assets/...` paths
 * so the frontend Virtual Tour receives every expected setting from `GET /api/tour`.
 */

export const TOUR_CONFIG = Object.freeze({
  scene: {
    mode: 'night-rain',
    templeHeight: 12,
    modelYawDeg: -90,
    fogEnabled: true,
    nightMoonDir: [0.39, 0.39, -1],
    nightMoonRadius: 0.024,
    nightMoonGlow: 0.3,
    nightStarDensity: 0.18,
    nightStarIntensity: 1.0,
    dawnSunDir: [-0.56, 0.21, -1],
    sunSize: 1.0,
  },

  camera: {
    fov: 62,
    eyeHeight: 1.6,
    near: 0.05,
    far: 400,
  },

  look: {
    tiltEnabled: true,
    initialPitch: 0.16,
    dragSensitivity: 0.0032,
    pitchLimit: 1.15,
    smoothing: 0.16,
    tiltDeadbandDeg: 0.7,
    tiltSmoothing: 0.28,
  },

  move: {
    mode: 'waypoint',
    glideSeconds: 1.15,
    startIndex: 0,
    waypoints: [
      { name: 'Front approach', position: [0, 0, 17] },
      { name: 'The steps',      position: [0, 0, 11] },
      { name: 'North corner',   position: [15, 0, 13] },
      { name: 'East side',      position: [20, 0, 0] },
      { name: 'South corner',   position: [14, 0, -15] },
    ],
    walk: {
      engine: 'auto',
      minTempleDist: 8,
      maxRadius: 40,
      strideLength: 1.6,
      stepThreshold: 11.5,
      stepMinIntervalMs: 300,
      stepGlide: 6,
      directional: true,
      dirDeadzone: 0.05,
      speed: 6,
      accel: 9,
      joystickSize: 120,
    },
  },

  ar: {
    enabled: true,
    placeDistance: 4,
    templeHeight: 2.4,
  },

  audio: {
    enabled: true,
  },

  life: {
    enabled: true,
    innerRadius: 9,
    areaRadius: 34,
    pigeons: {
      enabled: true,
      count: { low: 3, mid: 6, high: 10 },
      fleeRadius: 6,
      fleeSpeed: 12,
      scatterHeight: [6, 12],
      groundSpeed: 0.6,
      sizeScale: 2.35,
      model: '/assets/models/pigeon.glb',
      modelTargetSize: 0.35,
      modelScale: 1.0,
      modelYawDeg: 0,
      clips: {
        idle: 'idle,peck,stand,eat',
        walk: 'walk,ground,strut',
        fly: 'fly,flap,takeoff',
      },
    },
    people: {
      enabled: true,
      count: { low: 1, mid: 2, high: 3 },
      walkSpeed: 1.1,
    },
  },

  surroundings: {
    enabled: true,
    model: '/assets/models/surrounding.glb',
    defaultSize: 8,
    defaultRotationDeg: 0,
    collisionScale: 1.0,
    // Asymmetric placement keeps the main sightlines clear of repeated silhouettes.
    instances: [
      { position: [-24, -15], size: 9, rotationDeg: 49 },
      { position: [16, -25], size: 7.2, rotationDeg: -28 },
      { position: [32, 8], size: 10, rotationDeg: -96 },
      { position: [-21, 23], size: 7.6, rotationDeg: 131, detailOnly: true },
      { position: [12, 33], size: 8.4, rotationDeg: 205, detailOnly: true },
    ],
  },
})
