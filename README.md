# Gizmos PC Game

A browser-playable remake of the board game **Gizmos** (Phil Walker-Harding, CMON).
One player vs three AI opponents (engine / rush / balanced), with three difficulty levels.

## Play

- Open `index.html` in a browser, or enable GitHub Pages for this repository and open the Pages URL.
- No install, no server needed for the solo game. All game logic runs in the browser.

## Rules implemented

- 2–4 players (here: you + 3 AI)
- 112 cards: 4 starting + 36 each of Level 1, 2 and 3 (Level 3 uses 16 per game)
- 52 energy marbles: 13 each of Heat (red), Electric (yellow), Atomic (blue) and Battery (black)
- Public display: 4 Level 1, 3 Level 2, 2 Level 3 cards; energy row of 6
- Actions: File, Pick, Build, Research — with converters, upgrades and chain reactions (each gizmo fires at most once per turn)
- Game ends when a player builds a 4th Level 3 gizmo or a 16th gizmo in total, then all players finish the round and scores are tallied.

Card costs and victory points follow the community card-distribution chart
(BGG, `gizmos card distribution v11`): Level 1 all cost 1 / 1 VP,
Level 2 cost 2–3 with VP = cost, Level 3 cost 4–7, mostly VP = cost
(except the action-ban card at cost 4 for 7–8 VP and the end-bonus card at
cost 7 for variable VP).

## Notes

- This is a fan-made remake for personal play. It is not affiliated with
  CMON or the original publisher. Card art and machine names are original
  illustrations/names created for this version, not scans of the original cards.
- The multiplayer room-code version is a separate server-backed build and is
  not included in this static repository.
