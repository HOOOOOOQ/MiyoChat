import 'dart:ui' show ImageFilter;

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../themes/theme_catalog.dart';

/// Menyimpan tema terpilih dan membangun ThemeData dari palet katalog.
/// Tema yang sama dipakai web lewat design/themes.json.
class ThemeController extends ChangeNotifier {
  static const _prefsKey = 'miyochat_theme_id';

  MiyoTheme _theme = MiyoThemeCatalog.themes.first;
  bool _loaded = false;

  MiyoTheme get theme => _theme;
  bool get loaded => _loaded;

  ThemeData get themeData => buildThemeData(_theme);

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    final id = prefs.getString(_prefsKey);
    _theme = MiyoThemeCatalog.byId(id);
    _loaded = true;
    notifyListeners();
  }

  Future<void> select(String id) async {
    _theme = MiyoThemeCatalog.byId(id);
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefsKey, _theme.id);
  }

  /// Kontras teks otomatis: pilih hitam/putih berdasarkan luminance.
  static Color onColor(Color background) =>
      background.computeLuminance() > 0.55 ? const Color(0xFF101018) : Colors.white;

  /// Bangun ThemeData lengkap dari satu tema katalog.
  static ThemeData buildThemeData(MiyoTheme theme) {
    final isDark = theme.isDark;
    final colorScheme = ColorScheme(
      brightness: isDark ? Brightness.dark : Brightness.light,
      primary: theme.accent,
      onPrimary: theme.accentText,
      secondary: theme.bubbleOut,
      onSecondary: theme.bubbleOutText,
      error: const Color(0xFFE5484D),
      onError: Colors.white,
      surface: theme.surface,
      onSurface: theme.text,
      outline: theme.border,
    );

    final base = isDark ? ThemeData.dark(useMaterial3: true) : ThemeData.light(useMaterial3: true);

    return base.copyWith(
      scaffoldBackgroundColor: theme.background,
      colorScheme: colorScheme,
      canvasColor: theme.background,
      dividerColor: theme.border,
      textTheme: base.textTheme.apply(
        bodyColor: theme.text,
        displayColor: theme.text,
        fontFamily: 'Roboto',
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: theme.background.withOpacity(theme.glass ? 0.7 : 1),
        foregroundColor: theme.text,
        elevation: 0,
        surfaceTintColor: Colors.transparent,
        centerTitle: false,
        titleTextStyle: TextStyle(
          color: theme.text,
          fontSize: 20,
          fontWeight: FontWeight.w700,
          letterSpacing: -0.3,
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: theme.surfaceAlt,
        hintStyle: TextStyle(color: theme.muted),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(theme.cardRadius * 0.6),
          borderSide: BorderSide(color: theme.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(theme.cardRadius * 0.6),
          borderSide: BorderSide(color: theme.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(theme.cardRadius * 0.6),
          borderSide: BorderSide(color: theme.accent, width: 1.6),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: theme.accent,
          foregroundColor: theme.accentText,
          minimumSize: const Size(0, 50),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(theme.cardRadius * 0.55),
          ),
        ),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: theme.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(theme.cardRadius)),
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: theme.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(theme.cardRadius)),
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: theme.surfaceAlt,
        contentTextStyle: TextStyle(color: theme.text),
        behavior: SnackBarBehavior.floating,
      ),
      listTileTheme: ListTileThemeData(iconColor: theme.muted, textColor: theme.text),
      iconTheme: IconThemeData(color: theme.muted),
      progressIndicatorTheme: ProgressIndicatorThemeData(color: theme.accent),
    );
  }

  /// Latar aplikasi: warna dasar + efek glass/blur untuk tema tertentu.
  static Widget backgroundFor(MiyoTheme theme, Widget child) {
    final gradient = _backgroundGradient(theme);
    if (!theme.glass) {
      return Container(
        decoration: BoxDecoration(gradient: gradient),
        child: child,
      );
    }
    // Tema glass memakai blur halus agar konten di belakang terasa lembut.
    return Container(
      decoration: BoxDecoration(gradient: gradient),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
        child: child,
      ),
    );
  }

  static LinearGradient _backgroundGradient(MiyoTheme theme) {
    final base = theme.background;
    final tint = Color.alphaBlend(theme.accent.withOpacity(0.22), base);
    return LinearGradient(
      begin: Alignment.topLeft,
      end: Alignment.bottomRight,
      colors: [Color.alphaBlend(Colors.white.withOpacity(theme.isDark ? 0.04 : 0.6), base), tint, base],
      stops: const [0, 0.55, 1],
    );
  }
}
