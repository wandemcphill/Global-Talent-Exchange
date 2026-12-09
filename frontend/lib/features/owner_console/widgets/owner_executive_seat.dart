class OwnerExecutiveSeat {
  const OwnerExecutiveSeat({
    required this.title,
    required this.subtitle,
    this.mood,
  });

  final String title;
  final String subtitle;
  final int? mood;

  static OwnerExecutiveSeat fromFiled({
    required String role,
    String? name,
    String? trait,
    String? agenda,
    int? mood,
  }) {
    final String filedName = (name ?? '').trim();
    final bool hasName = filedName.isNotEmpty;
    final List<String> parts = <String>[
      if ((trait ?? '').trim().isNotEmpty) trait!.trim(),
      if ((agenda ?? '').trim().isNotEmpty) agenda!.trim(),
    ];
    return OwnerExecutiveSeat(
      title: hasName ? '$role · $filedName' : '$role · Seat empty',
      subtitle: parts.isEmpty
          ? (hasName ? 'No agenda filed.' : 'This seat is empty.')
          : parts.join(' — '),
      mood: hasName ? mood : null,
    );
  }
}
