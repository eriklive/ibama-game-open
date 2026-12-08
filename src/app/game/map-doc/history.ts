/**
 * Desfazer/refazer de valores imutáveis (o documento do Estúdio): cada mudança guarda o valor
 * anterior. Mudanças seguidas com a mesma `tag` (um arrasto de pincel) viram um passo só.
 */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  private lastTag: string | null = null;

  constructor(
    private current: T,
    private readonly limit = 200,
  ) {}

  get value(): T {
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Novo valor. Com `tag` igual à da mudança anterior, junta com ela (um passo só no desfazer). */
  push(value: T, tag: string | null = null): void {
    if (value === this.current) return;
    if (!(tag && tag === this.lastTag)) {
      this.past.push(this.current);
      if (this.past.length > this.limit) this.past.shift();
    }
    this.current = value;
    this.future = [];
    this.lastTag = tag;
  }

  /**
   * Troca o valor atual sem abrir um passo no desfazer (um complemento automático, como o tamanho
   * medido de um arquivo 3D, que não é gesto de ninguém).
   */
  amend(value: T): void {
    this.current = value;
  }

  /** Fecha o passo atual: a próxima mudança com a mesma tag começa um passo novo. */
  seal(): void {
    this.lastTag = null;
  }

  undo(): T {
    const prev = this.past.pop();
    if (prev !== undefined) {
      this.future.push(this.current);
      this.current = prev;
    }
    this.lastTag = null;
    return this.current;
  }

  redo(): T {
    const next = this.future.pop();
    if (next !== undefined) {
      this.past.push(this.current);
      this.current = next;
    }
    this.lastTag = null;
    return this.current;
  }

  /** Recomeça com outro valor (abrir outro mapa): esquece o desfazer. */
  reset(value: T): void {
    this.current = value;
    this.past = [];
    this.future = [];
    this.lastTag = null;
  }
}
