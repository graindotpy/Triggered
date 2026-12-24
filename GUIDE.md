---
category: Running combat
audience: GM and players
---

# Triggered

Flashes a character's cut-in, a video, a sound or a macro across the table when they roll a critical hit, a fumble or any d20 number you choose.

## What it's for

Some rolls deserve a moment. When Lyra lands a critical hit, the screen tears open on her eyes with "Critical!" across it, and about a second later it's gone. You decide who gets one, on which rolls, and what it looks like.

## When to use it

Turn it on in any world. It does nothing until you add a trigger. A good first one is the trigger you get by default: any player's character, on a critical hit.

## Setting up a trigger

1. Open **Game Settings**, find **[Grainserver] Triggered** and click **Edit triggers**.
2. Click **Add trigger**.
3. Choose **who rolls**: one character, any player's character, or anyone, monsters included.
4. Choose **what they roll**: a critical hit, a fumble, or a number on the d20. In D&D you can also choose between attack rolls only and any d20 roll.
5. Choose the **effect**. For a cut-in or a green-screen animation, a preview at the top of the window shows how it will look. Click **Try it** to see it move on your own screen.
6. Click **Save trigger**.

In the list you can try, edit, duplicate or delete each trigger, and use its checkbox to turn it off for a while.

If a character has a trigger of their own for a roll, it plays instead of the one for any player's character. So you can set up one for the whole party and give a special one to whoever has earned it.

## The effects

| Effect | What you see |
|---|---|
| **Rip cut-in** | The screen tears open on the character's eyes, holds for a beat, and shreds away. |
| **Slash cut-in** | A painted stroke sweeps across the screen, and the character's portrait and words meet in the middle. |
| **Cleave cut-in** | The strip snaps in, a blade cuts through it, and the two halves slide apart. |
| **Topple cut-in** | A drained, grey strip drops in, loses a nail, swings, and falls off the screen. Made for fumbles. |
| **Your own green-screen animation** | A video you upload, with the character's art playing inside it. |
| **Clip across the screen** | Your own video or picture flicks in, plays once and flicks out. |
| **Clip on the token** | Your own video plays on the map, on the token that rolled. Needs the Sequencer module. |
| **Sound or macro only** | Nothing on screen. |

Every effect can also play a sound and run a macro.

For a cut-in you can choose:

- **Size.** Small, medium or large. None of them fills the screen, so the map stays in view.
- **Size (%).** A slider for fine control, from 25 to 150. 100 is the normal size. A cut-in always crosses the whole screen, so a lower number makes it slimmer; clips and green-screen animations shrink as a whole.
- **Show words** and **Show name.** Turn off either one, or both for a cut-in with only the art. Rip never shows a name, so it has only the first.
- **Words.** Left empty, it says "Critical!", "Fumble!" or the number rolled.
- **Colour.** Left empty, it's the player's own colour.
- **Art.** Left empty, it's the portrait from the character's sheet. A picture of the head and shoulders works best.

### Using your own green-screen animation

One animation can serve every character, because the module puts the art in as it plays.

1. Choose **Your own green-screen animation** as the effect.
2. Next to **Clip**, click the folder button and upload your video (WebM or MP4), or pick one you've uploaded before.
3. The preview shows it with the character's art in place. Drag and scroll to frame the art.

The video needs one flat, strong colour around the animation and a different one where the art goes. Green and blue are a good pair. A see-through background works too. White, black and grey always stay as they are, so use those for outlines and lettering, and keep both flat colours out of the rest of the animation.

The module finds both colours by itself. If it picks the wrong ones, set **Colour to remove** and **Colour for the art**.

The animation plays for its own length, up to 12 seconds, with its own sound, so trim any empty time off the end. It can be small, medium, large or fill the screen; if it was drawn to run off both sides, **Fill the screen** suits it best.

### Framing the art

In the preview, **drag the art** to move it and **scroll** to zoom, so you can close in on just the eyes. Zoom out when a picture is cropped too tightly: it shrinks until all of it shows, and a blurred copy of it fills the space around it. The arrow keys and plus and minus do the same, and **Art zoom** below has a slider. **Reset art** puts it back.

The framing belongs to the trigger. The one for any player's character uses the same framing for everybody, so when faces sit in different places, duplicate it and choose one character for each copy. The preview says whose art it's showing; select a token first to see that character's.

A clip across the screen can be shown at its own size, or fill the screen.

## At the table

- Everyone who can see the roll sees the effect, once. A blind or private roll doesn't give itself away.
- With Dice So Nice, the effect waits until the dice have landed.
- Several effects at once play one after another. In a big burst of rolls, the extra ones are skipped.
- Effects never block the mouse, so nobody has to wait for them.
- Macros run once: on the GM's computer, or on the roller's when no GM is on.

## Coming from the old version

Your triggers carry over. Clips that used to play on the token now cross the screen at medium size; edit a trigger to change the size or put it back on the token. Clips named from Sequencer's database stay on the token.

## Settings

| Setting | Who | Default | What it does |
|---|---|---|---|
| Triggers | GM | None | Opens the list of triggers. |
| Cut-in length | GM | 1.4 seconds | How long a character cut-in stays on screen, from 0.8 to 4 seconds. Clips and green-screen animations play for their own length, up to 12 seconds. |
| Show roll effects | Each person | Full animation | Full animation, a gentle fade with no movement (a green-screen animation shows as one still picture), or off. Foundry's photosensitive mode always uses the gentle fade. |
