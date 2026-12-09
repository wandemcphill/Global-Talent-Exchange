import 'package:flutter/material.dart';

import 'gtex_colors.dart';

/// Semantic tokens for GTEX's football-universe command surfaces.
///
/// These extend the base palette instead of competing with it: `pitch` owns
/// live football, `coin` owns value, `fan` owns social/world signals, and the
/// status tokens describe state rather than decoration.
class GtexCommandTokens {
  const GtexCommandTokens._();

  static const Color pitch = GtexNavyColors.success;
  static const Color coin = GtexNavyColors.gold500;
  static const Color fan = GtexNavyColors.gold300;
  static const Color prestige = GtexNavyColors.gold300;
  static const Color reward = GtexNavyColors.warning;
  static const Color ownership = GtexNavyColors.success;
  static const Color competition = GtexNavyColors.info;
  static const Color live = GtexNavyColors.live;
  static const Color pending = GtexNavyColors.warning;
  static const Color settled = GtexNavyColors.textSecondary;
  static const Color risk = GtexNavyColors.danger;

  static const double actionHeight = 44;
  static const double compactActionHeight = 36;
  static const double iconSm = 16;
  static const double iconMd = 20;
  static const double iconLg = 28;
  static const double mastheadRadius = 20;
  static const double panelRadius = 14;
}
