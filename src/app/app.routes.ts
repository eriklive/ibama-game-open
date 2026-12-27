import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { StartScreen } from './screens/start/start-screen';
import { GameScreen } from './screens/game/game-screen';
import { LobbyScreen } from './screens/lobby/lobby-screen';
import { CHARACTERS, PHASES, findMap } from './game/maps';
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
 * O jogo sempre começa pelo menu: abrir (ou recarregar) a página no endereço de uma fase do menu
 * volta para a tela inicial, que oferece continuar o save. Passam direto a sala do cooperativo
 * (`?sala=`, quem recarrega volta para ela), os casos de teste (`?caso=`) e os mapas fora do menu
 * (campo de teste, Estúdio), que só abrem pelo endereço.
 */
const startAtMenu: CanActivateFn = (route) => {
  const router = inject(Router);
  if (router.navigated || route.queryParamMap.has(ROOM_PARAM) || route.queryParamMap.has('caso')) return true;
  const mapId = route.paramMap.get('mapId');
  return PHASES.some((m) => m.id === mapId) ? router.createUrlTree(['/']) : true;
};

export const routes: Routes = [
  { path: '', component: StartScreen, title: 'Jogo do Ibama' },
  { path: 'lobby/:mapId', component: LobbyScreen, canActivate: [startAtMenu, mapAvailable], title: 'Jogo do Ibama · Lobby' },
  {
    path: 'lobby/:mapId/ficha/:agentId',
    // só baixa ao abrir uma ficha
    loadComponent: () => import('./screens/roster/roster-screen').then((m) => m.RosterScreen),
    canActivate: [startAtMenu, mapAvailable, agentExists],
    title: 'Jogo do Ibama · Ficha de personagem',
  },
  // endereço antigo da escalação: agora a equipe se vê no lobby
  { path: 'escalacao/:mapId', redirectTo: 'lobby/:mapId' },
  { path: 'jogo/:mapId', component: GameScreen, canActivate: [startAtMenu, mapAvailable], title: 'Jogo do Ibama · Partida' },
  // laboratório da corrida (só para renders): não pesa em quem só joga
  { path: 'lab', loadComponent: () => import('./lab/race-lab').then((m) => m.RaceLab) },
  // ferramentas de criação (assets, construtor de mapa): carregadas só quando abertas
  { path: 'estudio', loadChildren: () => import('./studio/estudio.routes').then((m) => m.STUDIO_ROUTES) },
  { path: '**', redirectTo: '' },
];
