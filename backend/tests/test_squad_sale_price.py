"""Instant squad sales use the filed value, not a client asking price."""

import pytest

from app.owner_console.service import (
    OwnerError,
    filed_squad_value,
    listed_asking_price,
    loan_fee_amount,
)


def test_instant_value_ignores_a_client_asking_price() -> None:
    assert filed_squad_value("240") == 240
    assert filed_squad_value("10") == 50
    with pytest.raises(OwnerError) as missing:
        filed_squad_value(None)
    assert missing.value.code == "player_value_not_filed"


def test_a_listing_cannot_exceed_one_and_a_half_times_value() -> None:
    assert listed_asking_price(200, 10_000) == 300
    assert listed_asking_price(200, 40) == 40
    assert listed_asking_price(200, None) == 200


def test_a_loan_fee_cannot_exceed_fifteen_percent() -> None:
    assert loan_fee_amount(200, 9_999) == 30
    assert loan_fee_amount(200, 10) == 10
    assert loan_fee_amount(200, None) == 30
