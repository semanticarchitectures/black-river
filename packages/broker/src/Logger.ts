export type LogLevel = 'info' | 'warn' | 'error' | 'debug';

export interface Logger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string): void;
  debug(msg: string): void;
}

export class ConsoleLogger implements Logger {
  private prefix: string;

  constructor(prefix = '') {
    this.prefix = prefix ? `[${prefix}] ` : '';
  }

  private ts(): string {
    return new Date().toISOString().slice(11, 23); // HH:MM:SS.mmm
  }

  info(msg: string)  { console.log(`${this.ts()} INFO  ${this.prefix}${msg}`); }
  warn(msg: string)  { console.warn(`${this.ts()} WARN  ${this.prefix}${msg}`); }
  error(msg: string) { console.error(`${this.ts()} ERROR ${this.prefix}${msg}`); }
  debug(msg: string) { console.debug(`${this.ts()} DEBUG ${this.prefix}${msg}`); }
}
