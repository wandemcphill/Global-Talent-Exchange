import 'package:flutter/material.dart';

import '../theme/gte_theme_tokens.dart';
import 'gte_shell_theme.dart';

class GteSurfacePanel extends StatefulWidget {
  const GteSurfacePanel({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(20),
    this.emphasized = false,
    this.onTap,
    this.accentColor,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final bool emphasized;
  final VoidCallback? onTap;
  final Color? accentColor;

  @override
  State<GteSurfacePanel> createState() => _GteSurfacePanelState();
}

class _GteSurfacePanelState extends State<GteSurfacePanel> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final GteThemeTokens tokens = GteShellTheme.tokensOf(context);
    final Color accent = widget.accentColor ?? tokens.accent;
    final BorderRadius radius = BorderRadius.circular(10);
    final Color surfaceColor =
        widget.emphasized ? tokens.panelElevated : tokens.panel;
    final Color borderColor =
        _hovered
            ? (widget.accentColor != null
                ? accent.withValues(alpha: 0.6)
                : tokens.outline)
            : (widget.emphasized
                ? tokens.outline.withValues(alpha: 0.85)
                : tokens.stroke);

    final Widget content = Container(
      constraints: const BoxConstraints(minWidth: 1, minHeight: 1),
      padding: widget.padding,
      decoration: BoxDecoration(
        color: surfaceColor,
        borderRadius: radius,
        border: Border.all(color: borderColor, width: 1),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: tokens.shadow.withValues(alpha: _hovered ? 0.42 : 0.3),
            blurRadius: _hovered ? 22 : 16,
            spreadRadius: -4,
            offset: Offset(0, _hovered ? 10 : 6),
          ),
        ],
      ),
      child: Material(type: MaterialType.transparency, child: widget.child),
    );

    final Widget animatedBody = AnimatedContainer(
      duration: const Duration(milliseconds: 180),
      curve: Curves.easeOutCubic,
      transform:
          Matrix4.identity()..translate(0.0, _hovered && widget.onTap != null ? -2.0 : 0.0),
      transformAlignment: Alignment.center,
      child: content,
    );

    if (widget.onTap == null) {
      return MouseRegion(
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: Material(color: Colors.transparent, child: animatedBody),
      );
    }

    return MouseRegion(
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: radius,
          onTap: widget.onTap,
          child: animatedBody,
        ),
      ),
    );
  }
}
