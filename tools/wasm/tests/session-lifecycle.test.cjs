const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {test} = require('node:test');
const path = require('node:path');
const base = path.join(__dirname, '../deployment');
const source = host => fs.readFileSync(path.join(base, host, 'session-lifecycle.js'), 'utf8');
function fixture(hash = '') {
    const retry = {}, backup = {}, status = {};
    const panel = {hidden:true, querySelector: s => s.includes('status') ? status : s.includes('retry') ? retry : backup};
    const reloads = [];
    const location = {href: 'https://example.test/toy?preview=1'+hash, reload: () => reloads.push(location.href)};
    const history = {replaceState: (_, __, url) => {location.href = url.href;}};
    const context = {URL, Uint8Array, document:{getElementById:()=>panel}, location, history};
    vm.runInNewContext(source('toy'), context);
    return {session:context.VeraSession, reloads, retry, backup, panel};
}
test('both hosts ship exactly the same session implementation', () => {
    assert.equal(source('toy'), source('pages'));
});
test('both editions drain writes and return once to the same URL', async () => {
    for (const edition of ['yr','ra2']) {
        const hash = edition === 'ra2' ? '#start-ra2' : '';
        const f = fixture(hash);
        const writes = [];
        let unlock;
        const wait = new Promise(resolve => {unlock=resolve;});
        const data = f.session.userData({store:()=>({write:async row=>{await wait;writes.push(row.bytes[0]);}})});
        const exit = f.session.returnToLauncher({data,edition,stopped(){}});
        data.queue('/saves/profile/VERA.INI',{bytes:Uint8Array.of(1)});
        const done = exit();
        assert.equal(f.reloads.length, 0);
        data.queue('/saves/profile/VERA.INI',{bytes:Uint8Array.of(2)});
        unlock(); await done; await exit();
        assert.equal(writes.at(-1), 2);
        assert.deepEqual(f.reloads, ['https://example.test/toy?preview=1'+hash]);
    }
});
test('storage failure retains pending writes and backup; retry returns', async () => {
    const f = fixture();
    let failed = true;
    const store = {write:async()=>{if(failed)throw Error('quota');},users:async()=>{throw Error('unavailable');}};
    const data = f.session.userData({store:()=>store});
    const path = '/saves/ra2/ALL01T.sav';
    data.queue(path,{path,bytes:Uint8Array.of(9)});
    await f.session.returnToLauncher({data,edition:'ra2',stopped(){}})();
    assert.equal(f.panel.hidden,false);
    assert.equal(f.reloads.length,0);
    assert.equal(typeof f.retry.onclick,'function');
    assert.equal(typeof f.backup.onclick,'function');
    assert.equal((await data.backup())[0].bytes[0],9);
    failed=false;
    f.retry.onclick();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.reloads.length,1);
});
test('edition navigation retains the query and changes only the known hash', async () => {
    const f = fixture('#start-ra2');
    const data = f.session.userData({store:()=>({})});
    for (const edition of ['yr','ra2','yr']) await f.session.chooseEdition({edition,data});
    assert.deepEqual(f.reloads, [
        'https://example.test/toy?preview=1','https://example.test/toy?preview=1#start-ra2','https://example.test/toy?preview=1',
    ]);
});
test('one startup entry registers lifecycle before the mode-specific Wasm call', () => {
    const f = fixture();
    const actions = [];
    let dispatch;
    const canvas = {};
    const status = () => {};
    f.session.startEngine({
        start: (actualCanvas, actualStatus) => {
            assert.equal(actualCanvas, canvas);
            assert.equal(actualStatus, status);
            actions.push('start-ra2');
            dispatch({type:'engine-ready'});
        },
        listen: callback => {actions.push('listen');dispatch=callback;},
        events: {ready:()=>actions.push('ready'),exit:()=>actions.push('exit'),error:()=>actions.push('error')},
        canvas,status,
    });
    dispatch({type:'engine-exited'});
    dispatch({type:'engine-exited',reason:'error'});
    assert.deepEqual(actions,['listen','start-ra2','ready','exit','error']);
});
