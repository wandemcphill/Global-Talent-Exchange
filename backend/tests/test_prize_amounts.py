"""Prize cents must stay inside the escrowed pot."""

from decimal import Decimal

from app.owner_console.competitions import prize_amounts


def test_rounded_shares_cannot_exceed_the_pot() -> None:
    amounts = prize_amounts(Decimal("0.03"), 3)
    assert amounts == [Decimal("0.02"), Decimal("0.01"), Decimal("0.00")]
    assert sum(amounts, Decimal("0")) == Decimal("0.03")


def test_a_normal_pot_keeps_the_fifty_thirty_twenty_split() -> None:
    assert prize_amounts(Decimal("250"), 3) == [
        Decimal("125.00"),
        Decimal("75.00"),
        Decimal("50.00"),
    ]


def test_a_single_placed_club_still_receives_half() -> None:
    assert prize_amounts(Decimal("250"), 1) == [Decimal("125.00")]
