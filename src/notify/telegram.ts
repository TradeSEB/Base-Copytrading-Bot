import type { Logger } from '../logger.js';

export class TelegramNotifier {
  constructor(
    private readonly token: string,
    private readonly chatId: string,
    private readonly logger: Logger,
  ) {}

  get enabled(): boolean {
    return this.token.length > 0 && this.chatId.length > 0;
  }

  async send(text: string): Promise<void> {
    if (!this.enabled) return;

    try {
      const response = await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: this.chatId,
          text,
          disable_web_page_preview: true,
        }),
      });
      if (!response.ok) {
        this.logger.warn({ status: response.status }, 'telegram notify failed');
      }
    } catch (error) {
      this.logger.warn({ err: error }, 'telegram notify error');
    }
  }
}
