import 'dart:async';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../models/models.dart';
import '../services/api_service.dart';
import '../state/chat_controller.dart';
import '../state/theme_controller.dart';
import '../widgets/message_bubble.dart';
import '../widgets/miyo_logo.dart';

/// Ruang chat: bubble, pemisah tanggal, indikator mengetik, lampiran,
/// dan status kirim/baca.
class ChatScreen extends StatefulWidget {
  final String conversationId;
  const ChatScreen({super.key, required this.conversationId});

  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  final _textController = TextEditingController();
  final _scrollController = ScrollController();
  final _picker = ImagePicker();
  Timer? _typingTimer;
  DateTime _lastTypingSent = DateTime.fromMillisecondsSinceEpoch(0);
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final chat = context.read<ChatController>();
      await chat.openConversation(widget.conversationId);
      _scrollToBottom(animated: false);
    });
    _scrollController.addListener(_onScroll);
  }

  @override
  void dispose() {
    _typingTimer?.cancel();
    _textController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  void _onScroll() {
    // Muat pesan lama saat pengguna berada di atas.
    if (_scrollController.hasClients && _scrollController.position.pixels < 80) {
      final chat = context.read<ChatController>();
      final messages = chat.messagesFor(widget.conversationId);
      if (messages.isNotEmpty) {
        chat.loadMessages(widget.conversationId, before: messages.first.id);
      }
    }
  }

  void _scrollToBottom({bool animated = true}) {
    if (!_scrollController.hasClients) return;
    final target = _scrollController.position.maxScrollExtent;
    if (animated) {
      _scrollController.animateTo(target,
          duration: const Duration(milliseconds: 250), curve: Curves.easeOut);
    } else {
      _scrollController.jumpTo(target);
    }
  }

  void _onChanged(String value) {
    final chat = context.read<ChatController>();
    final now = DateTime.now();
    if (now.difference(_lastTypingSent).inMilliseconds > 2500 && value.trim().isNotEmpty) {
      _lastTypingSent = now;
      chat.notifyTyping(widget.conversationId, true);
    }
    _typingTimer?.cancel();
    _typingTimer = Timer(const Duration(milliseconds: 2200), () {
      chat.notifyTyping(widget.conversationId, false);
    });
  }

  Future<void> _send() async {
    final text = _textController.text.trim();
    if (text.isEmpty || _sending) return;
    _textController.clear();
    setState(() => _sending = true);
    final chat = context.read<ChatController>();
    chat.notifyTyping(widget.conversationId, false);
    try {
      await chat.sendText(widget.conversationId, text);
      _scrollToBottom();
    } on ApiException catch (error) {
      if (!mounted) return;
      _textController.text = text;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(error.message)));
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _attach(ImageSource source) async {
    final picked = await _picker.pickMedia();
    if (picked == null) return;
    final bytes = await picked.readAsBytes();
    final name = picked.name.isNotEmpty ? picked.name : 'lampiran';
    try {
      await context.read<ChatController>().sendFile(
            conversationId: widget.conversationId,
            filename: name,
            mimeType: picked.mimeType ?? 'application/octet-stream',
            bytes: bytes,
          );
      _scrollToBottom();
    } on ApiException catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(error.message)));
    }
  }

  void _showAttachSheet() {
    final theme = context.read<ThemeController>().theme;
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: theme.surface,
      builder: (sheetContext) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_library_rounded),
              title: const Text('Galeri'),
              onTap: () {
                Navigator.pop(sheetContext);
                _attach(ImageSource.gallery);
              },
            ),
            ListTile(
              leading: const Icon(Icons.photo_camera_rounded),
              title: const Text('Kamera'),
              onTap: () {
                Navigator.pop(sheetContext);
                _attach(ImageSource.camera);
              },
            ),
            ListTile(
              leading: const Icon(Icons.folder_rounded),
              title: const Text('File'),
              onTap: () {
                Navigator.pop(sheetContext);
                _attach(ImageSource.gallery);
              },
            ),
            Padding(
              padding: const EdgeInsets.all(12),
              child: Text(
                'File dienkripsi di perangkat sebelum diunggah (maks 10 MB).',
                style: TextStyle(color: theme.muted, fontSize: 11.5),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = context.watch<ThemeController>().theme;
    final chat = context.watch<ChatController>();
    final myUserId = chat.myUserId ?? '';
    final messages = chat.messagesFor(widget.conversationId);
    final conversation = chat.activeConversation;
    final peer = conversation?.peer;
    final typing = chat.peerIsTyping(widget.conversationId);

    // Auto-scroll saat pesan baru muncul.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollController.hasClients &&
          _scrollController.position.pixels >= _scrollController.position.maxScrollExtent - 140) {
        _scrollToBottom();
      }
    });

    return Scaffold(
      backgroundColor: theme.background,
      appBar: AppBar(
        backgroundColor: theme.surface,
        leading: IconButton(
          icon: Icon(Icons.arrow_back_rounded, color: theme.text),
          onPressed: () => Navigator.of(context).pop(),
        ),
        title: Row(
          children: [
            PeerAvatar(name: peer?.displayName ?? 'Chat', photoUrl: peer?.photoUrl, size: 38, online: peer != null && chat.online.contains(peer.id)),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    peer?.displayName ?? 'Chat',
                    style: TextStyle(color: theme.text, fontSize: 15.5, fontWeight: FontWeight.w700),
                    overflow: TextOverflow.ellipsis,
                  ),
                  Text(
                    typing ? 'sedang mengetik…' : 'terenkripsi end-to-end',
                    style: TextStyle(
                      color: typing ? theme.accent : theme.muted,
                      fontSize: 11,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
      body: Container(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: theme.glass
                ? [
                    theme.background.withOpacity(0.92),
                    theme.surfaceAlt.withOpacity(0.55),
                  ]
                : [theme.background, theme.background],
          ),
        ),
        child: Column(
          children: [
            Expanded(
              child: messages.isEmpty
                  ? Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.lock_rounded, size: 40, color: theme.muted),
                          const SizedBox(height: 10),
                          Text(
                            'Mulai percakapan terenkripsi',
                            style: TextStyle(color: theme.text, fontWeight: FontWeight.w600),
                          ),
                          Text(
                            'Pesan pertama Anda juga dilindungi E2EE.',
                            style: TextStyle(color: theme.muted, fontSize: 12.5),
                          ),
                        ],
                      ),
                    )
                  : ListView.builder(
                      controller: _scrollController,
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      itemCount: _itemCount(messages),
                      itemBuilder: (context, index) {
                        final item = _itemAt(messages, index);
                        if (item is DateTime) {
                          return _DateSeparator(date: item, theme: theme);
                        }
                        final message = item as ChatMessage;
                        return MessageBubble(
                          message: message,
                          mine: message.senderId == myUserId,
                          theme: theme,
                          myUserId: myUserId,
                          onRetry: (failed) => context.read<ChatController>().retry(failed),
                        );
                      },
                    ),
            ),
            if (typing)
              Padding(
                padding: const EdgeInsets.only(left: 18, bottom: 4),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text(
                    '${peer?.displayName ?? 'Teman'} sedang mengetik…',
                    style: TextStyle(color: theme.muted, fontSize: 11.5, fontStyle: FontStyle.italic),
                  ),
                ),
              ),
            Container(
              padding: EdgeInsets.fromLTRB(8, 8, 8, 8 + MediaQuery.of(context).viewInsets.bottom),
              decoration: BoxDecoration(
                color: theme.surface,
                border: Border(top: BorderSide(color: theme.border)),
              ),
              child: SafeArea(
                top: false,
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    IconButton(
                      icon: Icon(Icons.attach_file_rounded, color: theme.muted),
                      onPressed: _showAttachSheet,
                      tooltip: 'Lampiran',
                    ),
                    Expanded(
                      child: TextField(
                        controller: _textController,
                        onChanged: _onChanged,
                        minLines: 1,
                        maxLines: 5,
                        textCapitalization: TextCapitalization.sentences,
                        style: TextStyle(color: theme.text, fontSize: 14.5),
                        decoration: InputDecoration(
                          isDense: true,
                          hintText: 'Tulis pesan terenkripsi…',
                          hintStyle: TextStyle(color: theme.muted),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                        ),
                        onSubmitted: (_) => _send(),
                      ),
                    ),
                    const SizedBox(width: 6),
                    SizedBox(
                      width: 46,
                      height: 46,
                      child: FilledButton(
                        style: FilledButton.styleFrom(
                          padding: EdgeInsets.zero,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(theme.bubbleRadius * 0.7),
                          ),
                        ),
                        onPressed: _sending ? null : _send,
                        child: _sending
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Icon(Icons.send_rounded, size: 20),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Sisipkan pemisah tanggal di antara pesan yang berbeda hari.
  int _itemCount(List<ChatMessage> messages) {
    if (messages.isEmpty) return 0;
    var count = messages.length;
    for (var i = 0; i < messages.length; i++) {
      if (i == 0 || !_sameDay(messages[i].createdAt, messages[i - 1].createdAt)) count++;
    }
    return count;
  }

  dynamic _itemAt(List<ChatMessage> messages, int index) {
    var cursor = 0;
    for (var i = 0; i < messages.length; i++) {
      if (i == 0 || !_sameDay(messages[i].createdAt, messages[i - 1].createdAt)) {
        if (cursor == index) return DateTime(messages[i].createdAt.year, messages[i].createdAt.month, messages[i].createdAt.day);
        cursor++;
      }
      if (cursor == index) return messages[i];
      cursor++;
    }
    return messages.last;
  }

  bool _sameDay(DateTime a, DateTime b) =>
      a.year == b.year && a.month == b.month && a.day == b.day;
}

class _DateSeparator extends StatelessWidget {
  final DateTime date;
  final dynamic theme;
  const _DateSeparator({required this.date, required this.theme});

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final label = date == today
        ? 'Hari ini'
        : date == today.subtract(const Duration(days: 1))
            ? 'Kemarin'
            : '${date.day}/${date.month}/${date.year}';
    return Center(
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 10),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
        decoration: BoxDecoration(
          color: theme.surface,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: theme.border),
        ),
        child: Text(label, style: TextStyle(color: theme.muted, fontSize: 11, fontWeight: FontWeight.w600)),
      ),
    );
  }
}
