import {
  FixedQuestion,
  LinePool,
  Lines,
  NpcClass,
  QuestionNode,
  RolledQuestion,
  itemClue,
} from './interrogation';
import { TRACKS_SEEN } from './search';
import { KEY_PANEL_ID, KEY_TAKEN, PLANE_LOCKED } from './plane';

/**
 * Diálogos dos suspeitos, por classe de NPC (ver `interrogation.ts` para as regras).
 *
 * Para adicionar um NPC, crie uma entrada aqui e ligue-a a um inimigo do mapa com `npc` (em
 * `maps.ts`). Para adicionar uma pergunta, ponha mais um nó em `questions` (cada classe abre
 * com umas 3 perguntas, sempre com uma de "tem mais gente?", ver `MORE_PEOPLE_ASKS`):
 *
 * - `{ ask, answer }`: sem rolagem, resposta fixa;
 * - `{ ask, pass, fail }`: rolagem escondida (CD 8, ou `dc`); `pass` é a evasiva e `fail`
 *   a confissão (`confess`) ou a resposta com sinal de mentira (`tell`);
 * - `say` aceita uma fala, uma lista (o jogo sorteia uma) ou um **pool compartilhado na missão**
 *   (`LinePool`: `{ pool, lines, fallback }`). Do pool, cada fala sai uma vez só entre todos os
 *   NPCs que usam o mesmo `pool` (o id); acabou, vale `fallback`. Ex.: `GARIMPEIROS_ON_GUN`;
 * - `reveal` entrega alguém escondido: no mapa, aparece a unidade ligada ao suspeito
 *   (`reveals` no inimigo); sem unidade, só fica anotado.
 *
 * **Cadeia pergunta → réplica → tréplica:** `followUp` num nó com rolagem é a réplica (CD 12),
 * que surge quando o NPC passa; um `followUp` dentro da réplica é a tréplica (CD 14). Cada
 * nível tem a **sua mentira** (`pass`), mas a **verdade é uma só**: o `fail` fica só na
 * pergunta da raiz e vale para a cadeia inteira. Cedendo em qualquer nível, o NPC dá essa
 * resposta e a cadeia acaba (réplica e tréplica nem aceitam `fail`). As falas da réplica e da
 * tréplica são o agente insistindo.
 *
 * **Fecho (`closing`, na pergunta da raiz):** fala conclusiva do agente, dita sozinha logo depois
 * que o NPC resiste ao último nível da cadeia que rola. Não é cartão, não rola, o NPC não
 * responde e a cadeia termina; se ele cedeu, não aparece. Ex.: "De quem é essa arma?" do caseiro.
 *
 * Uma réplica/tréplica também pode ser **sem rolagem** (`{ ask, answer }`): pergunta e resposta
 * fixa do NPC, sem chance de ceder (suporte pronto, sem uso por enquanto). A intimidação do agente que conversa soma +1 à CD por ponto.
 *
 * **Perguntas que surgem (ou somem) com o que a equipe descobre:**
 *
 * - `requires`: a pergunta só aparece quando a pista (ou todas, numa lista) estiver registrada
 *   na missão; até lá, fica oculta;
 * - `hiddenWhen`: a pergunta some quando a pista estiver registrada — menos para quem já a fez,
 *   que continua vendo o cartão como "perguntado";
 * - para uma pergunta valer para vários NPCs, defina o nó uma vez e ponha-o nas classes (como
 *   `WHOSE_GUN_UNKNOWN`). Um nó em que o NPC confirma algo registra a pista com `clue`.
 *
 * Pistas que já existem:
 *
 * - `item:<id>` (`itemClue`): a inspeção achou o item escondido de id `<id>` (ex.: `item:arma`);
 * - `marcas-esteira` (`TRACKS_SEEN`): alguém pisou nas marcas de esteira do garimpo. Nenhuma outra
 *   pergunta fala delas: antes disso a equipe não sabe que existem;
 * - `dono-arma` (`GUN_OWNER`): alguém confirmou de quem é a arma da casa (o caseiro, ao ceder em
 *   qualquer nível da cadeia de "De quem é essa arma?").
 *
 * Para uma pista nova, basta inventar o id e usá-lo no `clue` de quem a dá e no `requires` /
 * `hiddenWhen` de quem depende dela.
 *
 **Respostas que entregam um esconderijo:** `notices: '<id>'` num desfecho (o id de um item em
 * `hidden` do mapa, ou o quadro de chaves) faz o móvel contar como já percebido: ele ganha o
 * contorno sem ninguém rolar percepção, e objetivos `notice` desse item ficam cumpridos. Achar o
 * item ainda pede o toque nele, no zoom do móvel. Ex.: o caseiro confessa "Tem sim, tá no quartinho de trás." → `arma`.
 *
 * `resume` é a fala curta de quando o agente volta a conversar (sem ela, repete a de entrada).
 */
export const MORE_PEOPLE = 'Tem mais gente com vocês?';
/** O jeito de cada um perguntar "tem mais gente?" (o caseiro mora sozinho na casa). */
export const MORE_PEOPLE_ASKS: readonly string[] = [MORE_PEOPLE, 'Tem mais alguém por aqui?'];

/** É a pergunta de "mais gente" (toda classe com diálogo tem, sem condição). */
export const isMorePeople = (q: QuestionNode): boolean => MORE_PEOPLE_ASKS.includes(q.ask);

/** Pista: alguém confirmou de quem é a arma escondida no armário da casa. */
export const GUN_OWNER = 'dono-arma';

/**
 * "De quem é essa arma?": aparece para todo NPC com diálogo da missão depois que a inspeção acha
 * a arma (`item:arma`) e some de quem ainda não perguntou assim que alguém confirma o dono.
 */
const WHOSE_GUN = {
  ask: 'De quem é essa arma?',
  requires: itemClue('arma'),
  hiddenWhen: GUN_OWNER,
} as const;

/** Quem não sabe de quem é a arma (resposta fixa). Para outro NPC poder confirmar o dono no
 * futuro, troque por um nó com rolagem cujo `fail` tenha `clue: GUN_OWNER` (como o do caseiro). */
const whoseGunUnknown = (say: Lines): FixedQuestion => ({
  ...WHOSE_GUN,
  answer: { say, note: 'Diz não saber de quem é a arma.' },
});

/**
 * O que os garimpeiros dizem da arma: um pool compartilhado na missão (sem repetição entre
 * eles); acabou, "Não sei.".
 */
const GARIMPEIROS_ON_GUN: LinePool = {
  pool: 'garimpeiros-arma',
  lines: [
    'Não sei.',
    'Já perguntou pro caseiro?',
    'Como eu vou saber?',
    'Eu só trabalho aqui, cara, sei de arma não.',
    'Eu não moro com o caseiro pra saber.',
  ],
  fallback: 'Não sei.',
};

/**
 * O caseiro: a arma é dele. Três chances de ceder (pergunta, réplica e tréplica), com três
 * evasivas e uma verdade só: cedendo, confirma o dono e a pergunta some dos NPCs que ainda não a
 * fizeram. Resistindo à tréplica, o agente fecha com a fala sarcástica (`closing`).
 */
const WHOSE_GUN_CASEIRO: RolledQuestion = {
  ...WHOSE_GUN,
  pass: { say: 'Sei não, senhor.', note: 'Diz não saber de quem é a arma.' },
  // resistiu à tréplica: o agente fecha a insistência (sem cartão, sem rolagem, sem resposta)
  closing: 'Claro. A arma entrou sozinha e foi se esconder no armário.',
  fail: {
    say: '…É minha, doutor. É pra onça, juro.',
    note: 'A arma do armário é dele.',
    confess: true,
    clue: GUN_OWNER,
  },
  followUp: {
    ask: 'Não sabe de quem é a arma que tá dentro da sua casa?',
    pass: {
      say: 'Pode ser de um dos meninos… eles vivem entrando aqui.',
      note: 'Diz que pode ser de um dos garimpeiros.',
    },
    followUp: {
      ask: 'Pensa bem antes de responder. Essa arma é de quem?',
      pass: { say: 'Sei lá, doutor. Minha é que não é.', note: 'Mantém que a arma não é dele.' },
    },
  },
};

/**
 * "Onde está a chave?": só depois que alguém olhou dentro do avião e o achou trancado
 * (`PLANE_LOCKED`), e some quando a equipe pega a chave (`KEY_TAKEN`). Ver `plane.ts`.
 */
const WHERE_KEY = { requires: PLANE_LOCKED, hiddenWhen: KEY_TAKEN } as const;

/**
 * Os ajudantes do hangar não sabem onde está a chave, mas mandam olhar no quadro do fundo do
 * hangar (resposta fixa): como o piloto cedendo, o quadro conta como percebido e ganha o contorno.
 */
const whereKeyUnknown: FixedQuestion = {
  ...WHERE_KEY,
  ask: 'Onde está a chave?',
  answer: {
    say: 'Sei não. Mas olha no quadro lá no fundo do hangar.',
    note: 'Não sabe da chave do avião, mas manda olhar no quadro do fundo do hangar.',
    notices: KEY_PANEL_ID,
  },
};

/**
 * O piloto sabe, e pode mentir: pergunta, réplica e tréplica têm uma verdade só ("No painel ali
 * atrás"). Cedendo, o quadro dos fundos conta como percebido e ganha o contorno (`notices`).
 */
const WHERE_KEY_PILOTO: RolledQuestion = {
  ...WHERE_KEY,
  ask: 'Onde está a chave?',
  pass: { say: 'Não sei não.', note: 'Diz não saber onde está a chave.' },
  fail: {
    say: 'No painel ali atrás.',
    note: 'A chave do avião está no painel (quadro de chaves) dos fundos do hangar.',
    confess: true,
    // entrega o quadro: ele ganha o contorno sem ninguém rolar percepção
    notices: KEY_PANEL_ID,
  },
  followUp: {
    ask: 'O avião abre por digital? Cadê a chave?',
    pass: { say: '…', note: 'Não responde.' },
    // TODO(roteiro): falta uma fala — a tréplica (ou o fecho do agente) desta cadeia.
  },
};

/** Pergunta sobre as marcas de esteira: só depois que alguém pisou nelas. */
const ABOUT_TRACKS = { requires: TRACKS_SEEN } as const;

export type NpcClassId = 'garimpeiro' | 'piloto' | 'caseiro' | 'cacador' | 'pescador' | 'seguranca' | 'peao' | 'operador' | 'chefe';

export const NPC_CLASSES: Readonly<Record<NpcClassId, NpcClass>> = {
  garimpeiro: {
    id: 'garimpeiro',
    name: 'Garimpeiro',
    trait: 'arisco · responde seco',
    mod: 0,
    intro: {
      posture: 'algemado, encara o chão',
      say: 'Pode revistar. Não devo nada.',
    },
    resume: ['Ainda isso?', 'Já falei, doutor. Pode revistar.'],
    questions: [
      {
        ask: MORE_PEOPLE,
        pass: {
          say: 'Só a turma do hangar. Mais ninguém.',
          note: 'Diz que só há a turma do hangar.',
        },
        fail: {
          say: 'Tem o piloto, o vigia da pista… e o Jô, que cuida da casa.',
          tell: 'olha de relance pra pista',
          note: 'Cita o piloto, o vigia da pista e o caseiro Jô.',
        },
      },
      {
        ask: 'Estão armados?',
        answer: { say: 'Só o facão. Já tá aí com o senhor.', note: 'Declara só um facão.' },
      },
      {
        ask: 'Essa carga tem nota?',
        pass: { say: 'Tem. Tá com o patrão.', note: 'Diz que a nota está com o patrão.' },
        fail: {
          say: 'Tem… tem nota sim.',
          tell: 'a voz falha e ele evita olhar pros caixotes',
          note: 'Diz que tem nota. Hesitou, evitou olhar a carga.',
        },
      },
      whoseGunUnknown(GARIMPEIROS_ON_GUN),
      whereKeyUnknown,
    ],
  },

  // a cadeia da missão do aeroporto: três mentiras, uma verdade
  piloto: {
    id: 'piloto',
    name: 'Piloto',
    trait: 'nervoso · se faz de desentendido',
    mod: 0,
    intro: {
      posture: 'algemado ao lado do avião',
      say: 'Calma, doutor, calma. Eu só piloto.',
    },
    resume: 'De novo, doutor? Já falei o que sei.',
    questions: [
      {
        ask: MORE_PEOPLE,
        pass: {
          say: 'Só os rapaz do hangar, que descarregam. Mais ninguém.',
          note: 'Diz que só há os garimpeiros do hangar.',
        },
        fail: {
          say: 'Tem os rapaz do hangar… e o caseiro, lá na casa.',
          note: 'Cita os garimpeiros do hangar e o caseiro na casa.',
        },
      },
      {
        ask: 'O que você carregava no avião?',
        pass: { say: 'Não sei, doutor.', note: 'Diz não saber o que levava.' },
        // a verdade da cadeia: cedendo na pergunta, na réplica ou na tréplica
        fail: {
          say: 'Tá bom… é combustível pro garimpo. Contrabando. Vai pras balsas lá dentro.',
          note: 'Contrabando de combustível para garimpo.',
          confess: true,
        },
        followUp: {
          ask: 'Não sabe? Tava pilotando vendado?',
          pass: {
            say: 'A gente não olha o conteúdo não. É o ajudante que carrega.',
            note: 'Joga a culpa no ajudante.',
          },
          followUp: {
            ask: 'É melhor você não mentir pra gente. Você não vai ser preso agora.',
            pass: {
              say: ['…', 'Tô falando pro senhor que não sei de nada.'],
              note: 'Mantém que não sabe.',
            },
          },
        },
      },
      {
        ask: 'Pra onde ia esse voo?',
        pass: {
          say: 'Fazenda de um conhecido. Coisa legal.',
          note: 'Diz que ia para uma fazenda.',
        },
        fail: {
          say: 'Pra uma fazenda aí…',
          tell: 'olha de relance pro GPS no painel',
          note: '"Uma fazenda". Olhou pro GPS.',
        },
      },
      whoseGunUnknown('Arma? Eu só piloto, doutor. Não sei de quem é.'),
      WHERE_KEY_PILOTO,
    ],
  },

  // o Jô mora na casa e cuida dela
  caseiro: {
    id: 'caseiro',
    name: 'Caseiro',
    trait: 'manso · protege a casa',
    mod: 0,
    intro: {
      posture: 'algemado ao lado da mesa',
      say: 'Calma, calma… eu só cuido da casa, doutor.',
    },
    resume: 'Pode perguntar, doutor. A casa tá aí.',
    questions: [
      {
        ask: 'Tem arma na casa?',
        pass: { say: 'Arma? Aqui não tem nada disso, doutor.', note: 'Nega ter arma na casa.' },
        // a verdade da cadeia: cedendo em qualquer nível
        fail: {
          say: 'Tem sim, tá no quartinho de trás.',
          note: 'Há uma arma no quartinho de trás.',
          confess: true,
          // entrega o esconderijo: o armário do quarto de trás conta como percebido
          notices: 'arma',
        },
        followUp: {
          ask: 'Não tem? Casa no meio do garimpo e nenhuma arma?',
          pass: {
            say: 'Aqui é só panela e rede, pode olhar.',
            note: 'Diz que só tem panela e rede.',
          },
          followUp: {
            ask: 'Olha, é melhor falar agora. Se a gente achar, complica pra você.',
            pass: { say: ['…', 'Já disse que não tem, doutor.'], note: 'Mantém que não tem arma.' },
          },
        },
      },
      {
        ask: 'Tem mais alguém por aqui?',
        pass: { say: 'Só eu, doutor. Moro aqui sozinho.', note: 'Diz que mora sozinho.' },
        fail: {
          say: 'Só os rapaz do hangar, que vêm comer aqui de vez em quando.',
          tell: 'olha pela janela, pro lado da pista',
          note: 'Diz que os garimpeiros do hangar comem na casa.',
        },
      },
      WHOSE_GUN_CASEIRO,
    ],
  },

  cacador: {
    id: 'cacador',
    name: 'Caçador',
    trait: 'debochado · minimiza tudo',
    mod: 0,
    intro: {
      posture: 'algemado, sorrindo de canto',
      say: 'Que exagero. Tudo isso por causa de uma paca?',
    },
    resume: 'Vai demorar muito? A paca tá esfriando.',
    questions: [
      {
        ask: MORE_PEOPLE,
        pass: { say: 'Só nós dois, passeando.', note: 'Diz que são só dois.' },
        fail: {
          say: 'O Lourival ficou na ceva. Ele que é o caçador.',
          note: '+1 ao norte: "Lourival", na ceva.',
          reveal: true,
        },
      },
      {
        ask: 'Estão armados?',
        pass: {
          say: 'Espingardinha de pressão. Pra passarinho.',
          note: 'Diz que é arma de pressão.',
        },
        fail: {
          say: 'Tá, é a 20. Mas é pra defesa, tem onça aqui.',
          note: 'Espingarda calibre 20.',
          confess: true,
        },
        followUp: {
          ask: 'De pressão? Com cartucho no bolso?',
          pass: { say: 'Cartucho é do meu primo.', note: '"Cartucho é do primo".' },
        },
      },
      {
        ask: 'O que tem nessa mochila?',
        pass: { say: 'Mandioca e farinha.', note: 'Diz "mandioca e farinha".' },
        fail: {
          say: 'Mandioca…',
          tell: 'a mochila está pingando sangue',
          note: '"Mandioca". Mochila pingando sangue.',
        },
      },
    ],
  },

  pescador: {
    id: 'pescador',
    name: 'Pescador',
    trait: 'assustado · humilde',
    mod: 0,
    intro: {
      posture: 'algemado, tremendo',
      say: 'Pelo amor de Deus, doutor, eu sou trabalhador.',
    },
    resume: 'Doutor, eu falo, eu falo.',
    questions: [
      {
        ask: MORE_PEOPLE,
        pass: { say: 'Só nós dois aqui no barranco.', note: 'Diz que são só dois.' },
        fail: {
          say: 'O Neto tá de barco, recolhendo a rede.',
          note: '+1 ao norte: "Neto", de barco.',
          reveal: true,
        },
      },
      {
        ask: 'Vocês têm licença de pesca?',
        answer: {
          say: 'Tenho sim, senhor. Ficou em casa.',
          note: 'Diz ter licença. Não apresentou.',
        },
      },
      {
        ask: 'O que tem nesse isopor?',
        pass: { say: 'Uns lambarizinho, coisa pouca.', note: 'Diz "lambari".' },
        fail: {
          say: 'É pirarucu… mas é pra comer, juro.',
          note: 'Pirarucu no isopor.',
          confess: true,
        },
      },
    ],
  },

  // ---- garimpo (fase 2) ----

  // quem cava: sabe que a máquina sumiu mato adentro
  peao: {
    id: 'peao',
    name: 'Garimpeiro',
    trait: 'cansado · sujo de barro',
    mod: 0,
    intro: { posture: 'algemado, com barro até o joelho', say: 'Eu só cavo, doutor. Diária de cem conto.' },
    resume: ['Já falei, doutor. Eu só cavo.', 'De novo?'],
    questions: [
      {
        ask: MORE_PEOPLE,
        pass: { say: 'Só a gente aqui mesmo.', note: 'Diz que só há a turma dali.' },
        fail: {
          say: 'Tem gente do outro lado do barro… e o chefe fica lá em cima.',
          note: 'Há três locações. O chefe fica na de cima.',
        },
      },
      {
        ask: 'Quem abriu essa cava toda? Na pá não foi.',
        pass: { say: 'Foi na pá, sim senhor. Muita gente.', note: 'Diz que a cava foi aberta na pá.' },
        fail: {
          say: 'Foi a PC. Levaram pra ilha de mato, de frente pra calha, quando ouviram o helicóptero.',
          note: 'Uma retroescavadeira está escondida na ilha de mata.',
          confess: true,
          notices: 'pc-ilha',
        },
        followUp: {
          ask: 'Um buraco desse tamanho, na pá? Levou quantos anos?',
          pass: { say: 'A gente trabalha dobrado, doutor.', note: 'Mantém que foi tudo na pá.' },
        },
      },
      {
        ...ABOUT_TRACKS,
        ask: 'E as marcas de esteira no chão?',
        hiddenWhen: itemClue('pc-ilha'),
        pass: { say: 'Isso aí é antigo, doutor.', note: 'Diz que as marcas de esteira são antigas.' },
        fail: {
          say: 'É da PC. Levaram pra ilha de mato, de frente pra calha.',
          note: 'Uma retroescavadeira está escondida na ilha de mata.',
          confess: true,
          notices: 'pc-ilha',
        },
      },
      {
        ask: 'Pra onde vai o ouro?',
        answer: { say: 'Sobe pro chefe. Eu nem vejo.', note: 'O ouro vai para o chefe.' },
      },
    ],
  },

  // quem dirige a máquina: sabe das duas, e tem mais a perder
  operador: {
    id: 'operador',
    name: 'Operador',
    trait: 'desconfiado · mede as palavras',
    mod: 0,
    intro: { posture: 'algemado, com graxa nas mãos', say: 'Tô só de passagem, doutor.' },
    resume: 'Já disse que tô de passagem.',
    questions: [
      {
        ask: MORE_PEOPLE,
        pass: { say: 'Que eu saiba, não.', note: 'Diz não saber de mais ninguém.' },
        fail: {
          say: 'Tem os meninos lá embaixo e o pessoal do chefe, no alto.',
          note: 'Há gente na locação de baixo e na de cima.',
        },
      },
      {
        ask: 'Mão de graxa. Você opera o quê?',
        pass: { say: 'Motobomba. Só motobomba.', note: 'Diz que só opera a motobomba.' },
        fail: {
          say: '…A PC. Tem uma na grota, descendo a trilha de frente pro chefe. Tá debaixo dos galhos.',
          note: 'Uma retroescavadeira está escondida na grota, de frente para a locação 3.',
          confess: true,
          notices: 'pc-grota',
        },
        followUp: {
          ask: 'Motobomba leva óleo. Graxa assim é de máquina grande. Cadê ela?',
          pass: { say: 'Foi embora faz tempo.', note: 'Diz que a máquina já foi embora.' },
          followUp: {
            ask: 'Foi embora por onde, se aqui não chega estrada?',
            pass: { say: ['…', 'Não sei de nada, doutor.'], note: 'Não explica por onde a máquina saiu.' },
          },
        },
      },
      {
        ...ABOUT_TRACKS,
        ask: 'Essas marcas de esteira são de quê?',
        hiddenWhen: itemClue('pc-grota'),
        pass: { say: 'Já tava aí quando eu cheguei.', note: 'Diz que as marcas já estavam lá.' },
        fail: {
          say: '…Da PC. Desceram com ela pra grota, de frente pro chefe.',
          note: 'Uma retroescavadeira está escondida na grota, de frente para a locação 3.',
          confess: true,
          notices: 'pc-grota',
        },
      },
      {
        ask: 'Você trabalha pra quem?',
        answer: { say: 'Pro patrão. Nome eu não sei.', note: 'Trabalha para "o patrão". Não disse o nome.' },
      },
    ],
  },

  chefe: {
    id: 'chefe',
    name: 'Chefe do garimpo',
    trait: 'seguro de si · negocia',
    mod: 0,
    intro: { posture: 'algemado, mas de queixo erguido', say: 'Vamos conversar, doutor. Todo mundo aqui tem família.' },
    resume: 'Pensou melhor, doutor?',
    questions: [
      {
        ask: MORE_PEOPLE,
        pass: { say: 'O senhor já viu todo mundo.', note: 'Diz que não há mais ninguém.' },
        fail: {
          say: 'Tem duas turmas aí pra baixo. Uma de cada lado do barro.',
          note: 'Há mais duas locações barro abaixo, uma de cada lado.',
        },
      },
      {
        ask: 'Quantas máquinas trabalham aqui?',
        pass: { say: 'Máquina? Aqui é tudo no braço.', note: 'Nega ter máquinas.' },
        fail: {
          say: 'Duas. Uma tá aqui na frente, na grota. Leva, mas não queima, doutor.',
          note: 'São duas retroescavadeiras. Uma está na grota.',
          confess: true,
          notices: 'pc-grota',
        },
        followUp: {
          ask: 'No braço? Abriram um morro inteiro no braço?',
          pass: { say: 'Povo trabalhador, doutor.', note: 'Mantém que foi tudo no braço.' },
          followUp: {
            ask: 'Você sabe quanto custa uma dessas. Quer mesmo que a gente ache sozinho?',
            pass: { say: 'Boa sorte no mato, doutor.', note: 'Não entrega as máquinas.' },
          },
        },
      },
      {
        ...ABOUT_TRACKS,
        ask: 'Tem marca de esteira no chão. De que máquina é?',
        hiddenWhen: itemClue('pc-grota'),
        pass: { say: 'Deve ser de trator de vizinho.', note: 'Culpa um trator de vizinho.' },
        fail: {
          say: 'Da minha. Tá aqui na frente, na grota. Leva, mas não queima, doutor.',
          note: 'Uma retroescavadeira está escondida na grota.',
          confess: true,
          notices: 'pc-grota',
        },
      },
      {
        ask: 'Tem licença pra lavrar aqui?',
        answer: { say: 'Tá em andamento. Em Brasília.', note: 'Diz que a licença está em andamento. Não apresentou.' },
      },
    ],
  },

  // calado: rende-se, mas não há o que conversar (a ação aparece bloqueada, "sem diálogo")
  seguranca: { id: 'seguranca', name: 'Segurança', trait: 'calado', mod: 0, questions: [] },
};

/** Classe de NPC por id (`undefined` sem classe). */
export const npcClass = (id: string | undefined): NpcClass | undefined =>
  id && id in NPC_CLASSES ? NPC_CLASSES[id as NpcClassId] : undefined;
