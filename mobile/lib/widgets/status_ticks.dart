import 'package:flutter/material.dart';

import '../models/models.dart';

/// Centang status pesan: jam (mengirim), satu centang (terkirim),
/// dua centang (sampai), dua centang berwarna (dibaca), ikon error (gagal).
class StatusTicks extends StatelessWidget {
  final MessageStatus status;
  final Color color;
  final Color readColor;

  const StatusTicks({
    super.key,
    required this.status,
    required this.color,
    this.readColor = const Color(0xFF22D3EE),
  });

  @override
  Widget build(BuildContext context) {
    switch (status) {
      case MessageStatus.sending:
        return Icon(Icons.schedule_rounded, size: 14, color: color);
      case MessageStatus.sent:
        return Icon(Icons.check_rounded, size: 15, color: color);
      case MessageStatus.delivered:
        return Icon(Icons.done_all_rounded, size: 15, color: color);
      case MessageStatus.read:
        return Icon(Icons.done_all_rounded, size: 15, color: readColor);
      case MessageStatus.failed:
        return const Icon(Icons.error_outline_rounded, size: 15, color: Color(0xFFEF4444));
    }
  }
}
