// GTEX Phase 1 Gate 1.2 & Phase 7 — Flutter Mobile Companion Zero-SVG Patch.
// Prepared for Stage B Antigravity full-repository integration into frontend/lib/widgets/gtex_zero_svg_widgets.dart.
//
// Antigravity Integration Steps:
// 1. Remove `flutter_svg` from frontend/pubspec.yaml and delete unused .svg assets in frontend/assets/.
// 2. Replace SvgPicture.asset / SvgPicture.network calls with GtexRasterLogo, GtexNonSvgCrest,
//    and GtexLivingBackgroundPainter below.
// 3. Verify with `grep -rn "flutter_svg\|\.svg" frontend/lib frontend/pubspec.yaml` returning 0 hits.
//
// Evidence Status: CODE PRESENT (Flutter SDK not installed in AI Studio container;
// scheduled for Antigravity `flutter test` & web build verification in Stage B).

import 'dart:math' as math;
import 'package:flutter/material.dart';

/// Zero-SVG raster logo widget consuming PNG/WebP brand assets with clean institutional fallback.
class GtexRasterLogo extends StatelessWidget {
  final String assetPath;
  final double size;

  const GtexRasterLogo({
    super.key,
    this.assetPath = 'assets/branding/gtex_logo_gold.webp',
    this.size = 36,
  });

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(8),
      child: Image.asset(
        assetPath,
        width: size,
        height: size,
        fit: BoxFit.cover,
        errorBuilder: (_, __, ___) => Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            color: const Color(0xFF0F223D),
            border: Border.all(color: const Color(0xFFD4AF37), width: 1.5),
            borderRadius: BorderRadius.circular(8),
          ),
          alignment: Alignment.center,
          child: const Icon(Icons.workspace_premium, color: Color(0xFFE8C766), size: 20),
        ),
      ),
    );
  }
}

/// Zero-SVG Flutter CustomPainter Club Crest backed by the exact same Crest3DSpec JSON
/// returned by FastAPI (`gtex-crest-3d-json-v1`).
class GtexNonSvgCrest extends StatelessWidget {
  final String shape; // shield | roundel | diamond | pennant
  final Color primaryColor;
  final Color metallicRimColor;
  final String initials;
  final double size;

  const GtexNonSvgCrest({
    super.key,
    required this.shape,
    required this.primaryColor,
    this.metallicRimColor = const Color(0xFFD4AF37),
    required this.initials,
    this.size = 56,
  });

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(
        painter: _GtexCrestPainter(
          shape: shape,
          primaryColor: primaryColor,
          rimColor: metallicRimColor,
        ),
        child: Center(
          child: Text(
            initials.toUpperCase(),
            style: TextStyle(
              color: const Color(0xFFF2F5FA),
              fontWeight: FontWeight.w700,
              fontSize: size * 0.25,
              letterSpacing: 1.0,
            ),
          ),
        ),
      ),
    );
  }
}

class _GtexCrestPainter extends CustomPainter {
  final String shape;
  final Color primaryColor;
  final Color rimColor;

  _GtexCrestPainter({
    required this.shape,
    required this.primaryColor,
    required this.rimColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final path = Path();

    if (shape == 'roundel') {
      path.addOval(Rect.fromCircle(center: Offset(w / 2, h / 2), radius: math.min(w, h) * 0.45));
    } else if (shape == 'diamond') {
      path
        ..moveTo(w * 0.5, h * 0.05)
        ..lineTo(w * 0.92, h * 0.5)
        ..lineTo(w * 0.5, h * 0.95)
        ..lineTo(w * 0.08, h * 0.5)
        ..close();
    } else {
      // Championship shield
      path
        ..moveTo(w * 0.14, h * 0.10)
        ..quadraticBezierTo(w * 0.5, h * 0.02, w * 0.86, h * 0.10)
        ..lineTo(w * 0.86, h * 0.54)
        ..quadraticBezierTo(w * 0.84, h * 0.84, w * 0.5, h * 0.96)
        ..quadraticBezierTo(w * 0.16, h * 0.84, w * 0.14, h * 0.54)
        ..close();
    }

    final fillPaint = Paint()
      ..color = primaryColor
      ..style = PaintingStyle.fill;
    final rimPaint = Paint()
      ..color = rimColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.6;

    canvas.drawPath(path, fillPaint);
    canvas.drawPath(path, rimPaint);
  }

  @override
  bool shouldRepaint(covariant _GtexCrestPainter oldDelegate) =>
      oldDelegate.shape != shape ||
      oldDelegate.primaryColor != primaryColor ||
      oldDelegate.rimColor != rimColor;
}

/// Zero-SVG atmospheric dark-navy & subtle floodlight radial painter replacing SVG background patterns.
class GtexLivingBackgroundPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final bg = Paint()..color = const Color(0xFF08111E);
    canvas.drawRect(Offset.zero & size, bg);

    final glow = Paint()
      ..shader = const RadialGradient(
        center: Alignment(0.0, -0.65),
        radius: 0.95,
        colors: [Color(0x28D4AF37), Color(0x0008111E)],
      ).createShader(Offset.zero & size);
    canvas.drawRect(Offset.zero & size, glow);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
