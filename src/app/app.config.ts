import { ApplicationConfig, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withHashLocation } from '@angular/router';
import { routes } from './app.routes';

/** O navegador guarda algum mapa do Estúdio? (a chave é a de `map-store.ts`) */
function hasStudioMaps(): boolean {
  try {
    return (localStorage.getItem('ibama-estudio-mapas') ?? '[]') !== '[]';
  } catch {
    return false;
  }
}

export const appConfig: ApplicationConfig = {
  // Hash location: funciona em qualquer hospedagem estática (ex.: GitHub Pages).
  providers: [
    provideBrowserGlobalErrorListeners(),
    // mapas feitos no Estúdio (guardados no navegador) ficam jogáveis antes da primeira rota; o
    // código deles só é baixado se houver algum (quem só joga não paga por ele)
    provideAppInitializer(() => {
      if (!hasStudioMaps()) return;
      return import('./game/map-doc/map-store').then((m) => m.registerStudioMaps());
    }),
    provideRouter(routes, withHashLocation()),
  ],
};
