import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/models.dart';
import '../services/api_service.dart';
import '../services/realtime_service.dart';
import '../state/auth_controller.dart';
import '../state/chat_controller.dart';
import '../state/theme_controller.dart';
import '../themes/theme_catalog.dart';
import '../widgets/miyo_logo.dart';
import 'chat_screen.dart';
import 'settings_screen.dart';

/// Daftar chat: pesan terakhir, waktu, badge unread, pencarian username.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final _searchController = TextEditingController();
  List<Peer> _results = const [];
  bool _searching = false;
  String? _searchError;

  @override
  void initState() {
    super.initState();
    // Sinkron ringan saat layar dibuka; koneksi realtime sudah disiapkan
    // oleh _RootScreen setelah status sesi menjadi signedIn.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) context.read<ChatController>().refreshConversations();
    });
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _search(String query) async {
    final text = query.trim();
    if (text.length < 2) {
      setState(() => _results = const []);
      return;
    }
    setState(() {
      _searching = true;
      _searchError = null;
    });
    try {
      final result = await ApiService.instance.get('/users/search', query: {'q': text})
          as Map<String, dynamic>;
      final users = (result['users'] as List)
          .map((json) => Peer.fromJson((json as Map).cast<String, dynamic>()))
          .toList();
      if (mounted) setState(() => _results = users);
    } on ApiException catch (error) {
      if (mounted) setState(() => _searchError = error.message);
    } finally {
      if (mounted) setState(() => _searching = false);
    }
  }

  Future<void> _openChat(String conversationId) async {
    await Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => ChatScreen(conversationId: conversationId)),
    );
    if (mounted) context.read<ChatController>().refreshConversations();
  }

  Future<void> _startWith(String username) async {
    try {
      final id = await context.read<ChatController>().startChatWith(username);
      _searchController.clear();
      setState(() => _results = const []);
      await _openChat(id);
    } on ApiException catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(error.message)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = context.watch<ThemeController>().theme;
    final chat = context.watch<ChatController>();
    final auth = context.watch<AuthController>();
    final user = auth.user;

    return Scaffold(
      backgroundColor: theme.background,
      body: SafeArea(
        child: Column(
          children: [
            // Header brand dengan logo
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 14, 10, 8),
              child: Row(
                children: [
                  const MiyoLogo(size: 42),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'MiyoChat',
                          style: TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w800,
                            letterSpacing: -0.7,
                          ),
                        ),
                        Row(
                          children: [
                            Container(
                              width: 7,
                              height: 7,
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                color: chat.connection == RealtimeStatus.connected
                                    ? const Color(0xFF22C55E)
                                    : const Color(0xFFF59E0B),
                              ),
                            ),
                            const SizedBox(width: 6),
                            Text(
                              chat.connection == RealtimeStatus.connected
                                  ? 'Terenkripsi & terhubung'
                                  : 'Menyambung ulang…',
                              style: TextStyle(color: theme.muted, fontSize: 11.5),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: 'Pengaturan',
                    onPressed: () => Navigator.of(context).push(
                      MaterialPageRoute(builder: (_) => const SettingsScreen()),
                    ),
                    icon: Icon(Icons.settings_rounded, color: theme.muted),
                  ),
                ],
              ),
            ),

            // Pencarian username
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              child: TextField(
                controller: _searchController,
                onChanged: _search,
                style: TextStyle(color: theme.text, fontSize: 14),
                decoration: InputDecoration(
                  isDense: true,
                  hintText: 'Cari username…',
                  prefixIcon: Icon(Icons.search_rounded, color: theme.muted, size: 20),
                  suffixIcon: _searchController.text.isEmpty
                      ? null
                      : IconButton(
                          icon: Icon(Icons.close_rounded, size: 18, color: theme.muted),
                          onPressed: () {
                            _searchController.clear();
                            setState(() => _results = const []);
                          },
                        ),
                ),
              ),
            ),

            if (_searching)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: LinearProgressIndicator(minHeight: 2, backgroundColor: theme.surfaceAlt),
              ),
            if (_searchError != null)
              Padding(
                padding: const EdgeInsets.all(12),
                child: Text(_searchError!, style: const TextStyle(color: Color(0xFFE5484D))),
              ),
            if (_results.isNotEmpty)
              Expanded(
                flex: 0,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 260),
                  child: ListView(
                    shrinkWrap: true,
                    children: _results
                        .map((peer) => ListTile(
                              leading: PeerAvatar(name: peer.displayName, photoUrl: peer.photoUrl, size: 38),
                              title: Text('@${peer.username}', style: TextStyle(color: theme.text)),
                              subtitle: Text(peer.displayName,
                                  style: TextStyle(color: theme.muted, fontSize: 12)),
                              onTap: () => peer.username != null ? _startWith(peer.username!) : null,
                            ))
                        .toList(),
                  ),
                ),
              ),

            Expanded(
              child: RefreshIndicator(
                onRefresh: () => context.read<ChatController>().refreshConversations(),
                color: theme.accent,
                child: chat.conversations.isEmpty
                    ? ListView(
                        children: [
                          const SizedBox(height: 80),
                          Center(
                            child: Column(
                              children: [
                                Icon(Icons.forum_outlined, size: 54, color: theme.muted),
                                const SizedBox(height: 12),
                                Text('Belum ada percakapan',
                                    style: TextStyle(color: theme.text, fontWeight: FontWeight.w600)),
                                const SizedBox(height: 6),
                                Text(
                                  'Cari username teman di atas\nuntuk memulai chat terenkripsi.',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(color: theme.muted, fontSize: 12.5, height: 1.6),
                                ),
                              ],
                            ),
                          ),
                        ],
                      )
                    : ListView.builder(
                        padding: const EdgeInsets.only(bottom: 90),
                        itemCount: chat.conversations.length,
                        itemBuilder: (context, index) {
                          final conversation = chat.conversations[index];
                          return _ConversationTile(
                            conversation: conversation,
                            theme: theme,
                            myUserId: user?.id ?? '',
                            typing: chat.peerIsTyping(conversation.id),
                            online: conversation.peer != null && chat.online.contains(conversation.peer!.id),
                            onTap: () => _openChat(conversation.id),
                          );
                        },
                      ),
              ),
            ),
            if (user != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Text(
                  '@${user.username ?? '-'} · ${user.label}',
                  style: TextStyle(color: theme.muted, fontSize: 11),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _ConversationTile extends StatelessWidget {
  final ConversationSummary conversation;
  final MiyoTheme theme;
  final String myUserId;
  final bool typing;
  final bool online;
  final VoidCallback onTap;

  const _ConversationTile({
    required this.conversation,
    required this.theme,
    required this.myUserId,
    required this.typing,
    required this.online,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final peer = conversation.peer;
    final unread = conversation.unreadCount;
    final mine = conversation.lastSenderId == myUserId;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        child: Row(
          children: [
            PeerAvatar(
              name: peer?.displayName ?? 'Percakapan',
              photoUrl: peer?.photoUrl,
              size: 50,
              online: online,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          peer?.displayName ?? 'Percakapan',
                          style: TextStyle(
                            color: theme.text,
                            fontWeight: unread > 0 ? FontWeight.w800 : FontWeight.w600,
                            fontSize: 15,
                          ),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      Text(
                        _relativeTime(conversation.lastAt),
                        style: TextStyle(
                          color: unread > 0 ? theme.accent : theme.muted,
                          fontSize: 11,
                          fontWeight: unread > 0 ? FontWeight.w700 : FontWeight.w500,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 3),
                  Row(
                    children: [
                      if (mine) ...[
                        Icon(
                          conversation.lastReadByPeer
                              ? Icons.done_all_rounded
                              : Icons.check_rounded,
                          size: 14,
                          color: conversation.lastReadByPeer ? const Color(0xFF22D3EE) : theme.muted,
                        ),
                        const SizedBox(width: 3),
                      ],
                      Expanded(
                        child: Text(
                          typing
                              ? 'sedang mengetik…'
                              : conversation.lastIsMedia
                                  ? '📎 Media'
                                  : (conversation.lastText ?? 'Belum ada pesan'),
                          style: TextStyle(
                            color: typing ? theme.accent : theme.muted,
                            fontSize: 12.5,
                            fontStyle: typing ? FontStyle.italic : FontStyle.normal,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      if (unread > 0)
                        Container(
                          margin: const EdgeInsets.only(left: 6),
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                          decoration: BoxDecoration(
                            color: theme.accent,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            unread > 99 ? '99+' : '$unread',
                            style: TextStyle(
                              color: theme.accentText,
                              fontSize: 10.5,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  String _relativeTime(DateTime? date) {
    if (date == null) return '';
    final now = DateTime.now();
    final diff = now.difference(date);
    if (diff.inMinutes < 1) return 'baru';
    if (diff.inHours < 1) return '${diff.inMinutes}m';
    if (date.day == now.day && date.month == now.month) {
      return '${date.hour.toString().padLeft(2, '0')}:${date.minute.toString().padLeft(2, '0')}';
    }
    final yesterday = now.subtract(const Duration(days: 1));
    if (date.day == yesterday.day && date.month == yesterday.month) return 'kemarin';
    return '${date.day}/${date.month}';
  }
}
