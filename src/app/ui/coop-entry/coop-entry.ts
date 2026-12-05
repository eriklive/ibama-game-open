import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { parseRoomCode } from '../../game/coop-room';
import { pressed } from '../../game/input';
import { inputScope } from '../../game/input.service';
import { MAX_NAME_LENGTH, cleanName } from '../../game/net/protocol';
import { clickFocused, moveFocus } from '../focus-nav';

/** Em que pé está a conexão, para o painel dizer. */
export type CoopEntryStatus = 'idle' | 'connecting' | 'reconnecting';

/**
 * Entrada do cooperativo ("Jogar junto"), aberta da tela inicial: o nome do jogador, criar uma
 * sala ou entrar numa com o código de 4 letras, voltar para a sala guardada e, discreto, o
 * servidor (vazio: o mesmo endereço da página). Só apresentação: quem conecta é a tela.
 *
 * Fica aqui dentro o que é só do painel: o que está sendo digitado, o problema do código antes
 * de mandar e o "Servidor" aberto ou fechado.
 *
 * Entrada: escopo `modal`. ○/Esc fecha (ou desiste da conexão em andamento); no controle, o
 * direcional anda pelo painel e ✕ aperta o que está em foco. O teclado usa Tab e Enter.
 */
@Component({
  selector: 'app-coop-entry',
  templateUrl: './coop-entry.html',
  styleUrl: './coop-entry.css',
  host: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'coop-title' },
})
export class CoopEntry {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Nome lembrado da última vez. */
  readonly name = input('');
  /** Código já preenchido (link de convite `#/?sala=ABCD`). */
  readonly code = input('');
  /** Sala guardada de uma visita anterior. */
  readonly stored = input<{ code: string; name: string } | null>(null);
  readonly status = input<CoopEntryStatus>('idle');
  /** O que deu errado (já em linguagem de gente). */
  readonly error = input<string | null>(null);
  /** Servidor configurado (vazio: este mesmo endereço). */
  readonly server = input('');
  /** Explicação quando a página não veio do servidor do jogo e nada está configurado. */
  readonly serverNotice = input<string | null>(null);
  /** Símbolos do controle (vazios sem controle). */
  readonly backGlyph = input('');

  readonly create = output<string>();
  readonly join = output<{ code: string; name: string }>();
  readonly resume = output<void>();
  /** Desistir da conexão em andamento. */
  readonly cancel = output<void>();
  readonly serverChange = output<string>();
  readonly closed = output<void>();

  protected readonly maxName = MAX_NAME_LENGTH;
  protected readonly nameText = signal('');
  protected readonly codeText = signal('');
  protected readonly serverText = signal('');
  protected readonly serverOpen = signal(false);
  /** Problema do que foi digitado (antes de mandar). */
  protected readonly problem = signal<string | null>(null);
  protected readonly busy = computed(() => this.status() !== 'idle');
  protected readonly message = computed(() => this.problem() ?? this.error());

  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly createBtn = viewChild<ElementRef<HTMLButtonElement>>('createBtn');
  private readonly codeInput = viewChild<ElementRef<HTMLInputElement>>('codeInput');

  constructor() {
    // os valores de fora entram nos campos quando chegam (e o jogador pode mudar depois)
    effect(() => {
      const n = this.name();
      untracked(() => this.nameText.set(n));
    });
    effect(() => {
      const c = this.code();
      untracked(() => this.codeText.set(c));
    });
    effect(() => {
      const s = this.server();
      untracked(() => this.serverText.set(s));
    });
    effect(() => {
      // painel aberto sem servidor à vista: já mostra o campo
      if (this.serverNotice()) untracked(() => this.serverOpen.set(true));
    });
    afterNextRender(() => {
      // foco: com convite, no código; sem nome, no nome; senão, em "Criar sala"
      const target = !this.nameText()
        ? this.nameInput()
        : this.codeText()
          ? this.codeInput()
          : this.createBtn();
      target?.nativeElement.focus();
    });
    inputScope({
      name: 'jogar junto',
      level: 'modal',
      handle: (cmd) => {
        if (pressed(cmd, 'cancel')) {
          this.back();
          return true;
        }
        if (cmd.from !== 'pad') return false;
        if (cmd.type === 'dir') {
          if (cmd.y || cmd.x) moveFocus(this.host.nativeElement, cmd.y || cmd.x);
          return true;
        }
        if (pressed(cmd, 'confirm')) return clickFocused(this.host.nativeElement);
        return false;
      },
    });
  }

  protected setName(v: string): void {
    this.nameText.set(v);
    this.problem.set(null);
  }

  protected setCode(v: string): void {
    this.codeText.set(v.toUpperCase());
    this.problem.set(null);
  }

  protected doCreate(): void {
    const name = this.checkName();
    if (name) this.create.emit(name);
  }

  protected doJoin(ev?: Event): void {
    ev?.preventDefault();
    const name = this.checkName();
    if (!name) return;
    const parsed = parseRoomCode(this.codeText());
    if ('problem' in parsed) {
      this.problem.set(parsed.problem);
      this.codeInput()?.nativeElement.focus();
      return;
    }
    this.codeText.set(parsed.code);
    this.join.emit({ code: parsed.code, name });
  }

  protected saveServer(ev?: Event): void {
    ev?.preventDefault();
    this.serverChange.emit(this.serverText().trim());
  }

  protected back(): void {
    if (this.busy()) this.cancel.emit();
    else this.closed.emit();
  }

  private checkName(): string | null {
    const name = cleanName(this.nameText());
    if (!name) {
      this.problem.set('Escreva seu nome: é assim que os outros vão ver você na sala.');
      this.nameInput()?.nativeElement.focus();
      return null;
    }
    this.nameText.set(name);
    return name;
  }
}
