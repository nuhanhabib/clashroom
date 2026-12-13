export const CONFIG = {
  GAME_NAME: 'Clashroom',

  // Health and damage
  MAX_HP: 1000,
  DAMAGE: { head: 200, torso: 100, arm: 80, leg: 50 },
  REGEN_DELAY_MS: 5000,       // health starts refilling after this long without being hit
  REGEN_PER_SEC: 25,          // health refilled per second (set 0 to turn off)

  // Rifle
  MAG_SIZE: 30,
  FIRE_INTERVAL_MS: 120,      // ~8 shots per second while FIRE is held
  RELOAD_MS: 1300,
  AIM_ZOOM: 1.8,

  // Grenade ("boom")
  GRENADES: 3,                // grenades at the start of a match
  GRENADE_RECHARGE_MS: 30000, // one grenade comes back every 30 s (up to the max)
  GRENADE_FUSE_MS: 1000,      // time from throw to explosion
  GRENADE_MAX_DMG: 300,       // damage at the centre of the blast
  GRENADE_MIN_DMG: 100,       // damage at the edge of the blast
  GRENADE_RADIUS: 0.45,       // blast size, as a fraction of the screen width

  // Match
  MIN_PLAYERS: 2,             // set to 4 if you want to force 4+ players
  MAX_PLAYERS: 10,
  COUNTDOWN_SECONDS: 3,
  MATCH_SECONDS: 300,         // when time runs out, highest health wins
  DISCONNECT_GRACE_MS: 30000, // a player who drops out is eliminated after this

  // Aim help: how far outside a body part (in body-widths) still counts as a hit
  AIM_ASSIST: 0.18,
  HEAD_ASSIST: 0.05,
  STICKY_TARGET_MS: 180,      // a target that just left the crosshair still counts this long

  // Shirt colour matching (CIELAB distance, lower = stricter)
  COLOR_MATCH_MAX: 38,        // max distance to count as a player's shirt
  COLOR_MARGIN: 6,            // best match must beat the second-best by this much
  COLOR_TOO_CLOSE: 20,        // lobby warns when two shirts are closer than this
  COLOR_LEARN: 0.15,          // how fast each phone adapts to its own camera's colours
  TRACK_KEEP_MS: 1500,        // keep a person's identity this long when the shirt is hidden

  // Detection
  MAX_POSES: 4,
  DETECT_INTERVAL_MS: 30,
  VISIBILITY_MIN: 0.35,

  // Networking
  PEER_PREFIX: 'clashroom-v1-',
  CODE_LENGTH: 5,
  CODE_ALPHABET: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',

  // Libraries
  MEDIAPIPE_URL: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/vision_bundle.mjs',
  MEDIAPIPE_WASM: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm',
  // "full" is more accurate; "lite" is used if the phone can't run the full model on its GPU.
  POSE_MODEL_FULL: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
  POSE_MODEL_LITE: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
};
