/** Reading the old spreadsheet. Every row here is made up. */
import { describe, expect, test } from 'vitest';
import { cleanLink, isSentRow, readDay, readSheet, rowToSave, whoOf } from '../src/jobs/sheet.ts';

const HEAD = 'Pago?,Status,Empresa,Cargo,Criação da Vaga,Aplicação,Requerimentos,Impedimentos,Links';
const read = (rows: string[], jobs: Parameters<typeof readSheet>[1] = []) => readSheet([HEAD, ...rows].join('\n'), jobs);
const POST = 'https://www.linkedin.com/jobs/view/123';

describe('the spreadsheet', () => {
  test('gives a row for each application, and none for the ones with only a status', () => {
    const [row, ...rest] = read([`FALSE,Aguardando resposta,Kite Harbor,Level Designer,11/09/26,30/09/26,"Unity, C#
3 years",Unreal,${POST}/?trackingId=abc&refId=x`, 'FALSE,Expirado,,,,,,,', 'FALSE,Para análise,,,,,,,', ',,,,,,,,']);
    expect(rest).toEqual([]);
    expect(row).toEqual({ line: 2, company: 'Kite Harbor', title: 'Level Designer', status: 'waiting', posted_on: '2026-09-11', sent_on: '2026-09-30', description: 'Unity, C#\n3 years', blockers: ['Unreal'], url: `${POST}/`, is_mine: false, was_paid: false, note: '', job: null, skip: null });
  });

  test.each([
    ['Aguardando resposta / follow up', 'followed_up'], ['Em follow up', 'followed_up'], ['Em conversa', 'talking'], ['Entrevista marcada', 'interview'], ['Pós-entrevista', 'interviewed'], ['Encerrado Ap', 'hired'],
    ['At work', 'hired'], ['Trabalho Concluído', 'finished'], ['Encerrado Rp', 'rejected'], ['Expirado', 'expired'], ['Documentação pendente', 'needs'], ['Sem requisitos', 'skipped'], ['Para análise', 'ready'], ['Preenchimento de form', 'ready'],
  ])('%s is %s', (words, status) => {
    expect(read([`,${words},Old Key,Writer,,,,,`])[0]!.status).toBe(status);
  });

  test('was sent when it has a day or a stage that comes after that', () => {
    const sent = (status: string, on: string | null, isExpiredSent = false) => isSentRow({ status, sent_on: on }, isExpiredSent);
    expect([sent('rejected', null), sent('needs', null), sent('needs', '2026-05-04'), sent('expired', null), sent('expired', null, true), sent('skipped', null)]).toEqual([true, false, true, false, true, false]);
    // What was sent can't be turned down by us, or still be waiting to be sent.
    expect(read([',Sem requisitos,Old Key,Writer,,04/05/26,,,', ',Para análise,Two Moons,Writer,,04/05/26,,,']).map(({ status }) => status)).toEqual(['rejected', 'waiting']);
  });

  test('keeps what is not a link as a note, and what is long with the post', () => {
    const [dm, nothing] = read([`,Expirado,Old Key,Writer,,,Asks,"-",DM`, `,Expirado,Two Moons,Writer,,,Asks,"${'x'.repeat(201)}",???`]);
    expect(dm).toMatchObject({ url: null, note: "In the sheet's link: DM", blockers: [] });
    expect(nothing).toMatchObject({ url: null, note: '', blockers: [], description: `Asks\n\n${'x'.repeat(201)}` });
  });

  test('knows a row that is there twice from two jobs with one link', () => {
    const rows = read([`,Expirado,Old Key,Writer,,,,,${POST}`, `,Expirado,Old Key,Writer,,,,,${POST}?trk=x`, `,Expirado,Old Key,Editor,,,,,${POST}`]);
    expect(rows.map(({ skip, url }) => [skip, url])).toEqual([[null, POST], ['twice', null], [null, null]]);
  });

  test('knows the ones that are in the panel', () => {
    const jobs = [{ id: 'sent', url: `${POST}?utm_source=x`, company: 'Other name', title: 'Other', is_applied: true }, { id: 'new', url: null, company: 'old key', title: 'WRITER', is_applied: false }];
    expect(read([`,Expirado,Kite Harbor,Tester,,,,,${POST}`, ',Encerrado Rp,Old Key,Writer,,,,,', ',Expirado,Two Moons,Writer,,,,,'], jobs).map(({ skip, job }) => [skip, job])).toEqual([['here', null], [null, 'new'], [null, null]]);
  });

  test('says who is owed for it', () => {
    const [mine, owed, paid] = read([',Encerrado Rp,Old Key,Writer,,,,(Feito pelo Dono),', 'FALSE,Encerrado Rp,Two Moons,Writer,,,,,', 'TRUE,Sem requisitos,Moss and Ember,Lead,,,,5 years,']);
    expect([mine!, owed!, paid!].map((row) => whoOf(row, 'bia', false))).toEqual(['mine', 'owed', 'mine']);
    expect(whoOf(owed!, null, false)).toBe('mine');
    // Nobody is owed for one that was never sent.
    const [expired] = read(['FALSE,Expirado,Old Key,Writer,,,,,']);
    expect([whoOf(expired!, 'bia', false), whoOf(expired!, 'bia', true)]).toEqual(['mine', 'owed']);
    expect(rowToSave(mine!, 'mine', 'bia', false)).toMatchObject({ is_mine: true, helper: null, is_paid: false, is_sent: true, blockers: [] });
    expect(rowToSave(owed!, 'owed', 'bia', false)).toMatchObject({ is_mine: false, helper: 'bia', is_paid: false });
    expect(rowToSave(paid!, 'paid', 'bia', false)).toMatchObject({ helper: 'bia', is_paid: true, is_sent: false, reason: '5 years' });
    expect(rowToSave(owed!, 'owed', 'bia', false)).not.toHaveProperty('line');
  });

  test('is refused when it is another sheet', () => {
    expect(() => readSheet('Name,Price\nA,1', [])).toThrow(/Status, Empresa and Cargo/);
  });
});

test('days and links', () => {
  expect(['4/5/26', '04/05/2026', '31/02/26', 'soon', ''].map(readDay)).toEqual(['2026-05-04', '2026-05-04', null, null, null]);
  expect(cleanLink('https://jobs.test/a?utm_source=x&id=5&eBP=1')).toBe('https://jobs.test/a?id=5');
});
