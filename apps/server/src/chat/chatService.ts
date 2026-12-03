import { MAX_CHAT_LENGTH, type ChatMessageDTO } from '@imperium/shared';
import { TokenBucket } from '../net/rateLimit.js';
import type { ChatRecord, GameRepository } from '../persistence/repository.js';
import { GameError, sanitizeChat, toChatDTO } from '../game/rules.js';

/**
 * Chat del mundo y de alianza. Los mensajes se validan, se limpian, se limitan
 * por frecuencia, se persisten y después se difunden a los destinatarios.
 */
export class ChatService {
  private buckets = new Map<string, TokenBucket>();

  constructor(
    private readonly repo: GameRepository,
    private readonly broadcast: (msg: ChatMessageDTO, allianceId: string | null) => void,
  ) {}

  static sanitize(text: string): string {
    return sanitizeChat(text, MAX_CHAT_LENGTH);
  }

  static toDTO(r: ChatRecord): ChatMessageDTO {
    return toChatDTO(r);
  }

  async send(sender: { id: string; name: string; allianceId: string | null }, channel: 'world' | 'alliance', raw: string) {
    let bucket = this.buckets.get(sender.id);
    if (!bucket) this.buckets.set(sender.id, (bucket = new TokenBucket(5, 0.4)));
    if (!bucket.take()) throw new GameError('RATE_LIMITED', 'Estás enviando mensajes demasiado rápido.');

    const text = ChatService.sanitize(raw);
    if (!text) throw new GameError('EMPTY', 'El mensaje está vacío.');
    if (channel === 'alliance' && !sender.allianceId) {
      throw new GameError('NO_ALLIANCE', 'No perteneces a ninguna alianza.');
    }
    const rec = await this.repo.insertChat({
      channel,
      allianceId: channel === 'alliance' ? sender.allianceId : null,
      senderId: sender.id,
      senderName: sender.name,
      senderKind: 'player',
      text,
    });
    this.broadcast(ChatService.toDTO(rec), rec.allianceId);
  }

  async history(allianceId: string | null): Promise<ChatMessageDTO[]> {
    const world = await this.repo.recentChat('world', null, 40);
    const ally = allianceId ? await this.repo.recentChat('alliance', allianceId, 40) : [];
    return [...world, ...ally].sort((a, b) => a.at - b.at).map(ChatService.toDTO);
  }

  async ensureWelcome() {
    const recent = await this.repo.recentChat('world', null, 1);
    if (recent.length === 0) {
      await this.repo.insertChat({
        channel: 'world',
        allianceId: null,
        senderId: null,
        senderName: 'Heraldo',
        senderKind: 'system',
        text: 'Bienvenidos al Reino de Valdoria. Que vuestras murallas resistan y vuestros graneros rebosen.',
      });
    }
  }
}
