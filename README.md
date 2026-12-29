# Irredeemable

A 3D zombie survival game that runs in the browser. Up to 10 players per server, a new randomly generated building every round.

## Play it

It is a plain static site with no build step. To put it online with GitHub Pages, open **Settings > Pages**, choose **Deploy from a branch**, pick the branch and the `/ (root)` folder, and save. To run it locally:

```
python3 -m http.server 8000
```

then open http://localhost:8000.

## Controls

| | Touch | Mouse and keyboard |
|---|---|---|
| Body | Left stick: top walks, bottom backs up, sides turn | W A S D and mouse |
| Arms | Right stick: left side, right side, or middle for both | Hold Q or E and move the mouse |
| Fire, swing, grab, open | The ring around the right stick | Left and right mouse button |
| Drop | Buttons above the right stick | Z and X |
| First or third person | View | V |

## How it works

- **Multiplayer** is peer to peer (WebRTC). The first player to reach a server hosts it and everyone else connects to them. If the host leaves, another player takes over the same building. Players find each other through the free public PeerJS matchmaking server; add `?peer=host:port` to the address to use your own.
- **Rounds** end when everyone is dead, or when all zombies are dead and one player is left standing.
- **Bullets** carry real energy (mass and velocity). Each wall takes some away depending on its material and thickness, so a rifle goes through brick and a pistol stops in wood. The numbers are in `js/items.js` (`GUNS`) and `js/map.js` (`RESIST`).

| File | What is in it |
|---|---|
| `js/map.js` | Building generator |
| `js/world.js` | Collision, rays, zombie pathfinding, baked light |
| `js/body.js` | Characters, wounds, clothes textures |
| `js/items.js` | Guns, melee weapons, props |
| `js/game.js` | Players, zombies, combat, rounds, syncing |
| `js/phys.js` | Rigid bodies and ragdolls |
| `js/net.js` | Matchmaking and connections |
| `js/input.js`, `js/audio.js`, `js/gfx.js`, `js/main.js` | Joysticks, sound, rendering, menu |

Uses three.js, cannon-es and PeerJS (MIT, in `vendor/`).
