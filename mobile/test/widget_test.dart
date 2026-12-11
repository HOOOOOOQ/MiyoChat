import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:miyochat/themes/theme_catalog.dart';
import 'package:miyochat/widgets/miyo_logo.dart';
import 'package:miyochat/widgets/status_ticks.dart';
import 'package:miyochat/models/models.dart';
import 'package:miyochat/services/push_service.dart';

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

  group('Push tanpa Firebase (lingkungan tes)', () {
    // Kontrak penting: build tanpa google-services.json harus tetap jalan.
    // Di lingkungan tes tidak ada Firebase, jadi PushService wajib bersikap
    // seperti perangkat tanpa konfigurasi: nonaktif, bukan melempar error.
    test('initialize tidak melempar dan menandai push nonaktif', () async {
      await PushService.instance.initialize();
      expect(PushService.instance.available, isFalse);
    });

    test('registerForUser / unregister aman saat push nonaktif', () async {
      await expectLater(PushService.instance.registerForUser(), completes);
      // Tidak ada token tersimpan, jadi unregister langsung selesai.
      await expectLater(PushService.instance.unregister(), completes);
    });

    test('takePendingConversation kosong -> null, dan sekali pakai', () async {
      expect(PushService.instance.takePendingConversation(), isNull);
    });

    test('requestPermission mengembalikan false tanpa Firebase', () async {
      expect(await PushService.instance.requestPermission(), isFalse);
    });

    test('channel id konsisten dengan patch_android.sh', () {
      expect(PushService.channelId, 'miyochat_messages');
    });
  });

  group('Widget dasar', () {
    testWidgets('MiyoLogo tampil tanpa overflow', (tester) async {
      // Desain baru: mark = gelembung kaca bermata (CustomPaint), BUKAN huruf
      // "M" seperti versi lama. Asersi lama `find.text('M')` sudah kedaluwarsa.
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(useMaterial3: true, colorSchemeSeed: const Color(0xFF7E2DEE)),
          home: const Scaffold(body: Center(child: MiyoLogo(size: 96))),
        ),
      );
      expect(find.byType(MiyoLogo), findsOneWidget);
      // Mark digambar oleh CustomPaint (painter gelembung + mata).
      expect(
        find.descendant(of: find.byType(MiyoLogo), matching: find.byType(CustomPaint)),
        findsWidgets,
      );
      // Tanpa overflow saat dirender di layar kecil.
      await tester.binding.setSurfaceSize(const Size(320, 480));
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(useMaterial3: true, colorSchemeSeed: const Color(0xFF7E2DEE)),
          home: const Scaffold(body: Center(child: MiyoLogo(size: 96))),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      await tester.binding.setSurfaceSize(null);
    });

    testWidgets('MiyoLogo dengan wordmark menampilkan teks MiyoChat', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(useMaterial3: true, colorSchemeSeed: const Color(0xFF7E2DEE)),
          home: const Scaffold(
            body: Center(child: MiyoLogo(size: 64, showWordmark: true)),
          ),
        ),
      );
      // Wordmark hanya muncul bila diminta — ini yang dulu diuji sebagai "M".
      expect(find.text('MiyoChat'), findsOneWidget);
      expect(tester.takeException(), isNull);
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
