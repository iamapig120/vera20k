const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { runInNewContext } = require("node:vm");

const deployment = resolve(__dirname, "../deployment");
const script = readFileSync(resolve(deployment, "pages/browser-info.js"), "utf8");

function mount(navigator, embedded = false) {
    const events = {};
    const report = { value: "", focus() { this.focused = true; }, select() { this.selected = true; } };
    const status = {};
    const button = { addEventListener: (_, cb) => { events.copy = cb; } };
    const panel = {
        open: false,
        querySelector: (selector) => ({ textarea: report, button, "[role=status]": status })[selector],
        addEventListener: (_, cb) => { events.toggle = cb; },
    };
    const window = {};
    window.top = embedded ? {} : window;
    runInNewContext(script, { document: { querySelector: () => panel }, window, navigator });
    return { report, status, copy: () => events.copy(), open: () => { panel.open = true; return events.toggle(); } };
}

test("both independently packaged launchers carry the same collapsed diagnostics", () => {
    for (const target of ["pages", "toy"]) {
        const html = readFileSync(resolve(deployment, target, "index.html"), "utf8");
        assert.match(html, /<details id="browser-info"[^>]*>\s*<summary/);
        assert.doesNotMatch(html, /<details id="browser-info"[^>]*\bopen\b/);
        assert.match(html, /<script defer src="\.\/browser-info\.js"><\/script>/);
        assert.equal(readFileSync(resolve(deployment, target, "browser-info.js"), "utf8"), script);
    }
});

test("Edge uses its full client-hint version when available and copies the raw UA", async () => {
    const ua = "Mozilla/5.0 (Windows NT 10.0) Chrome/150.0.0.0 Safari/537.36 Edg/150.0.0.0";
    let copied;
    let hintReads = 0;
    const view = mount({
        userAgent: ua,
        userAgentData: {
            platform: "Windows",
            async getHighEntropyValues() {
                hintReads++;
                return { platformVersion: "19.0.0", fullVersionList: [
                    { brand: "Chromium", version: "150.0.10.30" },
                    { brand: "Microsoft Edge", version: "150.0.13.24" },
                ] };
            },
        },
        gpu: {},
        clipboard: { async writeText(value) { copied = value; } },
    });
    assert.equal(hintReads, 0);
    await view.open();
    assert.equal(hintReads, 1);
    assert.ok(view.report.value.includes("Edge 150.0.13.24"));
    assert.ok(view.report.value.includes("Windows (19.0.0)"));
    assert.ok(view.report.value.includes("WebGPU 接口: 有"));
    await view.copy();
    assert.equal(copied, view.report.value);
    assert.ok(copied.endsWith(ua));
    assert.equal(view.status.textContent, "已复制");
});

test("an iPad-style iframe with a blocked clipboard leaves the UA selected for manual copy", async () => {
    const view = mount({
        userAgent: "Mozilla/5.0 (Macintosh) Version/18.6 Safari/605.1.15",
        platform: "MacIntel", maxTouchPoints: 5,
        clipboard: { async writeText() { throw new Error("NotAllowedError"); } },
    }, true);
    await view.open();
    await view.copy();
    assert.ok(view.report.value.includes("Safari 18.6"));
    assert.ok(view.report.value.includes("iOS / iPadOS"));
    assert.ok(view.report.value.includes("嵌入页面"));
    assert.equal(view.report.focused, true);
    assert.equal(view.report.selected, true);
    assert.match(view.status.textContent, /手动复制/);
});
