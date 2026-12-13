# Clashroom

![Clashroom](icons/logo-512.png)

**One room. Multiple rivals. One winner.**

A real-life multiplayer shooting game that runs in your phone's browser.
Your phone's camera is the gun: point it at another player, press **FIRE**, and the game works out who you hit and where by looking at their body and the colour of their shirt.

- 2–10 players, joined with a 5-letter room code
- Every player starts with **1000 HP**
- Damage per hit: **head 200 · body 80 · arm/hand 50 · leg 50**. Nothing else does damage
- Health slowly refills after 5 seconds without being hit
- Rifle: 30-round magazine, fast 1.3-second reload (automatic when empty, or tap reload any time)
- **Grenade**: 3 per match, one comes back every 30 seconds. It explodes 1 second after you throw it and hits every player near the centre of your screen (100–300 damage)
- AIM button zooms in with a red-dot sight
- Two detectors check every target: a body-point model (head, shoulders, arms, legs) and a person detector, so chairs, computers and other objects can't be hit
- 3D rifle with gloved hands, red-dot sight, recoil, muzzle flash and reload animation
- Live health of every player, kill feed, damage numbers on every hit, hit markers, a red screen edge when you land several hits in a row, vibration when you're hit
- Last player standing wins. If the 5-minute timer runs out, the highest health wins
- Practice mode for one phone
- No app install, no accounts, no paid services

## Safety rules

- Play only indoors or on private ground. **Never play in streets or public places**, because someone pointing a phone "gun" at people can be mistaken for real danger.
- Everyone in the play area must be a player and agree to play.
- Watch out for stairs, furniture, roads and water.

## How to play

1. Every player wears a **different, plain, bright shirt**: red, blue, green, yellow, orange, purple, pink, black and so on. Avoid patterns and logos, and don't use two shades of the same colour.
2. Open the game link on each phone and allow the camera.
3. Enter your name and tap **Scan my shirt**. Fill the box with your shirt (a friend can scan it, or use **Flip camera** for the front camera) and tap **Capture**.
4. One player taps **Create room** and reads out the code. Everyone else types the code and taps **Join**.
5. If the lobby warns that two shirts look alike, one of those players should change shirt and scan again.
6. The host taps **Start match**. After a 3-2-1 countdown, go!
7. Hold your phone sideways and point the crosshair at a player. When it turns red and shows their name, hold **FIRE**.
8. For a group of players, tap the **grenade** button and keep them in the middle of your screen until it explodes.

**Tips**

- Shoot at the chest. The game reads the shirt colour from the chest area.
- Good light helps a lot. Dark rooms make colours hard to read.
- Tap **◎** during a match to see what the camera detects (body outline, colour read from the shirt and the matched player). Use it to check your setup.
- Use **Practice** to test aiming and body-part detection on one phone.

## Put it online for free (GitHub Pages)

The camera only works on `https://` pages, and GitHub Pages gives you that for free.

1. Create a new public repository on GitHub and upload all files in this folder (keep the folder structure).
2. In the repository go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, then **Save**.
4. After a minute your game is live at `https://<your-username>.github.io/<repository-name>/`.
5. Open that link on every phone. In Chrome you can choose **Add to Home screen** so it opens like an app.

### Testing on your computer

Run a local web server in this folder, for example:

```
python -m http.server 8000
```

Then open `http://localhost:8000` (the camera works on `localhost`). Phones need the HTTPS GitHub Pages link.

## How it works

| Part | How |
|---|---|
| Finding people | [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) runs inside the browser and finds 33 body points (nose, shoulders, elbows, hips, knees…) for up to 4 people per frame. It uses the more accurate "full" model, or the faster "lite" model on phones that can't run the full one. A second model (EfficientDet person detector) must also see a person in the same place, and a body must be seen in 2 frames in a row, before it can be hit. Body points that aren't clearly visible are ignored. |
| Body part hit | The body points are turned into shapes: a circle for the head, a box for the body, thick lines for arms and legs. The game checks which shape is under the crosshair. The head only counts above the shoulder line, so neck and shoulder shots count as body. A shot must be inside the person's outline. |
| Who was hit | The shirt colour is read from the chest box and compared with each player's scanned colour (CIELAB colour distance, with lightness weighted lower so shadows matter less). Each phone slowly learns how every shirt looks through its own camera. When a shirt can't be read for a moment (for example someone turns sideways), the game keeps that person's identity for 1.5 seconds. In a 1-vs-1 match, anyone in view counts as the opponent. |
| Multiplayer | Phones connect directly to each other with WebRTC through [PeerJS](https://peerjs.com/). The free public PeerJS server is only used to introduce the phones to each other. The host's phone is the referee: it checks every hit, keeps everyone's health and decides the winner. Only small messages are sent, never video. |
| Sounds | Generated with the Web Audio API, so no sound files are needed. |

**Internet:** every phone needs internet to load the game and to connect. Being on the same Wi-Fi or phone hotspot gives the fastest, most reliable connection.

**If the host leaves**, the room closes for everyone. A player who loses connection can rejoin with the same code within 30 seconds. After that they are counted as out.

## Changing the rules

Everything is in [`js/config.js`](js/config.js):

| Setting | Default | Meaning |
|---|---|---|
| `MAX_HP` | 1000 | Starting health |
| `REGEN_DELAY_MS` / `REGEN_PER_SEC` | 5000 / 25 | Health refill (set `REGEN_PER_SEC` to 0 to turn it off) |
| `MAG_SIZE` / `RELOAD_MS` | 30 / 1300 | Magazine size and reload time |
| `FIRE_INTERVAL_MS` | 120 | Time between shots while FIRE is held |
| `GRENADES` / `GRENADE_RECHARGE_MS` | 3 / 30000 | Grenades per match and how fast one comes back |
| `GRENADE_MAX_DMG` / `GRENADE_MIN_DMG` | 300 / 100 | Grenade damage at the centre / edge of the blast |
| `DAMAGE` | head 200, torso 80, arm 50, leg 50 | Damage per hit |
| `AIM_ASSIST` | 0.04 | How forgiving near misses are (0 = exact hits only) |
| `POSE_CONFIDENCE` / `VISIBILITY_MIN` | 0.6 / 0.6 | How sure the body detector must be (higher = fewer false targets) |
| `MIN_PLAYERS` / `MAX_PLAYERS` | 2 / 10 | Players needed to start / room limit |
| `MATCH_SECONDS` | 300 | Match length |
| `COLOR_MATCH_MAX` | 38 | How close a shirt must be to count as a player (raise it if hits on real players are missed, lower it if the wrong player gets hit) |
| `COLOR_TOO_CLOSE` | 20 | When the lobby warns about similar shirts |

## Project structure

```
index.html            screens and HUD
css/style.css         all styling
js/main.js            app flow: safety, profile, shirt scan, home, lobby
js/game.js            the match on each phone: camera, aiming, shooting, HUD
js/vision.js          camera, body + person detection, body shapes, hit test, colour sampling
js/gun3d.js           3D rifle and hands (three.js)
js/color.js           colour conversion and matching
js/host.js            referee logic on the host phone (health, hits, winner)
js/net.js             room codes and connections (PeerJS)
js/sound.js           generated sound effects
js/config.js          game rules and settings
manifest.webmanifest  "Add to Home screen" settings
icons/                logo and app icons
```

## Known limitations

- Colour matching depends on light. Very similar shirts (white vs light grey, navy vs black) can be confused.
- Detection works best within roughly 1–10 metres, with the person's upper body in view.
- iPhones don't allow web pages to go fullscreen or lock to landscape, so turn the phone sideways yourself.
- The free public PeerJS server can occasionally be busy. If a room won't create, try again.

## Licences

This project is released under the MIT Licence (see `LICENSE`).
It uses MediaPipe Tasks Vision (Apache License 2.0), three.js (MIT Licence) and PeerJS (MIT Licence), all loaded from the jsDelivr CDN.
