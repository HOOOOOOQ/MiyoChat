import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:miyochat/themes/theme_catalog.dart';
import 'package:miyochat/widgets/miyo_logo.dart';
import 'package:miyochat/widgets/status_ticks.dart';
import 'package:miyochat/models/models.dart';

// Tes Flutter yang tidak memerlukan jaringan/Google Services.
// Dijalankan di CI (flutter test) sebelum membangun APK.

void main() {
  group('Katalog tema', () {
    test('berisi tepat 21 tema dengan id unik', () {
      expect(MiyoThemeCatalog.themes.length, 21);
      final ids = MiyoThemeCatalog.themes.map((theme) => theme.id).toSet();
      expect(ids.length, 21);
    });

    test('setiap tema punya palet nyata dan kontras teks memadai', () {
      for (final theme in MiyoThemeCatalog.themes) {
        // Bubble keluar: teks harus terbaca di atas warna/gradien.
        final backgrounds = theme.bubbleOutGradient ?? [theme.bubbleOut];
        for (final background in backgrounds) {
          final contrast = _contrastRatio(theme.bubbleOutText, background);
          expect(
            contrast,
            greaterThanOrEqualTo(3.0),
            reason: 'Kontras teks tema ${theme.name} terlalu rendah ($contrast)',
          );
        }
        // Teks utama di latar aplikasi.
        expect(
          _contrastRatio(theme.text, theme.background),
          greaterThanOrEqualTo(4.5),
          reason: 'Teks tema ${theme.name} tidak terbaca di latar',
        );
      }
    });

    test('byId jatuh ke tema default untuk id tak dikenal', () {
      expect(MiyoThemeCatalog.byId('tidak-ada').id, MiyoThemeCatalog.themes.first.id);
      expect(MiyoThemeCatalog.byId('pixel-art').name, 'Pixel Art');
    });
  });

  group('Status pesan', () {
    test('urutan pending → terkirim → sampai → dibaca', () {
      final base = ChatMessage(
        id: '1',
        conversationId: 'c',
        senderId: 'me',
        kind: 'text',
        ciphertext: null,
        deliveredBy: const [],
        readBy: const [],
        createdAt: DateTime.now(),
      );
      expect(base.statusFor('me'), MessageStatus.sent);
      expect(base.copyWith(pending: true).statusFor('me'), MessageStatus.sending);
      expect(
        base.copyWith(deliveredBy: const ['peer']).statusFor('me'),
        MessageStatus.delivered,
      );
      expect(
        base.copyWith(readBy: const ['peer']).statusFor('me'),
        MessageStatus.read,
      );
      expect(base.copyWith(failed: true).statusFor('me'), MessageStatus.failed);
    });
  });

  group('Widget dasar', () {
    testWidgets('MiyoLogo tampil tanpa overflow', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(home: Scaffold(body: Center(child: MiyoLogo(size: 96)))),
      );
      expect(find.byType(MiyoLogo), findsOneWidget);
      expect(find.text('M'), findsOneWidget);
    });

    testWidgets('StatusTicks menampilkan ikon sesuai status', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: Row(
              children: [
                StatusTicks(status: MessageStatus.sending, color: Colors.grey),
                StatusTicks(status: MessageStatus.read, color: Colors.grey),
                StatusTicks(status: MessageStatus.failed, color: Colors.grey),
              ],
            ),
          ),
        ),
      );
      expect(find.byIcon(Icons.schedule_rounded), findsOneWidget);
      expect(find.byIcon(Icons.done_all_rounded), findsOneWidget);
      expect(find.byIcon(Icons.error_outline_rounded), findsOneWidget);
    });
  });
}

/// Rasio kontras WCAG untuk dua warna (1–21).
double _contrastRatio(Color a, Color b) {
  final la = a.computeLuminance();
  final lb = b.computeLuminance();
  final lighter = la > lb ? la : lb;
  final darker = la > lb ? lb : la;
  return (lighter + 0.05) / (darker + 0.05);
}
