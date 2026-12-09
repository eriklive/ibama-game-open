# Licenças dos assets

Todo arquivo em `public/assets/` precisa estar listado aqui, com origem, autor e licença.
Assets CC BY exigem crédito visível no jogo (tela de créditos). Os pacotes de origem estão
descritos em [README.md](README.md).

| Arquivo | Origem | Autor | Licença | Alterações |
|---|---|---|---|---|
| `characters/helena/helena.glb` | [Universal Base Characters](https://quaternius.itch.io/universal-base-characters) (Standard): `Superhero_Female_FullBody` + `Hair_Buns` | Quaternius | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | Criado no refit a partir da base da Ana: pele e roupas repintadas na textura, malha engrossada sob a roupa, balaclava, acessórios e equipamento com volume gerados por código (`tools/assets`: build + refit), pernas alisadas, texturas reduzidas, malha comprimida |
| `characters/davi/davi.glb` | Universal Base Characters (Standard): `Superhero_Male_FullBody` + `Hair_Buzzed` | Quaternius | CC0 1.0 | Criado no refit a partir da base do Bruno (sem a barba), demais alterações idem |
| `characters/iara/iara.glb` | Universal Base Characters (Standard): `Superhero_Female_FullBody` + `Hair_Long` | Quaternius | CC0 1.0 | Criado no refit a partir da base da Clara, demais alterações idem |
| `characters/piloto/piloto.glb` | Universal Base Characters (Standard): `Superhero_Male_FullBody` + `Hair_SimpleParted` + `Hair_Beard` | Quaternius | CC0 1.0 | Criado no refit a partir da base do madeireiro: roupa e pele repintadas, demais alterações idem |
| `characters/garimpeiro/garimpeiro.glb` | Universal Base Characters (Standard): `Superhero_Male_FullBody` + `Hair_Buzzed` | Quaternius | CC0 1.0 | Idem |
| `characters/garimpeiro-pa/garimpeiro-pa.glb` | Universal Base Characters (Standard): `Superhero_Male_FullBody` + `Hair_Buzzed` + `Hair_Beard` | Quaternius | CC0 1.0 | Criado no refit a partir da base do caçador: roupa e pele repintadas, demais alterações idem |
| `anims/humanoid-base.glb` | [Universal Animation Library](https://quaternius.itch.io/universal-animation-library) (Standard): `Idle_Loop`, `Walk_Loop`, `Jog_Fwd_Loop`, `Crouch_Idle_Loop`, `Sprint_Loop`, `Jump_Land`; [Universal Animation Library 2](https://quaternius.itch.io/universal-animation-library-2) (Standard): `NinjaJump_Start`, `NinjaJump_Land`, `Slide_Start`, `Slide_Exit`, `Hit_Knockback` | Quaternius | CC0 1.0 | Clipes renomeados para `idle`, `walk`, `run`, `crouch` e `sprint`; gestos `jump`, `slide`, `trip` e `crash` emendados de trechos dos clipes (`tools/assets/build-anims.mjs`); boneco removido; curvas comprimidas |
| `props/tambor.glb` | Feito por código (`tools/assets/build-props.mjs`) | Projeto | Mesma licença do código | Exemplo de objeto de arquivo 3D para o construtor do Estúdio |
| `props/retroescavadeira.glb` | Feito por código (`tools/assets/build-props.mjs`), a partir do modelo "PC Retroescavadeira 3D" (Three.js) enviado pelo time | Projeto | Mesma licença do código | A "PC" (escavadeira de esteiras) do garimpo, fase 2, para o construtor do Estúdio |

## Sons

Quase todo som do jogo é sintetizado em código (`src/app/game/audio/`), sem arquivo. Os arquivos
de som ficam em `public/assets/sounds/`:

| Arquivo | Origem | Autor | Licença | Alterações |
|---|---|---|---|---|
| `sounds/alerta-inimigo.mp3` | Obra própria, sintetizada para o jogo (alerta de inimigo que avista um agente) | Autor do projeto | Mesma do projeto | Nenhuma |
| `sounds/perseguicao.mp3` | Enviado pelo dono do projeto (faixa da perseguição, 11,9 s em loop) | A confirmar | A confirmar | Nenhuma (só renomeado de `Som_perseguição.mp3`) |
