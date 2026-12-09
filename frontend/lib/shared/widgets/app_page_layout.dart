import 'package:flutter/material.dart';

import '../../core/constants/app_breakpoints.dart';
import '../../widgets/gte_shell_theme.dart';

class AppPageLayout extends StatelessWidget {
  const AppPageLayout({
    super.key,
    required this.title,
    required this.subtitle,
    required this.children,
    this.trailing,
  });

  final String title;
  final String subtitle;
  final List<Widget> children;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final tokens = GteShellTheme.tokensOf(context);
    final bool hasSubtitle = subtitle.trim().isNotEmpty;

    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints constraints) {
        final double horizontalPadding =
            constraints.maxWidth >= AppBreakpoints.medium
                ? tokens.spaceLg
                : tokens.spaceMd;
        final double bottomPadding =
            MediaQuery.viewPaddingOf(context).bottom + 112;

        final List<Widget> content = <Widget>[
          Padding(
            padding: EdgeInsets.only(bottom: tokens.spaceMd),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            title,
                            style: Theme.of(
                              context,
                            ).textTheme.displaySmall?.copyWith(
                              fontFamily: 'BarlowCondensed',
                              fontWeight: FontWeight.w700,
                              color: tokens.textPrimary,
                              letterSpacing: 0.2,
                            ),
                          ),
                          if (hasSubtitle) ...<Widget>[
                            SizedBox(height: tokens.spaceXs),
                            ConstrainedBox(
                              constraints: const BoxConstraints(maxWidth: 920),
                              child: Text(
                                subtitle,
                                style: Theme.of(context).textTheme.bodyMedium
                                    ?.copyWith(color: tokens.textMuted),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    if (trailing != null) ...<Widget>[
                      SizedBox(width: tokens.spaceMd),
                      trailing!,
                    ],
                  ],
                ),
                SizedBox(height: tokens.spaceMd),
                Container(height: 1, color: tokens.stroke),
              ],
            ),
          ),
        ];

        for (final Widget child in children) {
          content
            ..add(SizedBox(height: tokens.spaceMd))
            ..add(child);
        }

        return Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 1500),
            child: ListView(
              padding: EdgeInsets.fromLTRB(
                horizontalPadding,
                tokens.spaceLg,
                horizontalPadding,
                bottomPadding,
              ),
              children: content,
            ),
          ),
        );
      },
    );
  }
}
