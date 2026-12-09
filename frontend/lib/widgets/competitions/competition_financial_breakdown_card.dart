import 'package:flutter/material.dart';
import 'package:gte_frontend/widgets/gte_formatters.dart';
import 'package:gte_frontend/widgets/gte_shell_theme.dart';
import 'package:gte_frontend/widgets/gte_surface_panel.dart';

class CompetitionFinancialBreakdownCard extends StatelessWidget {
  const CompetitionFinancialBreakdownCard({
    super.key,
    required this.title,
    required this.entryFee,
    required this.participantCount,
    required this.platformFeePct,
    required this.platformFeeAmount,
    required this.hostFeePct,
    required this.hostFeeAmount,
    required this.prizePool,
    required this.currency,
    this.matchType,
    this.grossPot,
    this.netPayoutPot,
    this.prizeMode = 'gtex_funded',
    this.isRanked = true,
    this.remainingSlots,
    this.projected = false,
    this.lockNotice,
  });

  final String title;
  final double entryFee;
  final int participantCount;
  final double platformFeePct;
  final double platformFeeAmount;
  final double hostFeePct;
  final double hostFeeAmount;
  final double prizePool;
  final String currency;
  final Object? matchType;
  final double? grossPot;
  final double? netPayoutPot;
  final String prizeMode;
  final bool isRanked;
  final int? remainingSlots;
  final bool projected;
  final String? lockNotice;

  @override
  Widget build(BuildContext context) {
    final tokens = GteShellTheme.tokensOf(context);
    final double resolvedPrizePool = netPayoutPot ?? prizePool;
    return GteSurfacePanel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(title, style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 8),
          Text(
            projected
                ? 'FREE ENTRY · GTEX PRIZE POOL. Every competition is free to enter with prizes funded by GTEX.'
                : 'FREE ENTRY · GTEX PRIZE POOL. Zero buy-in, zero entry fees, and transparent GTEX-funded prizes.',
            style: Theme.of(context).textTheme.bodyMedium,
          ),
          const SizedBox(height: 18),
          const _MoneyRow(
            label: 'Entry',
            value: 'FREE ENTRY',
          ),
          const _MoneyRow(
            label: 'Prize funding',
            value: 'GTEX Prize Pool',
          ),
          if (remainingSlots != null)
            _MoneyRow(label: 'Remaining slots', value: '$remainingSlots'),
          const Divider(height: 28),
          _MoneyRow(
            label: 'GTEX Prize Pool',
            value:
                resolvedPrizePool > 0
                    ? _formatAmount(resolvedPrizePool, currency)
                    : 'GTEX Funded',
            emphasize: true,
          ),
          _MoneyRow(
            label: 'Ranking impact',
            value: isRanked ? 'Club ladder ranked' : 'Unranked',
          ),
          const SizedBox(height: 14),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Icon(Icons.shield_outlined, color: tokens.positive),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  'Every GTEX competition is free to enter. Prize coin is funded by GTEX and never taken from entrants.',
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
              ),
            ],
          ),
          if (lockNotice != null) ...<Widget>[
            const SizedBox(height: 14),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Icon(Icons.verified_outlined, color: tokens.accent),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    lockNotice!,
                    style: Theme.of(context).textTheme.bodyMedium,
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class _MoneyRow extends StatelessWidget {
  const _MoneyRow({
    required this.label,
    required this.value,
    this.emphasize = false,
  });

  final String label;
  final String value;
  final bool emphasize;

  @override
  Widget build(BuildContext context) {
    final tokens = GteShellTheme.tokensOf(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        children: <Widget>[
          Expanded(
            child: Text(
              label,
              style:
                  emphasize
                      ? Theme.of(context).textTheme.titleMedium
                      : Theme.of(context).textTheme.bodyMedium,
            ),
          ),
          Text(
            value,
            style:
                emphasize
                    ? Theme.of(context).textTheme.titleLarge?.copyWith(
                      color: tokens.positive,
                    )
                    : Theme.of(context).textTheme.titleMedium,
          ),
        ],
      ),
    );
  }
}

String _formatAmount(double value, String currency) {
  final String normalized = currency.trim().toLowerCase();
  if (normalized == 'credit' || normalized == 'fan' || normalized == 'fnc') {
    return gteFormatFanCoins(value);
  }
  if (normalized == 'coin' || normalized == 'gtx' || normalized == 'gtc') {
    return gteFormatCredits(value);
  }
  final bool whole = value == value.roundToDouble();
  final String number = value.toStringAsFixed(whole ? 0 : 2);
  return '$number ${currency.toUpperCase()}';
}
