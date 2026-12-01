(() => {
    const paths = path => typeof path === 'string'
        && (path === '/config.toml' || /^\/(retail|saves)\/.+/.test(path))
        && !path.slice(1).split('/').some(part => !part || part === '.' || part === '..');

    async function drain(store, pending) {
        while (pending.size) {
            const [path, entry] = pending.entries().next().value;
            if (entry) await store.write(entry);
            else await store.remove(path);
            if (pending.get(path) === entry) pending.delete(path);
        }
    }

    function userData({store, available = () => true, pending = new Map(), report = () => {}}) {
        let active;
        function flush() {
            if (active || !available() || !pending.size) return active || Promise.resolve();
            active = Promise.resolve().then(() => drain(store(), pending))
                .then(() => report(), error => report(error))
                .finally(() => { active = undefined; });
            return active;
        }
        function queue(path, row) {
            if (!paths(path)) return;
            pending.set(path, row);
            void flush();
        }
        async function backup() {
            const entries = new Map();
            try {
                if (available()) for (const row of await store().users()) entries.set(row.path, row);
            } catch {
                // Still offer the pending writes if storage cannot be read.
            }
            for (const [path, row] of pending) {
                entries.set(path, row || {path, bytes: new Uint8Array(), modified_ms: Date.now(), deleted: true});
            }
            return [...entries.values()];
        }
        return {pending, flush, queue, backup};
    }

    function engineEvent(event, {ready, exit, error}) {
        if (event?.type === 'engine-ready') ready?.();
        if (event?.type === 'engine-error' || (event?.type === 'engine-exited' && (event.error || event.reason === 'error'))) {
            error?.(event.error);
        } else if (event?.type === 'engine-exited') {
            exit();
        }
    }

    function returnToLauncher({data, stopped, edition}) {
        const panel = document.getElementById('session-exit');
        const status = panel.querySelector('[role=status]');
        const retry = panel.querySelector('[data-session-retry]');
        const backup = panel.querySelector('[data-session-backup]');
        let exiting = false, retrying = false;
        async function finish() {
            if (retrying) return;
            retrying = true;
            retry.disabled = true;
            status.textContent = '游戏已退出，正在保存本机数据…';
            try {
                await data.flush();
                if (!data.pending.size) {
                    location.reload();
                    return;
                }
                status.textContent = '仍有数据未保存。请重试保存，或先导出备份。';
            } catch {
                status.textContent = '保存或返回失败。请重试，或先导出备份。';
            } finally {
                retrying = false;
                retry.disabled = false;
            }
        }
        return (error) => {
            if (exiting) return;
            exiting = true;
            stopped();
            panel.hidden = false;
            retry.onclick = () => void finish();
            backup.onclick = async () => {
                const files = (await data.backup()).map(row => ({...row, bytes: Array.from(row.bytes)}));
                const url = URL.createObjectURL(new Blob(
                    [JSON.stringify({format: 'vera20k-web-user-data', version: 1, files})],
                    {type: 'application/json'},
                ));
                const link = document.createElement('a');
                link.href = url;
                link.download = 'vera20k-' + edition + '-backup.json';
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            };
            if (error) { status.textContent = String(error); return; }
            return finish();
        };
    }

    async function chooseEdition({edition, data}) {
        await data.flush();
        if (data.pending.size) return false;
        const url = new URL(location.href);
        url.hash = edition === 'ra2' ? 'start-ra2' : '';
        history.replaceState(null, '', url);
        location.reload();
        return true;
    }

    function startEngine({start, listen, events, canvas, status}) {
        listen(event => engineEvent(event, events));
        return start(canvas, status);
    }

    globalThis.VeraSession = {userData, startEngine, returnToLauncher, chooseEdition};
})();
