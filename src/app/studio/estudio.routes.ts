import { Routes } from '@angular/router';
import { StudioShell } from './shell/studio-shell';

/** Rotas do Estúdio (`#/estudio/...`), carregadas só quando alguém abre o Estúdio. */
export const STUDIO_ROUTES: Routes = [
  {
    path: '',
    component: StudioShell,
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'mapa' },
      {
        path: 'mapa',
        title: 'Estúdio · Construtor de mapa',
        loadComponent: () => import('./map/map-builder').then((m) => m.MapBuilder),
      },
      {
        path: 'assets',
        title: 'Estúdio · Assets',
        loadComponent: () => import('./assets/asset-browser').then((m) => m.AssetBrowser),
      },
    ],
  },
];
