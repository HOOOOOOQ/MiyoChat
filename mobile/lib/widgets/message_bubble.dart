import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';

import '../models/models.dart';
import '../services/api_service.dart';
import '../services/e2ee_service.dart';
import '../themes/theme_catalog.dart';
import 'status_ticks.dart';

/// Bubble pesan dengan gaya sesuai tema (radius, gradien, outline, glass).
class MessageBubble extends StatefulWidget {
  final ChatMessage message;
  final bool mine;
  final MiyoTheme theme;
  final String myUserId;
  final ValueChanged<ChatMessage>? onRetry;

  const MessageBubble({
    super.key,
    required this.message,
    required this.mine,
    required this.theme,
    required this.myUserId,
    this.onRetry,
  });

  @override
  State<MessageBubble> createState() => _MessageBubbleState();
}

class _MessageBubbleState extends State<MessageBubble> {
  Uint8List? _imageBytes;
  bool _downloading = false;

  @override
  void initState() {
    super.initState();
    _loadMedia();
  }

  @override
  void didUpdateWidget(covariant MessageBubble oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.message.media?.url != widget.message.media?.url) _loadMedia();
  }

  /// Media diunduh dari URL bertanda tangan lalu didekripsi di memori.
  /// Tidak ada file plaintext yang tersimpan tanpa aksi pengguna.
  Future<void> _loadMedia() async {
    final media = widget.message.media;
    if (media == null || !media.isImage) return;
    try {
      final bytes = await ApiService.instance.download(media.url);
      final plain = media.keyBase64 != null
          ? await E2eeService.instance
              .decryptBytes(bytes, media.keyBase64!, media.ivBase64 ?? '', media.macBase64)
          : bytes;
      if (!mounted) return;
      setState(() => _imageBytes = Uint8List.fromList(plain));
    } catch (_) {
      // Biarkan placeholder tampil bila media gagal dimuat.
    }
  }

  Future<void> _downloadFile() async {
    final media = widget.message.media;
    if (media == null) return;
    setState(() => _downloading = true);
    try {
      final bytes = await ApiService.instance.download(media.url);
      final plain = media.keyBase64 != null
          ? await E2eeService.instance.decryptBytes(bytes, media.keyBase64!, media.ivBase64 ?? '', media.macBase64)
          : bytes;
      final directory = await getApplicationDocumentsDirectory();
      final file = File('${directory.path}/${media.name ?? 'miyochat-file'}');
      await file.writeAsBytes(plain);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Tersimpan: ${file.path}')),
      );
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(error.toString())),
      );
    } finally {
      if (mounted) setState(() => _downloading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = widget.theme;
    final mine = widget.mine;
    final radius = theme.bubbleRadius;
    final textColor = mine ? theme.bubbleOutText : theme.bubbleInText;
    final background = mine ? theme.bubbleOut : theme.bubbleIn;

    // Radius khusus per gaya bubble.
    BorderRadius borderRadius = BorderRadius.circular(radius);
    switch (theme.bubbleStyle) {
      case 'tail':
        borderRadius = BorderRadius.only(
          topLeft: Radius.circular(radius),
          topRight: Radius.circular(radius),
          bottomLeft: Radius.circular(radius),
          bottomRight: Radius.circular(mine ? 4 : radius),
        );
        break;
      case 'sharp':
      case 'pixel':
        borderRadius = mine
            ? BorderRadius.only(topLeft: Radius.circular(radius), bottomRight: Radius.circular(radius))
            : BorderRadius.only(topRight: Radius.circular(radius), bottomLeft: Radius.circular(radius));
        break;
      case 'outline':
        borderRadius = BorderRadius.circular(radius / 2);
        break;
    }

    Widget content;
    final media = widget.message.media;
    final text = widget.message.text;

    if (media != null) {
      content = Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          if (media.isImage)
            ClipRRect(
              borderRadius: BorderRadius.circular(radius * 0.6),
              child: _imageBytes != null
                  ? Image.memory(_imageBytes!, fit: BoxFit.cover, height: 220)
                  : Container(
                      height: 120,
                      alignment: Alignment.center,
                      color: Colors.black.withOpacity(0.15),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          ),
                          const SizedBox(width: 8),
                          Text('Mendekripsi gambar…', style: TextStyle(color: textColor, fontSize: 12)),
                        ],
                      ),
                    ),
            )
          else
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.insert_drive_file_rounded, size: 20, color: textColor),
                const SizedBox(width: 8),
                Flexible(
                  child: Text(
                    media.name ?? 'File',
                    style: TextStyle(color: textColor, fontSize: 13, fontWeight: FontWeight.w600),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                const SizedBox(width: 8),
                SizedBox(
                  width: 28,
                  height: 28,
                  child: _downloading
                      ? const Padding(
                          padding: EdgeInsets.all(6),
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : IconButton(
                          padding: EdgeInsets.zero,
                          icon: Icon(Icons.download_rounded, size: 20, color: textColor),
                          onPressed: _downloadFile,
                          tooltip: 'Unduh (didekripsi di perangkat)',
                        ),
                ),
              ],
            ),
          if (text != null && text.isNotEmpty && text != media.name)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(text, style: TextStyle(color: textColor, fontSize: 14)),
            ),
        ],
      );
    } else {
      final isLocked = text == null || text.startsWith('🔒');
      content = Text(
        text ?? '🔒 Tidak bisa didekripsi di perangkat ini',
        style: TextStyle(
          color: isLocked ? (mine ? textColor.withOpacity(0.85) : theme.muted) : textColor,
          fontSize: 14.5,
          height: 1.38,
          fontStyle: isLocked ? FontStyle.italic : FontStyle.normal,
        ),
      );
    }

    Widget bubble = Container(
      constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.74),
      padding: const EdgeInsets.fromLTRB(12, 9, 10, 6),
      decoration: BoxDecoration(
        gradient: mine && theme.bubbleOutGradient != null
            ? LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: theme.bubbleOutGradient!,
              )
            : null,
        color: mine && theme.bubbleOutGradient != null ? null : background,
        borderRadius: borderRadius,
        border: Border.all(
          color: theme.bubbleStyle == 'outline'
              ? theme.border
              : theme.glass
                  ? theme.border
                  : Colors.transparent,
          width: theme.bubbleStyle == 'outline' ? 1.6 : 1,
        ),
        boxShadow: [
          if (theme.bubbleStyle == 'glow')
            BoxShadow(
              color: (mine ? theme.bubbleOut : theme.accent).withOpacity(0.35),
              blurRadius: 18,
              offset: const Offset(0, 6),
            )
          else
            BoxShadow(
              color: Colors.black.withOpacity(0.10),
              blurRadius: 4,
              offset: const Offset(0, 1),
            ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          content,
          const SizedBox(height: 2),
          Row(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              Text(
                _formatTime(widget.message.createdAt),
                style: TextStyle(color: textColor.withOpacity(0.72), fontSize: 10),
              ),
              if (mine) ...[
                const SizedBox(width: 4),
                StatusTicks(
                  status: widget.message.statusFor(widget.myUserId),
                  color: textColor.withOpacity(0.72),
                  readColor: const Color(0xFF22D3EE),
                ),
              ],
            ],
          ),
        ],
      ),
    );

    if (theme.glass) {
      bubble = ClipRRect(
        borderRadius: borderRadius,
        child: BackdropFilter(
          filter: ui.ImageFilter.blur(sigmaX: 12, sigmaY: 12),
          child: bubble,
        ),
      );
    }

    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: GestureDetector(
        onTap: widget.message.failed ? () => widget.onRetry?.call(widget.message) : null,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 2, horizontal: 10),
          child: bubble,
        ),
      ),
    );
  }

  String _formatTime(DateTime date) {
    final hour = date.hour.toString().padLeft(2, '0');
    final minute = date.minute.toString().padLeft(2, '0');
    return '$hour:$minute';
  }
}
