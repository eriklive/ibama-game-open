import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

/**
 * Estúdio (`#/estudio`): as ferramentas de criação do jogo, fora da partida. Cada ferramenta é
 * uma rota filha (`estudio.routes.ts`), carregada só quando aberta. Para pôr uma ferramenta nova:
 * um componente em `studio/<nome>/` e uma linha em `STUDIO_TOOLS`.
 */
@Component({
  selector: 'app-studio-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './studio-shell.html',
  styleUrl: './studio-shell.css',
})
export class StudioShell {
  protected readonly tools = STUDIO_TOOLS;
}

/** As abas do Estúdio (a rota de cada uma fica em `estudio.routes.ts`). */
export const STUDIO_TOOLS = [
  { path: 'mapa', label: 'Construtor de mapa' },
  { path: 'assets', label: 'Assets' },
] as const;
