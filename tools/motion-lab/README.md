# Laboratório de movimento

Página 3D para ajustar como os agentes andam e param em grupo, com o mesmo código do jogo:
`squad-motion.ts` (rota, andamento, postura), `CharacterRig` (passada misturada, guarda) e as
regras da fila do grupo (`group.ts`).

```sh
node tools/motion-lab/build.mjs        # monta em tools/motion-lab/dist (fora do git)
cd tools/motion-lab/dist && python3 -m http.server 8765
```

Os controles mexem direto em `MOTION`. "Copiar ajuste" devolve o objeto pronto para colar em
`src/app/game/squad-motion.ts`. "Comparar com o movimento atual" mostra o movimento de antes
(corrida em velocidade constante, quina em cada hexágono, sem postura).
