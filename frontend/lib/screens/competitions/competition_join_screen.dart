import 'package:flutter/material.dart';
import 'package:gte_frontend/controllers/competition_controller.dart';
import 'package:gte_frontend/core/app_feedback.dart';
import 'package:gte_frontend/models/competition_models.dart';
import 'package:gte_frontend/widgets/competitions/competition_financial_breakdown_card.dart';
import 'package:gte_frontend/widgets/competitions/competition_payout_card.dart';
import 'package:gte_frontend/widgets/gte_shell_theme.dart';
import 'package:gte_frontend/widgets/gte_state_panel.dart';
import 'package:gte_frontend/widgets/gte_surface_panel.dart';

class CompetitionJoinScreen extends StatefulWidget {
  const CompetitionJoinScreen({
    super.key,
    required this.controller,
    this.competitionId,
  });

  final CompetitionController controller;
  final String? competitionId;

  @override
  State<CompetitionJoinScreen> createState() => _CompetitionJoinScreenState();
}

class _CompetitionJoinScreenState extends State<CompetitionJoinScreen> {
  bool _agreed = false;
  final TextEditingController _inviteCodeController = TextEditingController();
  final TextEditingController _passcodeController = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final String? competitionId = widget.competitionId;
      if (competitionId != null &&
          widget.controller.selectedCompetition?.id != competitionId) {
        widget.controller.openCompetition(competitionId);
      }
    });
  }

  @override
  void dispose() {
    _inviteCodeController.dispose();
    _passcodeController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: gteBackdropDecoration(),
      child: Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(title: const Text('Join competition')),
        body: AnimatedBuilder(
          animation: widget.controller,
          builder: (BuildContext context, Widget? child) {
            final CompetitionSummary? competition =
                widget.controller.selectedCompetition;
            final CompetitionFinancialSummary? financials =
                widget.controller.selectedFinancials;
            if (competition == null || financials == null) {
              if (widget.competitionId != null &&
                  widget.controller.detailError != null) {
                return GteStatePanel(
                  title: "We couldn't load this competition.",
                  message: AppFeedback.messageFor(
                    widget.controller.detailError!,
                  ),
                  actionLabel: 'Retry',
                  onAction: () {
                    widget.controller.openCompetition(widget.competitionId!);
                  },
                );
              }
              return const SizedBox.shrink();
            }
            return ListView(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 120),
              children: <Widget>[
                GteSurfacePanel(
                  emphasized: true,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        'Join ${competition.name}',
                        style: Theme.of(context).textTheme.headlineSmall,
                      ),
                      const SizedBox(height: 8),
                      Text(
                        _introCopy(competition),
                        style: Theme.of(context).textTheme.bodyMedium,
                      ),
                      if (competition
                          .joinEligibility
                          .requiresInvite) ...<Widget>[
                        const SizedBox(height: 16),
                        TextField(
                          controller: _inviteCodeController,
                          decoration: const InputDecoration(
                            labelText: 'Invite code',
                            hintText: 'Enter creator invite code',
                          ),
                        ),
                      ],
                      if (competition.requiresPasscode ||
                          competition
                              .joinEligibility
                              .requiresPasscode) ...<Widget>[
                        const SizedBox(height: 16),
                        TextField(
                          controller: _passcodeController,
                          obscureText: true,
                          decoration: const InputDecoration(
                            labelText: 'Competition passcode',
                            hintText: 'Enter passcode to join',
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                GteSurfacePanel(
                  accentColor: GteShellTheme.tokensOf(context).positive,
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Icon(
                        Icons.verified_outlined,
                        color: GteShellTheme.tokensOf(context).positive,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          competition.isNationalCompetition
                              ? 'FREE ENTRY · GTEX PRIZE POOL. Entering this national competition is free; only national squad rental carries a cost.'
                              : 'FREE ENTRY · GTEX PRIZE POOL. Entering this competition is free — zero buy-in, zero entry fee, and prizes are funded by GTEX.',
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 20),
                if (competition.fastMatchEntitlement != null) ...<Widget>[
                  _FastMatchEntitlementPanel(
                    entitlement: competition.fastMatchEntitlement!,
                  ),
                  const SizedBox(height: 16),
                ],
                if (competition.fastCupRegistration != null) ...<Widget>[
                  _FastCupEscrowPanel(
                    registration: competition.fastCupRegistration!,
                  ),
                  const SizedBox(height: 16),
                ],
                CompetitionFinancialBreakdownCard(
                  title: 'Entry summary',
                  entryFee: 0,
                  participantCount: financials.participantCount,
                  platformFeePct: 0,
                  platformFeeAmount: 0,
                  hostFeePct: 0,
                  hostFeeAmount: 0,
                  prizePool: financials.prizePool,
                  currency: financials.currency,
                  matchType: competition.matchType,
                  grossPot: financials.prizePool,
                  netPayoutPot: financials.prizePool,
                  prizeMode: 'gtex_funded',
                  isRanked: financials.isRanked,
                  remainingSlots: financials.remainingSlots,
                  lockNotice:
                      'Entry is free for every eligible club. Competition rules lock at kickoff.',
                ),
                const SizedBox(height: 16),
                CompetitionPayoutCard(
                  title: 'Published payout',
                  currency: competition.currency,
                  payouts: financials.payoutStructure,
                ),
                const SizedBox(height: 16),
                GteSurfacePanel(
                  accentColor: GteShellTheme.accentWarm,
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      const Icon(
                        Icons.verified_outlined,
                        color: GteShellTheme.accentWarm,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          'GTEX promotional pools fund platform-run competitions. Outcomes follow published rules and verified performance, not betting odds.',
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                GteSurfacePanel(
                  child: CheckboxListTile(
                    value: _agreed,
                    contentPadding: EdgeInsets.zero,
                    onChanged: (bool? value) {
                      setState(() {
                        _agreed = value ?? false;
                      });
                    },
                    title: const Text('I understand the published rules'),
                    subtitle: Text(_acknowledgementCopy(competition)),
                  ),
                ),
                if (widget.controller.actionError != null) ...<Widget>[
                  const SizedBox(height: 16),
                  GteStatePanel(
                    title: 'Unable to join yet',
                    message: widget.controller.actionError!,
                    icon: Icons.info_outline,
                  ),
                ],
                const SizedBox(height: 20),
                FilledButton(
                  onPressed:
                      !_agreed || widget.controller.isJoining
                          ? null
                          : _joinCompetition,
                  child: Text(
                    widget.controller.isJoining
                        ? 'Joining...'
                        : competition.entryButtonLabel,
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }

  Future<void> _joinCompetition() async {
    final CompetitionSummary? joined = await widget.controller
        .joinSelectedCompetition(
          inviteCode:
              _inviteCodeController.text.trim().isEmpty
                  ? null
                  : _inviteCodeController.text.trim(),
          passcode:
              _passcodeController.text.trim().isEmpty
                  ? null
                  : _passcodeController.text.trim(),
        );
    if (!mounted || joined == null) {
      return;
    }
    Navigator.of(context).pop();
  }
}

class _FastMatchEntitlementPanel extends StatelessWidget {
  const _FastMatchEntitlementPanel({required this.entitlement});

  final FastMatchEntitlementView entitlement;

  @override
  Widget build(BuildContext context) {
    return GteSurfacePanel(
      accentColor:
          entitlement.chargeRequiredNow
              ? GteShellTheme.accentCapital
              : GteShellTheme.accentWarm,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            'Fast Match entitlement',
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 8),
          Text(
            entitlement.serverRuleLabel,
            style: Theme.of(context).textTheme.bodyMedium,
          ),
          const SizedBox(height: 14),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: <Widget>[
              Chip(
                label: Text(
                  '${entitlement.freeMatchesRemaining} free remaining',
                ),
              ),
              Chip(label: Text('${entitlement.freeMatchesUsed} used')),
              const Chip(label: Text('FREE ENTRY')),
              Chip(label: Text(_humanizeStatus(entitlement.entitlementStatus))),
            ],
          ),
        ],
      ),
    );
  }
}

class _FastCupEscrowPanel extends StatelessWidget {
  const _FastCupEscrowPanel({required this.registration});

  final FastCupRegistrationView registration;

  @override
  Widget build(BuildContext context) {
    return GteSurfacePanel(
      accentColor:
          registration.isEscrowBacked
              ? GteShellTheme.accent
              : GteShellTheme.accentWarm,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Icon(
            registration.isEscrowBacked
                ? Icons.lock_outline
                : Icons.pending_actions_outlined,
            color:
                registration.isEscrowBacked
                    ? GteShellTheme.accent
                    : GteShellTheme.accentWarm,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  'Fast Cup registration',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const SizedBox(height: 8),
                Text(
                  'FREE ENTRY · GTEX PRIZE POOL. Registration status: ${registration.escrowStatusLabel.toLowerCase()}.',
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
                if (registration.walletLedgerId?.trim().isNotEmpty ==
                    true) ...<Widget>[
                  const SizedBox(height: 8),
                  Text(
                    'Ledger ${registration.walletLedgerId}',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

String _introCopy(CompetitionSummary competition) {
  if (competition.isNationalCompetition) {
    return 'Entering this national competition is free. Only national team squad rental carries a cost; review roster validity and rules before kickoff.';
  }
  return 'FREE ENTRY · GTEX PRIZE POOL. Every GTEX competition is free to enter with prizes funded by GTEX. Review the rules and start time before you confirm your place.';
}

String _acknowledgementCopy(CompetitionSummary competition) {
  if (competition.isNationalCompetition) {
    return 'I understand competition entry is free and national participation requires a valid rented squad and roster rules.';
  }
  return 'I understand this GTEX competition is free to enter and the GTEX-funded prize pool settles through published rules and verified match results.';
}

String _humanizeStatus(String value) {
  final String normalized = value.replaceAll('_', ' ').trim();
  if (normalized.isEmpty) {
    return value;
  }
  return normalized[0].toUpperCase() + normalized.substring(1);
}
