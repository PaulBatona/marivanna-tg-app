/** Ссылка на стол для QR-кода: гость сразу попадает в сессию стола (ТЗ 7.2, D-22). */
export function tableDeepLink(botUsername: string, table: number): string {
  return `https://t.me/${botUsername}?start=t${table}`;
}
