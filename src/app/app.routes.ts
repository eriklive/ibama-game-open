import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { StartScreen } from './screens/start/start-screen';
import { GameScreen } from './screens/game/game-screen';
import { RosterScreen } from './screens/roster/roster-screen';
import { LobbyScreen } from './screens/lobby/lobby-screen';
import { CHARACTERS, findMap } from './game/maps';
import { SaveGames } from './game/save-game';
import { ROOM_PARAM } from './game/coop-room';

/** Só entra na partida se o mapa existir e estiver disponível. */
const mapAvailable: CanActivateFn = (route) =>
  findMap(route.paramMap.get('mapId')) ? true : inject(Router).createUrlTree(['/']);

/** A ficha só abre para um agente da equipe (senão, volta ao lobby da fase). */
const agentExists: CanActivateFn = (route) =>
  CHARACTERS.some((c) => c.id === route.paramMap.get('agentId'))
    ? true
    : inject(Router).createUrlTree(['/lobby', route.paramMap.get('mapId')]);

/**
 * Abrir a página (a primeira navegação do app) com um save automático na sessão: volta direto
 * para a partida, que carrega o save sozinha. Depois disso, a tela inicial abre normalmente
 * ("Sair", "Novo jogo").
 */
const resumeSave: CanActivateFn = (route) => {
  const router = inject(Router);
  // convite do cooperativo (`#/?sala=ABCD`): a tela inicial abre com a sala preenchida
  if (router.navigated || route.queryParamMap.has(ROOM_PARAM)) return true;
  const mapId = inject(SaveGames).read('auto')?.mapId;
  return mapId && findMap(mapId) ? router.createUrlTree(['/jogo', mapId]) : true;
};

export const routes: Routes = [
  { path: '', component: StartScreen, canActivate: [resumeSave], title: 'Jogo do Ibama' },
  { path: 'lobby/:mapId', component: LobbyScreen, canActivate: [mapAvailable], title: 'Jogo do Ibama · Lobby' },
  {
    path: 'lobby/:mapId/ficha/:agentId',
    component: RosterScreen,
    canActivate: [mapAvailable, agentExists],
    title: 'Jogo do Ibama · Ficha de personagem',
  },
  // endereço antigo da escalação: agora a equipe se vê no lobby
  { path: 'escalacao/:mapId', redirectTo: 'lobby/:mapId' },
  { path: 'jogo/:mapId', component: GameScreen, canActivate: [mapAvailable], title: 'Jogo do Ibama · Partida' },
  // laboratório da corrida: ferramenta de desenvolvimento, fora da carga inicial
  { path: 'lab', loadComponent: () => import('./lab/race-lab').then((m) => m.RaceLab) },
  // ferramentas de criação (assets, construtor de mapa): carregadas só quando abertas
  { path: 'estudio', loadChildren: () => import('./studio/estudio.routes').then((m) => m.STUDIO_ROUTES) },
  { path: '**', redirectTo: '' },
];
