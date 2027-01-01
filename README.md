# Irredeemable

A 3D zombie survival game that runs in the browser. Up to 10 players per server hold a boarded-up gas station or suburban house against 18 zombies, plus 6 for every player after the first. Everyone, living or dead, is a physics ragdoll that has to walk and get up with its own muscles.

## Play it

It is a plain static site with no build step. To put it online with GitHub Pages, open **Settings > Pages**, choose **Deploy from a branch**, pick the branch and the `/ (root)` folder, and save. To run it locally:

```
python3 -m http.server 8000
```

then open http://localhost:8000.

## Controls

| | Touch | Mouse and keyboard |
|---|---|---|
| Body | Left stick: push where you want to go | W A S D |
| Camera | Drag the view to swing it around you, pinch to zoom | Mouse, scroll to zoom |
| Arms | Right stick, top left or top right (top middle for both) | Hold Q or E and move the mouse |
| Legs | Right stick, bottom left or bottom right | Hold R or T and move the mouse |
| Grab | Point an arm and let go, or press Grab | Let go of Q or E, or press F |
| Fire, swing, use, throw | Tap the red ring around the right stick (hold it for automatic guns) | Left and right mouse button |
| Drop or let go | Buttons above the right stick | Z and X |
| First or third person | View, or zoom all the way in | V, or zoom all the way in |

You can grab doors, boards, crates, walls and zombies. Holding a loose board at a window or door and using it nails it up. Barrels and fuel cans explode. Weapons and hands only hurt when someone swings or moves them, not when they are just held. Anything hard you hold can be swung with the arm stick, guns included; a gun with no rounds left is swung with the use button too. Every hard thing also wears down boards (45), doors (75) and glass (30): `gate` in `js/items.js` says how much a full swing takes. Glass cracks exactly where it was hit.

A blow with something in the hand pushes by its weight times its speed (`BLOW` in `js/game.js`), and a hard one knocks a zombie over. Zombies claw with both hands, grab hold and rip pieces out, and clamp on with their teeth and chew. A hold ends when a piece comes off, when it is strained until it slips (pull away, move about, or hit the zombie), or when the zombie falls limp. Limbs never come off. The dead stay solid for the whole round: people trip on them, items land on them, and they lie on each other. Once they lie still with nothing moving near, they are parked (`bury` in `js/game.js`). Four of every five are drunk: a little, a fair bit, or so much that they mostly crawl.

## Install it

**Get the app** in the menu installs the game on a phone or computer, with its own icon and no browser around it. Solo works offline once it has been opened. `sw.js` keeps the offline copy; when you add a file the game needs, add it to the list there.

The Android app is `downloads/Irredeemable.apk`, built by `tools/android.sh` from `apps/android/`. It runs the newest version from the site, or its packed copy when offline, so it only needs rebuilding when the app itself changes. Updates must be signed with the same key, which is not in this repository.

## Versions

**Version** in the menu switches to any earlier version. The newest one is the game itself; the others are frozen copies in `versions/`, listed in `versions.json`. Each has its own online rooms, because different versions cannot play together. To release a new version:

1. Freeze the current one: `node tools/freeze.mjs <its commit> <its number> "<what was new in it>"`.
2. Give the newest entry in `versions.json` (the one with an empty `path`) the new number, date and description.
3. Put the same number in `PREFIX` in `js/net.js`, with a dash instead of the dot (room names cannot contain dots, and online play fails with one).

## Maps

Every round picks one of the maps in `MAPS` at the end of `js/map.js` at random. To add one, write a function like `suburbia(seed)` there and add it to the list with its name. The menu then shows it too, with its name under the logo and the character standing at `menu`. A map is 96 by 79 metres and returns its boxes, openings, doors, lamps, loose things, starting places for 10 players and at least 28 zombies, the spot for the menu, and two sets of heights: `top` (above which lamps do not reach) and `porch` (a roof you can stand under and still count as outside).

A map can have a second storey: return `lay` with the height of the upper floor (`y`), the pieces of floor (`decks`) and the stairs (`ramps`, which run along z), and set `K.up` while placing what belongs upstairs. `K.skin` gives a map its own look for the materials without changing how they sound or stop bullets, and `pile()` drops a heap of loose things.

## How it works

- **Bodies** (`js/doll.js`) are six rigid parts on ball joints. An unseen hand (`AID`, `steady`) keeps players and two of every five zombies from falling so often, and makes players quicker to speed up, stop and turn (`NIMBLE`); it does nothing for a body that is down or stunned. The other zombies have nothing that holds them up or pushes them along. Everything else is muscles: each muscle is a torque between the trunk and one limb, standing still is both feet flat under the hips with the hips folding against a sway (`CALM`), walking is placing the next foot where the fall is heading, and getting up is arms and legs shoving against the floor. On stairs a leg can also be drawn up and pushed out along its length (`CLIMB`): the legs have no knees, so this is the muscle that would bend and stretch one. It pushes the step down exactly as hard as it pushes the body up, and has a limit. For every step both legs work out where they could land, and the better placed one goes (`PLAN`, or `REPLAN` just after getting up). Limbs are solid to each other and to other bodies, and the neck has hard limits (`NECK`). Someone holding a leg stick stays down until it is let go. While something pulls on a body its legs use numbers of their own (`TUGGED`, `TUNE_T` and so on). The numbers in `TUNE`, `STAND`, `STEP`, `PLAN`, `RECOVER`, `REPLAN` and `RISE` were found by trial and error in simulation, so change them with care. `SKILL` holds the drunk zombies' numbers (3.4's training with a weaker standing leg) and `CRAWL` the strokes that drag a body along the floor. A leg held on the stick for longer than `LET` stops the body from saving itself. The most drunk zombies start out on the floor and only ever crawl (`CRAWL`, `SHOVE`, and `creep` in `js/game.js`).
- **Multiplayer** is peer to peer (WebRTC). The first player to reach a server hosts it and everyone else connects to them. If the host leaves, everyone plays on by themselves at once while the next player in line takes over the same round. Players find each other through the free public PeerJS matchmaking server; add `?peer=host:port` to the address to use your own.
- **Who simulates what:** you run your own body, the host runs the zombies, and loose objects and doors belong to whoever is closest.
- **Rounds** end when everyone is dead, or when all zombies are dead and one player is left standing.
- **Bullets** carry real energy (mass and velocity). Each surface takes some away depending on its material and thickness. The numbers are in `js/items.js` (`GUNS`) and `js/map.js` (`RESIST`).

| File | What is in it |
|---|---|
| `js/map.js` | The maps and what is lying around in them |
| `js/world.js` | Physics world, doors, boards, rays, zombie pathfinding, baked light |
| `js/doll.js` | The active ragdoll |
| `js/body.js` | Character shape, wounds, clothes textures |
| `js/items.js` | Guns, melee weapons, props, what they weigh (`mass`), how heavy they feel in the hand (`HEFT`) and how many blows they last (`FRAIL`), and what they break into (`PIECES`) |
| `js/game.js` | Players, zombies, combat, rounds, syncing |
| `js/net.js`, `js/pack.js` | Matchmaking, connections, compact poses |
| `js/app.js`, `sw.js`, `manifest.webmanifest` | Version picker, installing, offline copy |
| `js/input.js`, `js/audio.js`, `js/gfx.js`, `js/main.js` | Joysticks, sound, rendering, menu |

Uses three.js and PeerJS (MIT) and Rapier (Apache 2.0), all in `vendor/`.
