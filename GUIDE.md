---
category: Running combat
audience: GM and players
---

# Triggered

Flashes a character's cut-in, a video, a sound or a macro across the table when they roll a critical hit, a fumble or any d20 number you choose.

## What it's for

Some rolls deserve a moment. When Lyra lands a critical hit, a slim strip slashes across everyone's screen with her portrait, her name and "Critical!", and a second or two later it's gone. You decide who gets one, on which rolls, and what it looks like.

## When to use it

Turn it on in any world. It does nothing until you add a trigger. A good first one is the trigger you get by default: any player's character, on a critical hit.

## Setting up a trigger

1. Open **Game Settings**, find **[Grainserver] Triggered** and click **Edit triggers**.
2. Click **Add trigger**.
3. Choose **who rolls**: one character, any player's character, or anyone, monsters included.
4. Choose **what they roll**: a critical hit, a fumble, or a number on the d20. In D&D you can also choose between attack rolls only and any d20 roll.
5. Choose the **effect**. For a cut-in, a preview at the top of the window shows the strip as it will look. Click **Try it** to see it move on your own screen.
6. Click **Save trigger**.

In the list you can try, edit, duplicate or delete each trigger, and use its checkbox to turn it off for a while.

If a character has a trigger of their own for a roll, it plays instead of the one for any player's character. So you can set up one for the whole party and give a special one to whoever has earned it.

## The effects

| Effect | What you see |
|---|---|
| **Slash cut-in** | A painted stroke sweeps across the screen, and the character's portrait and words meet in the middle. |
| **Cleave cut-in** | The strip snaps in, a blade cuts through it, and the two halves slide apart. |
| **Topple cut-in** | A drained, grey strip drops in, loses a nail, swings, and falls off the screen. Made for fumbles. |
| **Clip across the screen** | Your own video or picture flicks in, plays once and flicks out. |
| **Clip on the token** | Your own video plays on the map, on the token that rolled. Needs the Sequencer module. |
| **Sound or macro only** | Nothing on screen. |

Every effect can also play a sound and run a macro.

For a cut-in you can choose:

- **Size.** Small, medium or large. All three are strips, so the map stays in view.
- **Words.** Left empty, it says "Critical!", "Fumble!" or the number rolled.
- **Colour.** Left empty, it's the player's own colour.
- **Art.** Left empty, it's the portrait from the character's sheet. A picture of the head and shoulders works best.

### Framing the art

In the preview, **drag the art** to move it and **scroll** to zoom, so you can close in on just the eyes. The arrow keys and plus and minus do the same, and **Art zoom** below has a slider. **Reset art** puts it back.

The framing belongs to the trigger. The one for any player's character uses the same framing for everybody, so when faces sit in different places, duplicate it and choose one character for each copy. The preview says whose art it's showing; select a token first to see that character's.

A clip across the screen can also be shown at its own size, or fill the screen.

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
| Cut-in length | GM | 1.8 seconds | How long a character cut-in stays on screen, from 1 to 4 seconds. Clips play for their own length, up to 12 seconds. |
| Show roll effects | Each person | Full animation | Full animation, a gentle fade with no movement, or off. Foundry's photosensitive mode always uses the gentle fade. |
