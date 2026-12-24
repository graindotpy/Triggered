# [Grainserver] Triggered

A Foundry VTT module that plays an effect when a chosen d20 roll appears in chat: a character cut-in, a clip, a sound
or a macro.

- Foundry VTT v13 and v14. Any game system; critical hits on an 18 or 19, and attack rolls, are recognised for dnd5e 5 and 6.
- Optional: Sequencer, only to play clips on a token or from its database.
- GM-facing guide: [GUIDE.md](GUIDE.md) (shown on the Grainserver module docs site)

## Install

Paste this manifest URL into Foundry's **Install Module** dialog:

```
https://github.com/graindotpy/Triggered/releases/latest/download/module.json
```

Version 1 (id `chat-trigger`) updates in place: the id is unchanged and its triggers are read as they are.

## How it works

- Every client handles `createChatMessage` itself and draws only on its own screen. No sockets. (Version 1 also ran on
  every client, but through a broadcasting Sequencer call, so each person saw one copy per connected user.)
- `scripts/rules.mjs` is pure and unit-tested: the trigger's shape, reading version 1 triggers, the d20 that counts,
  crits and fumbles (the system's own `isCritical` / `isFumble` when it has them), and which triggers win. A
  character's own triggers replace those for the party, which replace those for anyone.
- `scripts/stage.mjs` draws cut-ins and clips as DOM elements over the page, one at a time with at most two waiting.
  Slash, Cleave, Topple and clips move by `styles/triggered.css`; the others are drawn. It needs no Foundry globals.
- A cut-in's art is stored as the point of the picture at the middle of the strip (`artX`, `artY`, in percent) and
  `zoom` (1 just fills the strip, less shows more of the picture). `placeArt` in `rules.mjs` turns that into a position on each screen, so the framing
  holds whatever the screen's shape. The editor's preview is the same strip, held still and scaled down.
- `scripts/rip.mjs` draws the Rip cut-in on a canvas, fifteen drawings a second, from seeded random numbers.
- `scripts/frame.mjs` plays a green-screen video as a frame for the art. It fetches the file once, takes 16 small samples
  to find the background colour, the art's colour, the area the art covers and the fullest moment (`study`), and
  composites each video frame in one shared WebGL canvas. Each pixel's hue is split into the two key colours
  (`unmix`), so greys, soft edges and cross-fades come out clean. Art on another server needs CORS headers here.
- `scripts/apps.mjs` holds the two ApplicationV2 windows. `scripts/main.mjs` is the glue.
- When Dice So Nice has marked the message as animating, the effect waits for `diceSoNiceRollComplete` (15 s at most).
- An effect is skipped on a client where `message.visible` or `message.isContentVisible` is false.
- Macros run on the active GM's client, or the roller's when no GM is on, with `actor`, `token`, `speaker`, `roll`
  and `message` in scope.
- Triggers are the world setting `chat-trigger.triggers`.

## API

```js
const api = game.modules.get("chat-trigger").api;
api.triggers();                                               // every trigger, complete
await api.play({ effect: "slash", text: "Smite!" }, { actor }); // show one on this client only
api.clear();                                                  // take everything off this screen
```

## Development

- `npm test` runs the unit tests in `tests/` (Node 22, no install needed).
- `node tests/live/run-live.mjs [instance]` runs the live test on Adam-PC's private Foundry instances
  (FoundryKeeper's `tools/live/fk-live.mjs`; instance `tr1` by default). Set `FK_LIVE_HOME` to the v13 or v14 test
  folder. If that folder holds an unzipped `sequencer`, clips on a token are tested too.

## Releases

Every merge to `main` publishes a GitHub release (`.github/workflows/release.yml`): the version is MAJOR.MINOR from
`module.json` plus the workflow run number, and the manifest URL above always points at the latest one.
