export const CONFIG = {
  GAME_NAME: 'Clashroom',

  // Health and damage
  MAX_HP: 1000,
  DAMAGE: { head: 200, torso: 100, arm: 80, leg: 50 },

  // Weapon
  MAG_SIZE: 30,
  FIRE_INTERVAL_MS: 150,      // ~6.6 shots per second while FIRE is held
  RELOAD_MS: 2000,
  AIM_ZOOM: 1.8,

  // Match
  MIN_PLAYERS: 2,             // set to 4 if you want to force 4+ players
  MAX_PLAYERS: 10,
  COUNTDOWN_SECONDS: 3,
  MATCH_SECONDS: 300,         // when time runs out, highest health wins
  DISCONNECT_GRACE_MS: 30000, // a player who drops out is eliminated after this

  // Shirt colour matching (CIELAB distance, lower = stricter)
  COLOR_MATCH_MAX: 30,        // max distance to count as a player's shirt
  COLOR_TOO_CLOSE: 20,        // lobby warns when two shirts are closer than this
  TRACK_KEEP_MS: 1500,        // keep a person's identity this long when the shirt is hidden

  // Detection
  MAX_POSES: 4,
  DETECT_INTERVAL_MS: 40,
  VISIBILITY_MIN: 0.4,

  // Networking
  PEER_PREFIX: 'clashroom-v1-',
  CODE_LENGTH: 5,
  CODE_ALPHABET: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',

  // Libraries
  MEDIAPIPE_URL: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/vision_bundle.mjs',
  MEDIAPIPE_WASM: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm',
  POSE_MODEL_URL: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
};
