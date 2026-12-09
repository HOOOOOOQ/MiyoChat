import 'package:flutter/material.dart';

import '../themes/theme_catalog.dart';

/// Logo brand: gradien pink sakura → ungu → biru dengan gelembung "M".
/// Digambar sebagai widget agar tajam di semua ukuran (sama seperti SVG).
class MiyoLogo extends StatelessWidget {
  final double size;
  final bool showWordmark;

  const MiyoLogo({super.key, this.size = 96, this.showWordmark = false});

  @override
  Widget build(BuildContext context) {
    final logo = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(size * 0.23),
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: MiyoThemeCatalog.brandGradient,
        ),
        boxShadow: [
          BoxShadow(
            color: MiyoThemeCatalog.brandGradient[1].withOpacity(0.45),
            blurRadius: size * 0.4,
            offset: Offset(0, size * 0.12),
          ),
        ],
      ),
      child: Center(
        // Mark digambar dengan geometri yang SAMA seperti branding/logo-icon.svg
        // (viewBox 1024, gelembung + huruf M) agar logo di dalam aplikasi tidak
        // berbeda dari ikon launcher.
        // Kanvas selebar tile: koordinat di painter sama dengan SVG, jadi
        // gelembung otomatis mengisi ~63% tile seperti pada logo-icon.svg.
        child: SizedBox(
          width: size,
          height: size,
          child: CustomPaint(painter: _MiyoMarkPainter()),
        ),
      ),
    );

    if (!showWordmark) return logo;

    // Wordmark solid + aksen bar, sama seperti branding/logo-horizontal.svg.
    // Warna mengikuti tema supaya tetap terbaca di mode terang maupun gelap
    // (teks gradien dulu bisa jatuh di bawah kontras minimum).
    final onSurface = Theme.of(context).colorScheme.onSurface;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        logo,
        SizedBox(width: size * 0.22),
        Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'MiyoChat',
              style: TextStyle(
                fontSize: size * 0.46,
                fontWeight: FontWeight.w800,
                color: onSurface,
                letterSpacing: -1,
                height: 1.1,
              ),
            ),
            SizedBox(height: size * 0.09),
            Container(
              width: size * 0.62,
              height: size * 0.075,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(size * 0.05),
                gradient: const LinearGradient(
                  colors: [Color(0xFFFF9EC4), Color(0xFFB794FF), Color(0xFF60A5FA)],
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

/// Avatar bulat dengan inisial + gradien brand, atau foto profil Google.
class PeerAvatar extends StatelessWidget {
  final String name;
  final String? photoUrl;
  final double size;
  final bool online;

  const PeerAvatar({
    super.key,
    required this.name,
    this.photoUrl,
    this.size = 48,
    this.online = false,
  });

  @override
  Widget build(BuildContext context) {
    final initials = name
        .trim()
        .split(RegExp(r'\s+'))
        .take(2)
        .map((part) => part.isEmpty ? '' : part[0].toUpperCase())
        .join();

    return SizedBox(
      width: size,
      height: size,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Container(
            width: size,
            height: size,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(size * 0.34),
              gradient: const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: MiyoThemeCatalog.brandGradient,
              ),
            ),
            clipBehavior: Clip.antiAlias,
            child: photoUrl != null && photoUrl!.isNotEmpty
                ? Image.network(
                    photoUrl!,
                    fit: BoxFit.cover,
                    errorBuilder: (_, __, ___) => _initials(initials),
                  )
                : _initials(initials),
          ),
          if (online)
            Positioned(
              right: -1,
              bottom: -1,
              child: Container(
                width: size * 0.26,
                height: size * 0.26,
                decoration: BoxDecoration(
                  color: const Color(0xFF22C55E),
                  shape: BoxShape.circle,
                  border: Border.all(color: Theme.of(context).scaffoldBackgroundColor, width: 2),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _initials(String initials) => Center(
        child: Text(
          initials.isEmpty ? '?' : initials,
          style: TextStyle(
            color: Colors.white,
            fontWeight: FontWeight.w700,
            fontSize: size * 0.36,
          ),
        ),
      );
}

/// Mark MiyoChat: gelembung chat putih + huruf M bergradien.
///
/// Koordinat diambil apa adanya dari `branding/logo-icon.svg` (viewBox 0..1024)
/// lalu diskalakan ke ukuran kanvas, sehingga bentuknya identik dengan ikon SVG
/// dan tidak perlu aset PNG terpisah.
class _MiyoMarkPainter extends CustomPainter {
  // Jalur gelembung chat (sama dengan SVG).
  static final Path _bubble = Path()
    ..moveTo(512, 246)
    ..cubicTo(704, 246, 836, 356, 836, 512)
    ..cubicTo(836, 668, 704, 778, 512, 778)
    ..cubicTo(470, 778, 430, 774, 394, 766)
    ..lineTo(280, 822)
    ..cubicTo(262, 831, 244, 815, 248, 796)
    ..lineTo(268, 720)
    ..cubicTo(214, 674, 188, 598, 188, 512)
    ..cubicTo(188, 356, 320, 246, 512, 246)
    ..close();

  // Huruf M: puncak tengah di 520 agar seimbang di dalam gelembung.
  static final Path _letter = Path()
    ..moveTo(392, 590)
    ..lineTo(392, 430)
    ..lineTo(512, 520)
    ..lineTo(632, 430)
    ..lineTo(632, 590);

  @override
  void paint(Canvas canvas, Size size) {
    final scale = size.width / 1024;
    canvas.save();
    canvas.scale(scale);

    canvas.drawPath(_bubble, Paint()..color = Colors.white);

    final stroke = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 62
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..shader = const LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [Color(0xFFEC4899), Color(0xFF8B5CF6), Color(0xFF3B82F6)],
      ).createShader(const Rect.fromLTWH(392, 430, 240, 160));
    canvas.drawPath(_letter, stroke);

    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
