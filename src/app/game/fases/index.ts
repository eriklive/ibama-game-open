// Gerado por `tools/fases-index.mjs` a partir dos JSON desta pasta: não edite à mão.
// Para pôr uma fase: exporte o mapa no Estúdio e salve aqui como `<id>.json`.
import fase_exemplo_sitio from './exemplo-sitio.json';
import fase_rio_garimpo from './rio-garimpo.json';

/** Mapas oficiais em JSON (documentos do Estúdio), com o id tirado do nome do arquivo. */
export const FASES: { id: string; doc: unknown }[] = [
  { id: 'exemplo-sitio', doc: fase_exemplo_sitio },
  { id: 'rio-garimpo', doc: fase_rio_garimpo },
];
