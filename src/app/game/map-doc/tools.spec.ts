import { describe, expect, it } from 'vitest';
import { hexToWorld } from '../hex';
import { History } from './history';
import { MapDoc, addRoom, doorAt, isWall, newDoc, propAt } from './map-doc';
import { Hit, Selection, ToolController, pick, windowAt } from './tools';

function setup(doc: MapDoc = newDoc('t', 20, 16)) {
  const history = new History(doc);
  let selection: Selection | null = null;
  const said: string[] = [];
  const tools = new ToolController({
    doc: () => history.value,
    commit: (d, tag) => history.push(d, tag ?? null),
    seal: () => history.seal(),
    selection: () => selection,
    select: (s) => (selection = s),
    say: (t) => said.push(t),
  });
  return { history, tools, sel: () => selection, said };
}

const at = (col: number, row: number, dx = 0, dz = 0): Hit => {
  const c = hexToWorld({ col, row }, 1);
  return { hex: { col, row }, x: c.x + dx, z: c.z + dz };
};
const drag = (t: ToolController, from: Hit, to: Hit) => {
  t.down(from);
  t.move(to);
  t.up(to);
};

describe('ferramentas do construtor', () => {
  it('cômodo: arrastar faz o cômodo num passo só do desfazer', () => {
    const { history, tools, sel } = setup();
    tools.setTool('room');
    drag(tools, at(3, 3), at(9, 8));
    expect(history.value.rooms).toHaveLength(1);
    expect(sel()).toEqual({ type: 'room', id: 'comodo-1' });
    history.undo();
    expect(history.value.rooms).toHaveLength(0);
  });

  it('cômodo pequeno demais não entra e explica', () => {
    const { history, tools, said } = setup();
    tools.setTool('room');
    drag(tools, at(3, 3), at(4, 4));
    expect(history.value.rooms).toHaveLength(0);
    expect(said[0]).toMatch(/pequeno/);
  });

  it('parede, porta e janela', () => {
    const { history, tools } = setup(addRoom(newDoc('t', 20, 16), { cols: [3, 9], rows: [3, 8] }));
    tools.setTool('wall');
    drag(tools, at(6, 4), at(6, 7));
    expect(isWall(history.value, { col: 6, row: 5 })).toBe(true);
    tools.setTool('door');
    tools.down(at(6, 5));
    tools.up(at(6, 5));
    expect(doorAt(history.value, { col: 6, row: 5 })).toBeTruthy();
    tools.setTool('window');
    // à direita do centro do hexágono (7,3): janela entre (7,3) e (8,3)
    tools.down(at(7, 3, 0.3));
    tools.up(at(7, 3, 0.3));
    expect(history.value.windows).toEqual([{ a: { col: 7, row: 3 }, b: { col: 8, row: 3 }, width: 1.6 }]);
  });

  it('pincel de chão num arrasto é um passo só', () => {
    const { history, tools } = setup();
    tools.setTool('ground');
    tools.opts.ground = 'runway';
    tools.down(at(2, 2));
    tools.move(at(3, 2));
    tools.move(at(4, 2));
    tools.up(at(4, 2));
    expect(history.value.ground[2].slice(2, 5)).toBe('rrr');
    history.undo();
    expect(history.value.ground[2].slice(2, 5)).toBe('ggg');
  });

  it('selecionar e arrastar um objeto; voltar ao lugar desfaz no meio do arrasto', () => {
    const { history, tools, sel } = setup();
    tools.setTool('prop');
    tools.opts.prop = 'sacks';
    tools.down(at(5, 5));
    tools.up(at(5, 5));
    tools.setTool('select');
    tools.down(at(5, 5));
    tools.move(at(7, 6));
    expect(propAt(history.value, { col: 7, row: 6 })?.kind).toBe('sacks');
    tools.move(at(5, 5));
    tools.up(at(5, 5));
    expect(propAt(history.value, { col: 5, row: 5 })?.kind).toBe('sacks');
    expect(sel()).toEqual({ type: 'prop', at: { col: 5, row: 5 } });
  });

  it('arrastar uma parede do cômodo pelo meio redimensiona', () => {
    const { history, tools } = setup(addRoom(newDoc('t', 20, 16), { cols: [3, 9], rows: [3, 8] }));
    tools.setTool('select');
    drag(tools, at(9, 5), at(11, 5));
    expect(history.value.rooms[0].rect.cols).toEqual([3, 11]);
  });

  it('pick: de cima para baixo e a janela pelo lado do toque', () => {
    const doc = addRoom(newDoc('t', 20, 16), { cols: [3, 9], rows: [3, 8] });
    expect(pick(doc, at(5, 5))).toEqual({ type: 'room', id: 'comodo-1' });
    expect(pick(doc, at(5, 3))?.type).toBe('wall');
    expect(windowAt(doc, at(5, 3, -0.3))).toEqual({ a: { col: 4, row: 3 }, b: { col: 5, row: 3 } });
    expect(windowAt(doc, at(3, 5, 0, 0.4))).toEqual({ a: { col: 3, row: 5 }, b: { col: 3, row: 6 } });
  });
});

describe('ferramenta Rota', () => {
  const tap = (t: ToolController, h: Hit) => {
    t.down(h);
    t.up(h);
  };

  it('toque no inimigo, depois nos pontos; toque de novo num ponto tira', () => {
    const { history, tools, said } = setup();
    tools.setTool('route');
    tap(tools, at(5, 5));
    expect(said[0]).toMatch(/inimigo primeiro/);
    tools.setTool('enemy');
    tap(tools, at(2, 2));
    tools.setTool('route');
    tap(tools, at(2, 2));
    tap(tools, at(8, 2));
    tap(tools, at(8, 6));
    const id = history.value.enemies[0].id;
    expect(history.value.enemies[0].patrol).toEqual([{ col: 2, row: 2 }, { col: 8, row: 2 }, { col: 8, row: 6 }]);
    tap(tools, at(8, 2));
    expect(history.value.enemies.find((e) => e.id === id)!.patrol).toEqual([{ col: 2, row: 2 }, { col: 8, row: 6 }]);
    history.undo();
    expect(history.value.enemies[0].patrol).toHaveLength(3);
  });

  it('arrastar um ponto muda o ponto de lugar (um passo do desfazer)', () => {
    const { history, tools } = setup();
    tools.setTool('enemy');
    tap(tools, at(2, 2));
    tools.setTool('route');
    tap(tools, at(8, 2));
    drag(tools, at(8, 2), at(10, 4));
    expect(history.value.enemies[0].patrol).toEqual([{ col: 2, row: 2 }, { col: 10, row: 4 }]);
    history.undo();
    expect(history.value.enemies[0].patrol).toEqual([{ col: 2, row: 2 }, { col: 8, row: 2 }]);
  });
});
