"""The academy contract button must name the amount that will be charged."""

from types import SimpleNamespace

from app.owner_console.service import academy_contract_action_label


def test_a_restless_player_is_labeled_at_1250_not_1000() -> None:
    player = SimpleNamespace(
        morale=50,
        rating=62,
        potential=78,
        age=17,
        minutes=0,
        personality_json={},
    )
    assert academy_contract_action_label(player) == "Offer improved academy contract (1,250)"


def test_a_content_player_is_labeled_at_1000() -> None:
    player = SimpleNamespace(
        morale=70,
        rating=62,
        potential=78,
        age=17,
        minutes=0,
        personality_json={},
    )
    assert academy_contract_action_label(player) == "Offer improved academy contract (1,000)"
