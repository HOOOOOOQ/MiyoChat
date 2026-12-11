import 'package:flutter/material.dart';

import '../themes/theme_catalog.dart';

// Gradien tile/avatar: ungu kiri-atas → biru kanan-bawah (sama dengan
// linearGradient "miyo-bg-base" pada branding/logo-icon.svg).
// Diletakkan di tingkat file karena dipakai MiyoLogo DAN PeerAvatar.
const List<Color> _tileGradient = [
  Color(0xFFB44FF8),
  Color(0xFF8B37F0),
  Color(0xFF5626DC),
  Color(0xFF2A33D4),
  Color(0xFF1650E2),
  Color(0xFF4FBEFF),
];
// Stop sama dengan SVG (0, .14, .34, .52, .70, 1).
const List<double> _tileStops = [0.0, 0.14, 0.34, 0.52, 0.70, 1.0];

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
          colors: _tileGradient,
          stops: _tileStops,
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
        // (viewBox 1024, gelembung kaca + dua mata) agar logo di dalam aplikasi
        // tidak berbeda dari ikon launcher.
        // Kanvas selebar tile: koordinat painter identik dengan SVG, jadi
        // gelembung mengisi area yang sama seperti pada logo-icon.svg.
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
                colors: _tileGradient,
                stops: _tileStops,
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
  // Gelembung chat + dua mata, diekstrak dari branding/logo-icon.svg
  // (bbox 190..829 x 256..768). Dihaluskan Catmull-Rom → Bezier.
  static final Path _bubble = Path()
    ..moveTo(815, 424)
    ..cubicTo(824, 445, 829, 468, 829, 490)
    ..cubicTo(830, 512, 828, 537, 819, 556)
    ..cubicTo(810, 576, 790, 592, 774, 607)
    ..cubicTo(758, 622, 740, 635, 722, 647)
    ..cubicTo(705, 659, 689, 670, 671, 679)
    ..cubicTo(654, 688, 635, 693, 617, 700)
    ..cubicTo(599, 707, 582, 715, 565, 722)
    ..cubicTo(548, 728, 531, 736, 513, 740)
    ..cubicTo(495, 745, 476, 747, 457, 747)
    ..cubicTo(439, 747, 420, 744, 402, 739)
    ..cubicTo(384, 734, 375, 711, 351, 716)
    ..cubicTo(327, 721, 275, 776, 259, 768)
    ..cubicTo(242, 760, 258, 692, 252, 668)
    ..cubicTo(246, 644, 230, 638, 222, 622)
    ..cubicTo(213, 606, 206, 589, 200, 573)
    ..cubicTo(195, 556, 190, 538, 190, 521)
    ..cubicTo(189, 504, 189, 487, 195, 470)
    ..cubicTo(202, 454, 212, 437, 228, 424)
    ..cubicTo(243, 412, 276, 404, 289, 395)
    ..cubicTo(302, 385, 301, 377, 307, 369)
    ..cubicTo(312, 361, 315, 353, 320, 345)
    ..cubicTo(325, 337, 329, 329, 335, 322)
    ..cubicTo(342, 315, 350, 310, 358, 305)
    ..cubicTo(365, 300, 373, 297, 381, 293)
    ..cubicTo(389, 289, 397, 285, 405, 281)
    ..cubicTo(414, 277, 421, 274, 430, 271)
    ..cubicTo(439, 268, 448, 264, 457, 262)
    ..cubicTo(467, 260, 477, 259, 487, 258)
    ..cubicTo(497, 257, 507, 257, 518, 256)
    ..cubicTo(529, 256, 542, 256, 554, 256)
    ..cubicTo(567, 257, 580, 257, 596, 259)
    ..cubicTo(611, 260, 629, 261, 646, 266)
    ..cubicTo(662, 271, 680, 278, 694, 288)
    ..cubicTo(709, 297, 718, 311, 732, 325)
    ..cubicTo(747, 338, 767, 351, 781, 367)
    ..cubicTo(795, 384, 807, 404, 815, 424)
    ..close();

  @override
  void paint(Canvas canvas, Size size) {
    final scale = size.width / 1024;
    canvas.save();
    canvas.scale(scale);

    // Isi gelembung: ungu kiri-atas → biru kanan-bawah (sama seperti SVG)
    final body = Paint()
      ..shader = const LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [
          Color(0xFF7E2DEE),
          Color(0xFF4226D6),
          Color(0xFF1B31BF),
          Color(0xFF1450DC),
          Color(0xFF2E96FF),
        ],
        stops: [0.0, 0.26, 0.54, 0.80, 1.0],
      ).createShader(const Rect.fromLTWH(190, 256, 639, 512));
    canvas.drawPath(_bubble, body);

    // Rim kaca: garis terang yang ikut kontur, diblur agar terlihat seperti kaca
    final rim = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 26
      ..strokeJoin = StrokeJoin.round
      ..maskFilter = MaskFilter.blur(BlurStyle.normal, 9 * scale * 2)
      ..shader = const LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: [Color(0xF2FFFFFF), Color(0xC7D6E7FF), Color(0xB78CC8FF)],
      ).createShader(const Rect.fromLTWH(190, 256, 639, 516));
    canvas.drawPath(_bubble, rim);

    // Sorot kaca di bagian atas
    final sheen = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 30
      ..strokeCap = StrokeCap.round
      ..color = const Color(0x57FFFFFF);
    canvas.drawPath(
      Path()
        ..moveTo(250, 358)
        ..cubicTo(320, 292, 410, 258, 530, 250)
        ..cubicTo(650, 242, 760, 276, 838, 338),
      sheen,
    );

    // Dua mata
    final eyeFill = Paint()
      ..shader = const RadialGradient(
        colors: [Color(0xFFFFFFFF), Color(0xFFE2DCFE), Color(0xFFA3B6F4)],
        stops: [0.0, 0.42, 1.0],
      ).createShader(const Rect.fromLTWH(380, 440, 300, 160));
    canvas.drawCircle(const Offset(428, 491), 63, eyeFill);
    canvas.drawCircle(const Offset(618, 492), 61, eyeFill);

    // Kilau kecil di tiap mata
    final glint = Paint()..color = const Color(0xE6FFFFFF);
    canvas.drawOval(Rect.fromCenter(center: const Offset(406, 468), width: 48, height: 36), glint);
    canvas.drawOval(Rect.fromCenter(center: const Offset(597, 470), width: 44, height: 34), glint);

    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
