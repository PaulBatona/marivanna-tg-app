/** Ошибка предметной области: текст показывается пользователю как есть. */
export class DomainError extends Error {
  readonly userMessage: string;

  constructor(userMessage: string, options?: { cause?: unknown }) {
    super(userMessage, options);
    this.name = 'DomainError';
    this.userMessage = userMessage;
  }
}
