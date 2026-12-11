# Gizmos 3D

A browser-playable 3D remake of the board game **Gizmos** (Phil Walker-Harding, CMON).
One player vs three AI opponents (engine / rush / balanced), with three difficulty levels,
on a Three.js 3D table.

## Play

- Open `index.html` in a browser, or enable GitHub Pages for this repository and open the Pages URL.
- No install, no server needed for the solo game. All game logic runs in the browser.
- Multiplayer (room code, 2–4 players) is a separate server-backed build and is not included here.

## 3D table

- Purple square-frame transparent marble dispenser with a ramp and purple chute;
  the energy store is a round ring tray with four colour sections.
- Fixed top-down-ish view (no rotation): drag to pan up/down/left/right, pinch/wheel to zoom,
  arrow keys to pan, viewpoint buttons (all / public display / my board / dispenser) move
  the view without changing the angle.
- Matte materials with low light reflectivity, brightened so the table and cards stay readable.
- Public display cards are spaced so rows do not overlap.
- Each player's board is divided into sections: energy ring on the left, a six-cell strip
  (upgrade / convert / collect / pick / build / research) in the middle, built gizmos
  stacked under their type cell, and filed cards fanned out in the archive on the right.
- All action notifications are shown in a single bottom panel (no floating banner).
- The start screen has no intro paragraph or icon legend; those are inside the rules manual,
  so the start button fits on one screen.

## Rules implemented

- 2–4 players (here: you + 3 AI)
- 112 cards: 4 starting + 36 each of Level 1, 2 and 3 (Level 3 uses 16 per game)
- 52 energy marbles: 13 each of Heat (red), Electric (yellow), Atomic (blue) and Battery (black)
- Public display: 4 Level 1, 3 Level 2, 2 Level 3 cards; energy row of 6
- Actions: File, Pick, Build, Research — with converters, upgrades and chain reactions
  (each gizmo fires at most once per turn)
- Game ends when a player builds a 4th Level 3 gizmo or a 16th gizmo in total, then all
  players finish the round and scores are tallied.

Card costs and victory points follow the BGG fan-made distribution chart
("gizmos card distribution v11"):

- Level 1: all 36 cards cost 1, 1 VP
- Level 2: 16 cards cost 2, 20 cards cost 3, VP = cost
- Level 3: 13 cards cost 4, 11 cost 5, 6 cost 6, 6 cost 7; mostly VP = cost,
  except the action-ban card (cost 4, 7–8 VP) and the end-bonus card (cost 7, variable VP)
- Level 2 build cards trigger on building a gizmo of either of two colours,
  so there are no exact duplicates between levels.

This is a fan-made remake, not affiliated with CMON. Original card art and names
are recreated for this project.
