# 2D gameplay implementation

The picture is a view of the simulation. It does not choose the score.

## What the spell gives the picture

Each chain step stores `origin_x`, `origin_y`, `target_x`, and `target_y` on the event. `_build_render_metadata` uses those when they are present, so a pass travels from the carrier to the receiver instead of from a fixed family coordinate. Shots keep the chain origin and still use the shot target from the finish type. Tackles, dribbles, crosses, and clearances are rendered as passes or corners so the ball has a flight.

React `OrthographicPitch` interpolates server samples. Flutter `Gtex2dPitch` tweens the latest discs. Playback speed, pause, and highlight holds do not write a new result.

## Squad shape

`squad_shape.place_squad` writes every player onto the event as `positions`. The timeline copies that list onto the viewer event. `authoritative_spatial_simulation._recorded_point` places each body there. The player on the ball and the pass target still travel along the rendered flight. Width, the defensive line, and pressing change how far the block spreads and how high it stands. A wide side stands wider than a narrow side; that check is `test_a_wide_side_stands_wider_than_a_narrow_side`.

The block is the simulation's shape for that action. It is not a separate decision for every player between events. Gaps between events are still straight slides from one recorded shape to the next.

## Clients

React now prefers `commentary` and `banner_text` when `text` is empty, so a backend sentence is not dropped. Flutter's match-centre parser reads `event_type`, `commentary`, and `text`. The chance teaser is specific to the event type. A shot is "lining up an effort" rather than the same sentence for every action. The outcome line is still held back until the read timer ends, and that line is the backend sentence.
