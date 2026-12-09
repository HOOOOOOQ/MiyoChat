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
        borderRadius: BorderRadius.circular(size * 0.28),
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
        child: SizedBox(
          width: size * 0.62,
          height: size * 0.62,
          child: Stack(
            alignment: Alignment.center,
            children: [
              // Gelembung chat putih
              ClipRRect(
                borderRadius: BorderRadius.circular(size * 0.3),
                child: Container(color: Colors.white),
              ),
              // Huruf M dengan gradien aksen
              ShaderMask(
                shaderCallback: (bounds) => const LinearGradient(
                  colors: [
                    Color(0xFFEC4899),
                    Color(0xFF8B5CF6),
                    Color(0xFF3B82F6),
                  ],
                ).createShader(bounds),
                child: Text(
                  'M',
                  style: TextStyle(
                    fontSize: size * 0.36,
                    fontWeight: FontWeight.w900,
                    color: Colors.white,
                    height: 1.05,
                    letterSpacing: -1,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );

    if (!showWordmark) return logo;

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        logo,
        SizedBox(width: size * 0.22),
        ShaderMask(
          shaderCallback: (bounds) => const LinearGradient(
            colors: [Color(0xFFEC4899), Color(0xFF8B5CF6), Color(0xFF3B82F6)],
          ).createShader(bounds),
          child: Text(
            'MiyoChat',
            style: TextStyle(
              fontSize: size * 0.5,
              fontWeight: FontWeight.w800,
              color: Colors.white,
              letterSpacing: -1,
            ),
          ),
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
