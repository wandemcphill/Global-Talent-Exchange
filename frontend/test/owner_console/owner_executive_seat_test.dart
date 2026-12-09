import 'package:flutter_test/flutter_test.dart';
import 'package:gte_frontend/features/owner_console/widgets/owner_executive_seat.dart';

void main() {
  test('an empty executive seat is not given a name or mood', () {
    final OwnerExecutiveSeat seat = OwnerExecutiveSeat.fromFiled(
      role: 'First-Team Manager',
    );
    expect(seat.title, 'First-Team Manager · Seat empty');
    expect(seat.subtitle, 'This seat is empty.');
    expect(seat.mood, isNull);
  });

  test('a filed manager keeps the filed mood and agenda', () {
    final OwnerExecutiveSeat seat = OwnerExecutiveSeat.fromFiled(
      role: 'First-Team Manager',
      name: 'Carlo Mensah',
      trait: 'Tactical Purist',
      agenda: 'Title push',
      mood: 82,
    );
    expect(seat.title, 'First-Team Manager · Carlo Mensah');
    expect(seat.subtitle, 'Tactical Purist — Title push');
    expect(seat.mood, 82);
  });
}
